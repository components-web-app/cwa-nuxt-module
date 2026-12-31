// @vitest-environment nuxt
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h, ref, shallowRef, toRef } from 'vue'
import type { Ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import * as processComposables from '#cwa/utils/process'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import { AdminStore } from '#cwa/storage/stores/admin/admin-store'
import { ErrorStore } from '#cwa/storage/stores/error/error-store'
import FetchStatusManager from '#cwa/api/fetcher/fetch-status-manager'
import Fetcher from '#cwa/api/fetcher/fetcher'
import { Resources } from '#cwa/resources/resources'
import { ResourcesManager } from '#cwa/resources/resources-manager'
import { ResourceTypeFromIri } from '#cwa/resources/resource-utils'
import Admin from '#cwa/admin/admin'
import { ComponentGroupReorders } from '#cwa/admin/reorder/component-group-reorder'
import { useCwaResource } from '#cwa/composables/cwa-resource'
import ComponentGroup from '#cwa/templates/components/main/ComponentGroup.vue'
import { installFakeEventSource } from '../utils/fake-event-source'
import { fakeWriteHeaders } from '../utils/fake-write-headers'
import { CwaServices } from '#cwa/cwa-services'
import { startMercure } from './realtime-harness'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const holder = vi.hoisted(() => ({ cwa: undefined as any }))
mockNuxtImport('useCwa', () => () => holder.cwa)

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => toast }))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/ComponentFocus.vue', () => ({
  default: { name: 'ComponentFocus', render: () => null },
}))

const ROUTE = '/_/routes//'
const PAGE = '/_/pages/page'
const PAGE_DATA = '/page_data/articles/article'
const CHILD_PAGE_DATA = '/page_data/articles/child'
const CHILD_COMPONENT = '/component/titles/child'
const GROUP = '/_/component_groups/group'
const POSITION = '/_/component_positions/position'
const LIVE = '/component/titles/live'
const OLD_DRAFT = '/component/titles/old-draft'
const NEW_DRAFT = '/component/titles/new-draft'
const OTHER_TAB = { clientId: 'other-tab', userId: '/users/2' }

const CwaComponentTitle = defineComponent({
  props: { iri: { type: String, required: true } },
  setup(props) {
    const resource = useCwaResource(toRef(props, 'iri')).getResource()
    return () => h('h2', resource.value?.data?.title)
  },
})

type Slot = 'static' | 'dynamic' | 'dynamic, with its template also used by the nested page below'
type Message = 'draft' | 'live' | 'page data' | 'position'

