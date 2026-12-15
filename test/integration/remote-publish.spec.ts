// @vitest-environment nuxt
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h, ref, shallowRef, toRef } from 'vue'
import type { Ref } from 'vue'
import { mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import * as processComposables from '#cwa/composables/process'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import { MercureStore } from '#cwa/storage/stores/mercure/mercure-store'
import { AdminStore } from '#cwa/storage/stores/admin/admin-store'
import { ErrorStore } from '#cwa/storage/stores/error/error-store'
import FetchStatusManager from '#cwa/api/fetcher/fetch-status-manager'
import Fetcher from '#cwa/api/fetcher/fetcher'
import MercureClient from '#cwa/api/mercure/mercure-client'
import { watchRealtime } from '#cwa/admin/realtime/realtime-start'
import { Resources } from '#cwa/resources/resources'
import { ResourcesManager } from '#cwa/resources/resources-manager'
import { ResourceTypeFromIri } from '#cwa/resources/resource-utils'
import Admin from '#cwa/admin/admin'
import { ComponentGroupReorders } from '#cwa/admin/reorder/component-group-reorder'
import { useCwaResource } from '#cwa/composables/public/cwa-resource'
import ComponentGroup from '#cwa/templates/components/main/ComponentGroup.vue'
import { installFakeEventSource } from '../utils/fake-event-source'
import { fakeWriteHeaders } from '../utils/fake-write-headers'
import { CwaServices } from '#cwa/cwa-services'

const holder = vi.hoisted(() => ({ cwa: undefined as any }))
mockNuxtImport('useCwa', () => () => holder.cwa)

const ROUTE = '/_/routes//'
const PAGE = '/_/pages/page'
const PAGE_DATA = '/page_data/articles/article'
const GROUP = '/_/component_groups/group'
const POSITION = '/_/component_positions/position'
const LIVE = '/component/titles/live'
const DRAFT = '/component/titles/draft'
const OTHER_TAB = { clientId: 'other-tab', userId: '/users/2' }

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }))
vi.mock('#cwa/composables/public/cwa-toast', () => ({ useCwaToast: () => toast }))

const CwaComponentTitle = defineComponent({
  props: { iri: { type: String, required: true } },
  setup(props) {
    const resource = useCwaResource(toRef(props, 'iri')).getResource()
    return () => h('h2', resource.value?.data?.title)
  },
})

type Slot = 'static' | 'dynamic'
type Load = 'browser' | 'server as an admin' | 'server as a visitor' | 'browser with a visitor\'s manifest'
type Message = 'live' | 'position' | 'draft delete'

function createApi(slot: Slot) {
  const state = { caller: 'admin' as 'admin' | 'visitor', published: false, visitorManifest: false }
  const metadata = (published: boolean, version: number) => ({ persisted: true, publishable: { published }, version })

  const live = () => ({
    '@id': LIVE,
    '@type': 'Title',
    'title': state.published ? 'New title' : 'Old title',
    'componentPositions': slot === 'static' ? [POSITION] : [],
    ...(state.caller === 'admin' && !state.published ? { draftResource: DRAFT } : {}),
    '_metadata': metadata(true, state.published ? 2 : 1),
  })
  const draft = () => ({ '@id': DRAFT, '@type': 'Title', 'title': 'New title', 'publishedResource': LIVE, 'componentPositions': [], '_metadata': metadata(false, 1) })
  const shown = () => state.caller === 'admin' && !state.published ? DRAFT : LIVE
  const position = () => ({
    '@id': POSITION,
    '@type': 'ComponentPosition',
    'componentGroup': GROUP,
    'component': shown(),
    'sortValue': 0,
    ...(slot === 'dynamic' && state.caller === 'admin' ? { pageDataProperty: 'title' } : {}),
    '_metadata': { persisted: true, isDynamicPosition: slot === 'dynamic' },
  })
  const pageData = () => ({ '@id': PAGE_DATA, '@type': 'Article', 'page': PAGE, 'title': LIVE, '_metadata': { persisted: true } })
  const pageTree = (component: string) => ({ iri: PAGE, children: [{ iri: GROUP, children: [{ iri: POSITION, children: [{ iri: component, children: [] }] }] }] })

  function respond(url: string): unknown {
    const [path, query] = url.split('?')
    const component = state.visitorManifest ? LIVE : shown()
    switch (path) {
      case '/_/resource_manifest//':
        return { resource_iris: [{ iri: ROUTE, children: [slot === 'dynamic' ? { iri: PAGE_DATA, children: [pageTree(component)] } : pageTree(component)] }] }
      case ROUTE:
        return { '@id': ROUTE, '@type': 'Route', 'path': '/', ...(slot === 'dynamic' ? { pageData: PAGE_DATA } : { page: PAGE }), '_metadata': { persisted: true } }
      case PAGE_DATA:
        return pageData()
      case PAGE:
        return { '@id': PAGE, '@type': 'Page', 'componentGroups': [GROUP], '_metadata': { persisted: true } }
      case GROUP:
        return { '@id': GROUP, '@type': 'ComponentGroup', 'reference': `top_${PAGE}`, 'componentPositions': [POSITION], '_metadata': { persisted: true } }
      case POSITION:
        return position()
      case LIVE:
        return query === 'published=true' || shown() === LIVE ? live() : draft()
      case DRAFT:
        return shown() === DRAFT ? draft() : undefined
    }
  }

  async function raw(url: string) {
    await new Promise(resolve => setTimeout(resolve, 5))
    const body = respond(url)
    if (!body) {
      throw Object.assign(new Error('Not Found'), { statusCode: 404 })
    }
    return { _data: structuredClone(body), headers: new Headers(), status: 200 }
  }

  const lastWrite = { lastWrite: OTHER_TAB }
  const updates: Record<Message, (toAdmin: boolean) => Record<string, unknown>[]> = {
    'live': toAdmin => [live(), ...(toAdmin ? [{ ...live(), _metadata: { ...live()._metadata, ...lastWrite } }] : [])],
    'position': toAdmin => [...(slot === 'dynamic' ? [pageData()] : []), position(), ...(toAdmin ? [{ ...position(), _metadata: { ...position()._metadata, ...lastWrite } }] : [])],
    'draft delete': toAdmin => [{ '@id': DRAFT }, ...(toAdmin ? [{ '@id': DRAFT, '_metadata': { deleted: true, ...lastWrite } }] : [])],
  }
  return { state, raw, updates }
}

let hub: ReturnType<typeof installFakeEventSource>
let wrapper: VueWrapper<any> | undefined
let isAdmin: Ref<boolean>

async function settle() {
  await new Promise(resolve => setTimeout(resolve, 30))
}