function createApi(slot: Slot) {
  const dynamic = slot !== 'static'
  const nested = slot.includes('nested')
  const state = { draft: undefined as string | undefined, published: true }
  const metadata = (published: boolean, version: number) => ({ persisted: true, publishable: { published }, version })
  const lastWrite = { lastWrite: OTHER_TAB }

  const live = (toAdmin = true) => ({
    '@id': LIVE,
    '@type': 'Title',
    'title': 'Live title',
    'componentPositions': slot === 'static' ? [POSITION] : [],
    ...(toAdmin && shown() ? { draftResource: shown() } : {}),
    '_metadata': metadata(true, state.published ? 2 : 1),
  })
  const shown = () => state.draft ?? (state.published ? undefined : OLD_DRAFT)
  const oldDraft = () => ({ '@id': OLD_DRAFT, '@type': 'Title', 'title': 'My title', 'publishedResource': LIVE, 'componentPositions': [], '_metadata': metadata(false, 1) })
  const draft = () => ({ '@id': NEW_DRAFT, '@type': 'Title', 'title': 'Their title', 'publishedResource': LIVE, 'componentPositions': [], '_metadata': { ...metadata(false, 1), ...lastWrite } })
  const position = (toAdmin = true, forChild = false) => ({
    '@id': POSITION,
    '@type': 'ComponentPosition',
    'componentGroup': GROUP,
    'component': forChild ? CHILD_COMPONENT : (toAdmin && shown()) || LIVE,
    'sortValue': 0,
    ...(dynamic && toAdmin ? { pageDataProperty: 'title' } : {}),
    '_metadata': { persisted: true, isDynamicPosition: dynamic },
  })
  const pageData = () => ({ '@id': PAGE_DATA, '@type': 'Article', 'page': PAGE, 'title': LIVE, '_metadata': { persisted: true } })
  const childPageData = () => ({ '@id': CHILD_PAGE_DATA, '@type': 'Article', 'page': PAGE, 'parentPageData': PAGE_DATA, 'title': CHILD_COMPONENT, '_metadata': { persisted: true } })
  const childComponent = () => ({ '@id': CHILD_COMPONENT, '@type': 'Title', 'title': 'Child title', 'componentPositions': [], '_metadata': metadata(true, 1) })
  const pageTree = (component: string) => ({ iri: PAGE, children: [{ iri: GROUP, children: [{ iri: POSITION, children: [{ iri: component, children: [] }] }] }] })

  function respond(url: string, pathHeader?: string): unknown {
    const [path] = url.split('?')
    switch (path) {
      case '/_/resource_manifest//':
        if (nested) {
          return { resource_iris: [{ iri: PAGE_DATA, children: [pageTree(shown() ?? LIVE)] }, { iri: ROUTE, children: [{ iri: CHILD_PAGE_DATA, children: [pageTree(CHILD_COMPONENT)] }] }] }
        }
        return { resource_iris: [{ iri: ROUTE, children: [dynamic ? { iri: PAGE_DATA, children: [pageTree(shown() ?? LIVE)] } : pageTree(shown() ?? LIVE)] }] }
      case ROUTE:
        return { '@id': ROUTE, '@type': 'Route', 'path': '/', ...(dynamic ? { pageData: nested ? CHILD_PAGE_DATA : PAGE_DATA } : { page: PAGE }), '_metadata': { persisted: true } }
      case PAGE_DATA:
        return pageData()
      case CHILD_PAGE_DATA:
        return childPageData()
      case CHILD_COMPONENT:
        return childComponent()
      case PAGE:
        return { '@id': PAGE, '@type': 'Page', 'componentGroups': [GROUP], '_metadata': { persisted: true } }
      case GROUP:
        return { '@id': GROUP, '@type': 'ComponentGroup', 'reference': `top_${PAGE}`, 'componentPositions': [POSITION], '_metadata': { persisted: true } }
      case POSITION:
        return position(true, nested && pathHeader === '/')
      case LIVE:
        return live()
      case NEW_DRAFT:
        return state.draft ? draft() : undefined
      case OLD_DRAFT:
        return state.published ? undefined : oldDraft()
    }
  }

  async function raw(url: string, options?: { headers?: Record<string, string> }) {
    requestsInFlight++
    await new Promise(resolve => setTimeout(resolve, 5))
    requestsInFlight--
    const body = respond(url, options?.headers?.path)
    if (!body) {
      throw Object.assign(new Error('Not Found'), { statusCode: 404 })
    }
    return { _data: structuredClone(body), headers: new Headers(), status: 200 }
  }

  async function fetch(url: string, options?: { method?: string }) {
    if (options?.method === 'PATCH' && url.startsWith(LIVE)) {
      state.published = false
      return structuredClone(oldDraft())
    }
    if (options?.method === 'PATCH' && url.startsWith(OLD_DRAFT)) {
      state.published = true
      return structuredClone(live())
    }
    return undefined
  }

  const updates: Record<Message, () => Record<string, unknown>[]> = {
    'draft': () => [draft()],
    'live': () => [live(false), { ...live(), _metadata: { ...live()._metadata, ...lastWrite } }],
    'page data': () => dynamic ? [pageData(), { ...pageData(), _metadata: { ...pageData()._metadata, ...lastWrite } }] : [],
    'position': () => [position(false), { ...position(), _metadata: { ...position()._metadata, ...lastWrite } }],
  }
  return { state, raw, fetch, updates, published: () => [live(false), ...(dynamic ? [pageData()] : []), position(false), { '@id': OLD_DRAFT }] }
}

let hub: ReturnType<typeof installFakeEventSource>
let wrapper: VueWrapper<any> | undefined
let isAdmin: Ref<boolean>
let requestsInFlight = 0

async function settle() {
  do {
    await new Promise(resolve => setTimeout(resolve, 30))
  } while (requestsInFlight)
}