async function openPage({ slot = 'static', load = 'server as an admin', admin: signedIn = true, realtime = true, editing = false, selected = false }: { slot?: Slot, load?: Load, admin?: boolean, realtime?: boolean, editing?: boolean, selected?: boolean } = {}) {
  ResourceTypeFromIri.setPathPrefix(undefined)
  setActivePinia(createPinia())
  isAdmin = ref(signedIn)
  const api = createApi(slot)
  const resourcesStoreDef = new ResourcesStore('cwa')
  const fetcherStoreDef = new FetcherStore('cwa')
  const mercureStoreDef = new MercureStore('cwa')
  const adminStoreDef = new AdminStore('cwa')
  mercureStoreDef.useStore().hub = 'https://api.test/.well-known/mercure'
  const { writeHeaders, setWriteHeader } = fakeWriteHeaders()
  const cwaFetch = { setWriteHeader, fetch: Object.assign(vi.fn().mockResolvedValue(undefined), { raw: api.raw }) }
  const $router = { currentRoute: shallowRef({ path: '/', query: {}, meta: {} }) }
  const manager = new FetchStatusManager(fetcherStoreDef, {} as never, {} as never, resourcesStoreDef, undefined, { runWithContext: (fn: () => unknown) => fn() } as never)
  const fetcher = new Fetcher(cwaFetch as never, manager, $router as never, resourcesStoreDef)
  const resources = new Resources(resourcesStoreDef, fetcherStoreDef)
  const admin = new Admin(adminStoreDef, resourcesStoreDef, resources, {} as never)
  const resourcesManager = new ResourcesManager(cwaFetch as never, resourcesStoreDef, manager, new ErrorStore('cwa'), fetcher, admin, resources, {} as never)
  const store = resourcesStoreDef.useStore()
  const $cwa = holder.cwa = {
    services: new CwaServices(),
    realtimeConfig: { enabled: realtime },
    apiUrlBase: 'https://api.test',
    cwaFetch,
    resources,
    resourcesManager,
    admin,
    componentGroupReorders: new ComponentGroupReorders(admin, resources, resourcesManager),
    auth: { isAdmin: computed(() => isAdmin.value), canEdit: computed(() => isAdmin.value), signedIn: computed(() => isAdmin.value), user: signedIn ? { '@id': '/users/1' } : undefined, hasRole: () => signedIn },
    isStaticRender: false,
    addUniquePromise: async (_group: string, _key: string, fn: () => Promise<void>) => fn(),
    fetchResource: (event: any) => fetcher.fetchResource(event),
  }

  api.state.visitorManifest = load === 'browser with a visitor\'s manifest'
  api.state.caller = signedIn && load !== 'server as a visitor' ? 'admin' : 'visitor'
  await fetcher.fetchRoute({ path: '/', params: {}, matched: [{}], meta: { cwa: { fetch: true } }, query: {}, fullPath: '/' } as never)
  if (load.startsWith('server')) {
    Object.values(store.current.byId).forEach((resource) => {
      resource.apiState.ssr = true
    })
  }
  api.state.caller = signedIn ? 'admin' : 'visitor'
  editing && admin.toggleEdit(true)

  wrapper = mount(ComponentGroup, { props: { reference: 'top', location: PAGE }, attachTo: document.body, global: { components: { CwaComponentTitle } } })
  await settle()
  if (selected) {
    admin.resourceStackManager.showManager.value = true
    ;(admin.resourceStackManager as unknown as { currentResourceStack: Ref<unknown[]> }).currentResourceStack.value = [{ iri: DRAFT, domElements: ref([]), childIris: ref([]) }]
    expect(admin.resourceStackManager.currentIri.value).toBe(DRAFT)
  }

  const client = new MercureClient(mercureStoreDef, resourcesStoreDef, fetcherStoreDef)
  client.setFetcher(fetcher)
  client.setRequestCount(resourcesManager.requestCount)
  client.init()
  watchRealtime({ $cwa: $cwa as never, nuxtApp: { $cwa, $router, runWithContext: (fn: () => unknown) => fn() } as never, resourcesStore: resourcesStoreDef.useStore(), mercureStore: mercureStoreDef.useStore(), setSink: sink => client.setSink(sink) })
  signedIn && realtime && await vi.waitFor(() => expect(writeHeaders['X-CWA-Client-Id']).toBeDefined(), { timeout: 10000 })
  return { api, store, wrapper, toAdmin: signedIn }
}

beforeAll(() => import('#cwa/admin/realtime/realtime-session'))

beforeEach(() => {
  vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: false, isClient: true })
  hub = installFakeEventSource()
})