async function openPageWithComponentSelected(slot: Slot, publishedHere: boolean) {
  ResourceTypeFromIri.setPathPrefix(undefined)
  const pinia = createPinia()
  setActivePinia(pinia)
  isAdmin = ref(true)
  const api = createApi(slot)
  const resourcesStoreDef = new ResourcesStore('cwa')
  const fetcherStoreDef = new FetcherStore('cwa')
  const adminStoreDef = new AdminStore('cwa')
  const { writeHeaders, setWriteHeader } = fakeWriteHeaders()
  const cwaFetch = { setWriteHeader, fetch: Object.assign(vi.fn(api.fetch), { raw: api.raw }) }
  const $router = { currentRoute: shallowRef({ path: '/', query: {}, meta: {} }) }
  const manager = new FetchStatusManager(fetcherStoreDef, { observeExpiry() {}, connectForMissingPage() {}, liveFor() {} } as never, {} as never, resourcesStoreDef, undefined, { runWithContext: (fn: () => unknown) => fn() } as never)
  const fetcher = new Fetcher(cwaFetch as never, manager, $router as never, resourcesStoreDef)
  const resources = new Resources(resourcesStoreDef, fetcherStoreDef)
  const events = new CwaEvents(CWA_EVENTS)
  const admin = new Admin(adminStoreDef, resourcesStoreDef, resources, {} as never, events)
  const resourcesManager = new ResourcesManager(cwaFetch as never, resourcesStoreDef, manager, new ErrorStore('cwa'), fetcher, admin, resources, {} as never)
  const $cwa = holder.cwa = {
    services: new CwaServices(),
    realtimeConfig: { enabled: true },
    apiUrlBase: 'https://api.test',
    cwaFetch,
    resources,
    resourcesManager,
    admin,
    events,
    componentGroupReorders: new ComponentGroupReorders(admin, resources, resourcesManager),
    auth: { isAdmin: computed(() => isAdmin.value), canEdit: computed(() => isAdmin.value), canPublish: computed(() => true), signedIn: computed(() => isAdmin.value), user: { '@id': '/users/1' }, hasRole: () => true },
    isStaticRender: false,
    addUniquePromise: async (_group: string, _key: string, fn: () => Promise<void>) => fn(),
    fetchResource: (event: any) => fetcher.fetchResource(event),
  }

  await fetcher.fetchRoute({ path: '/', params: {}, matched: [{}], meta: { cwa: { fetch: true } }, query: {}, fullPath: '/' } as never)
  slot.includes('nested') && fetcherStoreDef.useStore().registerIriDepth({ iri: POSITION, depth: 1 })
  admin.toggleEdit(true)
  wrapper = mount(ComponentGroup, { props: { reference: 'top', location: PAGE }, attachTo: document.body, global: { components: { CwaComponentTitle } } })
  await settle()

  setActivePinia(pinia)
  startMercure({ $cwa, resourcesStoreDef, fetcherStoreDef, fetcher, requestCount: resourcesManager.requestCount, $router })
  await vi.waitFor(() => expect(writeHeaders['X-CWA-Client-Id']).toBeDefined(), { timeout: 10000 })

  const stackManager = admin.resourceStackManager
  async function clickText() {
    const title = document.querySelector('h2') as HTMLElement
    title.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    stackManager.completeStack({ clickTarget: title }, false, 'page')
    await stackManager.selectStackIndex(0, false)
    await flushPromises()
  }

  await vi.waitFor(async () => {
    await clickText()
    expect(stackManager.resourceStack.value.map(item => item.iri)).toEqual([LIVE, POSITION, GROUP])
  })

  if (publishedHere) {
    await resourcesManager.updateResource({ endpoint: `${LIVE}?published=false`, data: { title: 'My title' }, source: 'input' } as never)
    await settle()
    expect(stackManager.currentIri.value).toBe(OLD_DRAFT)
    await resourcesManager.updateResource({ endpoint: OLD_DRAFT, data: { publishedAt: 'now' }, source: 'publish' } as never)
    for (const update of api.published()) {
      hub.deliver(update)
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    await settle()
    expect(stackManager.currentIri.value).toBe(LIVE)
  }
  return { api, stackManager, clickText }
}

async function saveInAnotherTab(api: ReturnType<typeof createApi>, order: Message[]) {
  api.state.draft = NEW_DRAFT
  for (const update of order.flatMap(message => api.updates[message]())) {
    hub.deliver(update)
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  await settle()
}

beforeAll(() => import('#cwa/admin/realtime/realtime-session'))

beforeEach(() => {
  vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: false, isClient: true })
  hub = installFakeEventSource()
})

afterEach(async () => {
  wrapper?.unmount()
  wrapper = undefined
  isAdmin.value = false
  await settle()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const orders: Message[][] = [
  ['draft', 'live', 'page data', 'position'],
  ['draft', 'position', 'live', 'page data'],
  ['live', 'draft', 'page data', 'position'],
  ['position', 'draft', 'live', 'page data'],
  ['page data', 'position', 'draft', 'live'],
]

describe('another admin\'s save makes a new draft of the selected component', () => {
  describe.each([
    { start: 'live component selected', publishedHere: false },
    { start: 'live component selected, then a draft saved and published here', publishedHere: true },
  ])('with the $start', ({ publishedHere }) => {
    describe.each<Slot>(['static', 'dynamic', 'dynamic, with its template also used by the nested page below'])('in a %s position', (slot) => {
      test.each(orders.map(order => ({ order, arrival: order.join(', ') })))('a click on its text selects the new draft first: $arrival', async ({ order }) => {
        const { api, stackManager, clickText } = await openPageWithComponentSelected(slot, publishedHere)

        await saveInAnotherTab(api, order)
        expect(stackManager.currentIri.value).toBe(NEW_DRAFT)

        await clickText()

        expect(stackManager.resourceStack.value.map(item => item.iri)).toEqual([NEW_DRAFT, POSITION, GROUP])
        expect(stackManager.currentIri.value).toBe(NEW_DRAFT)
      })
    })
  })
})