afterEach(async () => {
  wrapper?.unmount()
  isAdmin.value = false
  await settle()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const orders: Message[][] = [
  ['live', 'position', 'draft delete'],
  ['live', 'draft delete', 'position'],
  ['position', 'live', 'draft delete'],
  ['position', 'draft delete', 'live'],
  ['draft delete', 'live', 'position'],
  ['draft delete', 'position', 'live'],
]
const eachInTurn = { timing: 'one after another', gap: 20, once: true }
const deliveries = [
  eachInTurn,
  { timing: 'all at once', gap: 0 },
  { timing: 'queued behind a request', gap: 0, queued: true },
  { timing: 'while the position is re-fetched', gap: 2 },
]
const arrivals = (timings: typeof deliveries) => orders.flatMap(order => timings.map(delivery => ({ ...delivery, order, arrival: `${order.join(', ')}, ${delivery.timing}` })))

async function publishInAnotherTab({ api, store, wrapper, toAdmin }: Awaited<ReturnType<typeof openPage>>, { order, gap, queued, once }: { order: Message[], gap: number, queued?: boolean, once?: boolean }) {
  api.state.published = true
  queued && store.setResourceFetchStatus({ iri: PAGE, path: PAGE, isComplete: false })
  const shown: string[] = []
  for (const update of order.flatMap(message => api.updates[message](toAdmin && !once))) {
    hub.deliver(update)
    gap && await new Promise(resolve => setTimeout(resolve, gap))
    shown.push(wrapper.text())
  }
  queued && store.setResourceFetchStatus({ iri: PAGE, path: PAGE, isComplete: true, headers: {} })
  await settle()
  return shown
}

describe('another admin publishes a draft that was there when this page loaded', () => {
  describe.each([
    { viewer: 'an admin viewing', editing: false, selected: false, timings: deliveries },
    { viewer: 'an admin editing', editing: true, selected: false, timings: [eachInTurn] },
    { viewer: 'an admin with the draft selected', editing: true, selected: true, timings: [eachInTurn] },
  ])('$viewer', ({ editing, selected, timings }) => {
    describe.each<Slot>(['static', 'dynamic'])('in a %s position', (slot) => {
      test.each(arrivals(timings))('always sees the component, and ends on the live one: $arrival', async (arrival) => {
        const page = await openPage({ slot, editing, selected })
        expect(page.wrapper.text()).toBe(editing ? 'New title' : 'Old title')

        const shown = await publishInAnotherTab(page, arrival)

        expect(shown.filter(text => !['Old title', 'New title'].includes(text))).toEqual([])
        expect(page.wrapper.text()).toBe('New title')
        expect(page.wrapper.findComponent(CwaComponentTitle).props('iri')).toBe(LIVE)
        expect(page.store.current.byId[GROUP]?.data?.componentPositions).toEqual([POSITION])
        expect(page.store.current.byId[DRAFT]).toBeUndefined()
      })
    })
  })

  test('an admin with the draft selected is told it was published, not that there was a problem', async () => {
    const page = await openPage({ editing: true, selected: true })
    toast.show.mockClear()

    await publishInAnotherTab(page, { order: orders[0]!, gap: 20 })

    expect(toast.show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tone: 'info', title: 'Draft published by someone else' }))
    expect((holder.cwa as any).resourcesManager.errors).toEqual([])
  })

  test.each<Load>(['browser', 'server as a visitor', 'browser with a visitor\'s manifest'])('an admin viewing a page loaded by the %s ends on the live component', async (load) => {
    const page = await openPage({ load })

    await publishInAnotherTab(page, { order: orders[0]!, gap: 20 })

    expect(page.wrapper.text()).toBe('New title')
    expect(page.wrapper.findComponent(CwaComponentTitle).props('iri')).toBe(LIVE)
  })

  describe.each([
    { viewer: 'a visitor', options: { admin: false } },
    { viewer: 'an admin with real-time off', options: { realtime: false } },
  ])('$viewer', ({ options }) => {
    describe.each<Slot>(['static', 'dynamic'])('in a %s position', (slot) => {
      test.each(arrivals([eachInTurn]))('keeps the old component until Update, then sees the live one: $arrival', async (arrival) => {
        const page = await openPage({ slot, ...options })

        const shown = await publishInAnotherTab(page, arrival)
        expect([...new Set([...shown, page.wrapper.text()])]).toEqual(['Old title'])
        page.store.mergeNewResources()
        await settle()

        expect(page.wrapper.text()).toBe('New title')
        expect(page.wrapper.findComponent(CwaComponentTitle).props('iri')).toBe(LIVE)
      })
    })
  })
})
