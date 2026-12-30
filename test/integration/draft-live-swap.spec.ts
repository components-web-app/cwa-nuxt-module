// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, createApp, defineComponent, h, onMounted, onUnmounted, ref, shallowRef, toRef, watch } from 'vue'
import type { Ref } from 'vue'
import { mount } from '@vue/test-utils'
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
import type { CwaResource } from '#cwa/resources/resource-utils'
import Admin from '#cwa/admin/admin'
import { ComponentGroupReorders } from '#cwa/admin/reorder/component-group-reorder'
import { useCwaResource } from '#cwa/composables/cwa-resource'
import { useCwaResourceModel } from '#cwa/composables/cwa-resource-model'
import ComponentGroup from '#cwa/templates/components/main/ComponentGroup.vue'
import { fakeWriteHeaders } from '../utils/fake-write-headers'
import { CwaServices } from '#cwa/cwa-services'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const holder = vi.hoisted(() => ({ cwa: undefined as any }))
mockNuxtImport('useCwa', () => () => holder.cwa)

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => toast }))

const ROUTE = '/_/routes//'
const PAGE = '/_/pages/page'
const PAGE_DATA = '/page_data/articles/article'
const GROUP = '/_/component_groups/group'
const POSITION = '/_/component_positions/position'
const LIVE = '/component/titles/live'
const DRAFT = '/component/titles/draft'

const probe = { log: [] as string[], iris: [] as string[] }

const CwaComponentTitle = defineComponent({
  props: { iri: { type: String, required: true } },
  setup(props) {
    const resource = useCwaResource(toRef(props, 'iri')).getResource()
    onMounted(() => probe.log.push(`mounted ${props.iri}`))
    onUnmounted(() => probe.log.push('unmounted'))
    watch(() => props.iri, iri => probe.iris.push(iri), { immediate: true, flush: 'sync' })
    return () => h('h2', resource.value?.data?.title)
  },
})

function createApi({ withDraft, dynamic = false }: { withDraft: boolean, dynamic?: boolean }) {
  const meta = (published: boolean, version: number) => ({ persisted: true, publishable: { published }, version })
  const records: Record<string, CwaResource> = {
    [LIVE]: { '@id': LIVE, '@type': 'Title', 'title': 'Live title', 'componentPositions': dynamic ? [] : [POSITION], '_metadata': meta(true, 1), ...(withDraft ? { draftResource: DRAFT } : {}) },
    ...(withDraft ? { [DRAFT]: { '@id': DRAFT, '@type': 'Title', 'title': 'Draft title', 'publishedResource': LIVE, 'componentPositions': [], '_metadata': meta(false, 1) } } : {}),
  }

  function shownToAdmin() {
    return records[DRAFT] ? DRAFT : LIVE
  }

  function respond(url: string): unknown {
    const [path, query] = url.split('?')
    switch (path) {
      case '/_/resource_manifest//': {
        const pageTree = { iri: PAGE, children: [{ iri: GROUP, children: [{ iri: POSITION, children: [{ iri: shownToAdmin(), children: [] }] }] }] }
        return { resource_iris: [{ iri: ROUTE, children: [dynamic ? { iri: PAGE_DATA, children: [pageTree] } : pageTree] }] }
      }
      case ROUTE:
        return { '@id': ROUTE, '@type': 'Route', 'path': '/', ...(dynamic ? { pageData: PAGE_DATA } : { page: PAGE }), '_metadata': { persisted: true } }
      case PAGE_DATA:
        return { '@id': PAGE_DATA, '@type': 'Article', 'page': PAGE, 'title': LIVE, '_metadata': { persisted: true } }
      case PAGE:
        return { '@id': PAGE, '@type': 'Page', 'componentGroups': [GROUP], '_metadata': { persisted: true } }
      case GROUP:
        return { '@id': GROUP, '@type': 'ComponentGroup', 'reference': `top_${PAGE}`, 'componentPositions': [POSITION], '_metadata': { persisted: true } }
      case POSITION:
        return { '@id': POSITION, '@type': 'ComponentPosition', 'componentGroup': GROUP, 'component': shownToAdmin(), 'sortValue': 0, ...(dynamic ? { pageDataProperty: 'title' } : {}), '_metadata': { persisted: true, isDynamicPosition: dynamic } }
      case LIVE:
        return query === 'published=true' ? records[LIVE] : records[shownToAdmin()]
      default:
        return path && records[path]
    }
  }

  async function raw(url: string) {
    requestsInFlight++
    await new Promise(resolve => setTimeout(resolve, 5))
    requestsInFlight--
    const body = respond(url)
    if (!body) {
      throw Object.assign(new Error('Not Found'), { statusCode: 404, status: 404 })
    }
    return { _data: structuredClone(body), headers: new Headers(), status: 200 }
  }

  async function write(url: string, options: { body: Record<string, unknown> }) {
    requestsInFlight++
    await new Promise(resolve => setTimeout(resolve, 5))
    requestsInFlight--
    const [path] = url.split('?') as [string]
    if (path === DRAFT && 'publishedAt' in options.body) {
      records[LIVE] = { ...records[LIVE]!, title: records[DRAFT]!.title, draftResource: undefined, _metadata: meta(true, 2) }
      delete records[DRAFT]
      return structuredClone(records[LIVE])
    }
    if (path === LIVE && !records[DRAFT]) {
      records[DRAFT] = { ...records[LIVE]!, ...options.body, '@id': DRAFT, 'draftResource': undefined, 'publishedResource': LIVE, 'componentPositions': [], '_metadata': meta(false, 1) } as CwaResource
      records[LIVE] = { ...records[LIVE]!, draftResource: DRAFT }
      return structuredClone(records[DRAFT])
    }
    records[path] = { ...records[path]!, ...options.body }
    return structuredClone(records[path])
  }

  return { raw, write }
}

const wrappers: VueWrapper<any>[] = []
let isAdmin: Ref<boolean>
let requestsInFlight = 0

async function settle() {
  do {
    await new Promise(resolve => setTimeout(resolve, 30))
  } while (requestsInFlight)
}

async function openPage({ withDraft, dynamic = false }: { withDraft: boolean, dynamic?: boolean }) {
  ResourceTypeFromIri.setPathPrefix(undefined)
  const pinia = createPinia()
  setActivePinia(pinia)
  isAdmin = ref(true)
  const api = createApi({ withDraft, dynamic })
  const resourcesStoreDef = new ResourcesStore('cwa')
  const fetcherStoreDef = new FetcherStore('cwa')
  const adminStoreDef = new AdminStore('cwa')
  const { setWriteHeader } = fakeWriteHeaders()
  const cwaFetch = { setWriteHeader, fetch: Object.assign(vi.fn(api.write), { raw: api.raw }) }
  const $router = { currentRoute: shallowRef({ path: '/', query: {}, meta: {} }) }
  const manager = new FetchStatusManager(fetcherStoreDef, { observeExpiry() {}, connectForMissingPage() {}, liveFor() {} } as never, {} as never, resourcesStoreDef, undefined, { runWithContext: (fn: () => unknown) => fn() } as never)
  const fetcher = new Fetcher(cwaFetch as never, manager, $router as never, resourcesStoreDef)
  const resources = new Resources(resourcesStoreDef, fetcherStoreDef)
  const events = new CwaEvents(CWA_EVENTS)
  const admin = new Admin(adminStoreDef, resourcesStoreDef, resources, {} as never, events)
  const app = createApp({})
  const resourcesManager = new ResourcesManager(cwaFetch as never, resourcesStoreDef, manager, new ErrorStore('cwa'), fetcher, admin, resources, app)
  const store = resourcesStoreDef.useStore()
  const $cwa = holder.cwa = {
    services: new CwaServices(),
    realtimeConfig: { enabled: false },
    apiUrlBase: 'https://api.test',
    cwaFetch,
    resources,
    resourcesManager,
    admin,
    events,
    componentGroupReorders: new ComponentGroupReorders(admin, resources, resourcesManager),
    auth: { isAdmin: computed(() => isAdmin.value), canEdit: computed(() => isAdmin.value), signedIn: computed(() => isAdmin.value), user: { '@id': '/users/1' }, hasRole: () => true },
    isStaticRender: false,
    addUniquePromise: async (_group: string, _key: string, fn: () => Promise<void>) => fn(),
    fetchResource: (event: any) => fetcher.fetchResource(event),
  }
  app.config.globalProperties.$cwa = $cwa as never

  await fetcher.fetchRoute({ path: '/', params: {}, matched: [{}], meta: { cwa: { fetch: true } }, query: {}, fullPath: '/' } as never)
  admin.toggleEdit(true)
  const page = mount(ComponentGroup, { props: { reference: 'top', location: PAGE }, attachTo: document.body, global: { components: { CwaComponentTitle } } })
  wrappers.push(page)
  await settle()

  admin.resourceStackManager.showManager.value = true
  ;(admin.resourceStackManager as unknown as { currentResourceStack: Ref<unknown[]> }).currentResourceStack.value = [{ iri: withDraft ? DRAFT : LIVE, domElements: ref([]), childIris: ref([]) }]
  await settle()

  return { store, admin, resourcesManager, page }
}

function editTitle(iri: Ref<string | undefined>) {
  let field!: ReturnType<typeof useCwaResourceModel<string>>
  wrappers.push(mount(defineComponent({
    setup() {
      field = useCwaResourceModel<string>(iri, 'title', { debounceTime: 0 })
      return () => null
    },
  })))
  return field
}

beforeEach(() => {
  vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: false, isClient: true })
  probe.log = []
  probe.iris = []
})

afterEach(async () => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  isAdmin.value = false
  await settle()
  vi.restoreAllMocks()
})

describe('a selected component moving between its draft and live versions', () => {
  test('publishing a draft updates the field in place and never rebuilds it', async () => {
    const { store, resourcesManager, page } = await openPage({ withDraft: true })
    expect(probe.log).toEqual([`mounted ${DRAFT}`])
    expect(store.current.byId[LIVE]?.data?.title).toBe('Live title')

    const published = await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()

    expect(published?.['@id']).toBe(LIVE)
    expect(store.current.byId[DRAFT]).toBeUndefined()
    expect(store.current.byId[POSITION]?.data?.component).toBe(LIVE)
    expect(store.current.byId[GROUP]?.data?.componentPositions).toEqual([POSITION])
    expect(probe.log).toEqual([`mounted ${DRAFT}`])
    expect(probe.iris).toEqual([DRAFT, LIVE])
    expect(page.findComponent(CwaComponentTitle).props('iri')).toBe(LIVE)
    expect(page.text()).toBe('Draft title')
  })

  test('publishing the selected draft keeps its component selected, on the live version', async () => {
    const { store, admin, resourcesManager } = await openPage({ withDraft: true })

    await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()

    expect(store.current.byId[DRAFT]).toBeUndefined()
    expect(admin.resourceStackManager.currentIri.value).toBe(LIVE)
    expect(admin.resourceStackManager.showManager.value).toBe(true)
    expect(probe.log).toEqual([`mounted ${DRAFT}`])
  })

  test('publishing the selected draft in a page data slot keeps its component mounted, on the live version', async () => {
    const { store, admin, resourcesManager, page } = await openPage({ withDraft: true, dynamic: true })
    expect(probe.log).toEqual([`mounted ${DRAFT}`])

    await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()

    expect(store.current.byId[DRAFT]).toBeUndefined()
    expect(admin.resourceStackManager.currentIri.value).toBe(LIVE)
    expect(probe.log).toEqual([`mounted ${DRAFT}`])
    expect(probe.iris).toEqual([DRAFT, LIVE])
    expect(page.findComponent(CwaComponentTitle).props('iri')).toBe(LIVE)
    expect(page.text()).toBe('Draft title')
  })

  test('typing straight after publishing goes to a new draft of the live component, and the selection follows it', async () => {
    const { store, admin, resourcesManager } = await openPage({ withDraft: true })
    const field = editTitle(admin.resourceStackManager.currentIri)

    await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()
    field.model.value = 'Typed after publishing'
    await settle()

    expect(store.current.byId[DRAFT]?.data?.title).toBe('Typed after publishing')
    expect(store.current.byId[LIVE]?.data?.title).toBe('Draft title')
    expect(admin.resourceStackManager.currentIri.value).toBe(DRAFT)
    expect(admin.resourceStackManager.showManager.value).toBe(true)
  })

  test('the first save into a published component moves the field to its new draft in place', async () => {
    const { store, admin, page } = await openPage({ withDraft: false })
    expect(probe.log).toEqual([`mounted ${LIVE}`])
    const field = editTitle(admin.resourceStackManager.currentIri)

    field.model.value = 'Typed title'
    await settle()

    expect(store.current.byId[DRAFT]?.data?.title).toBe('Typed title')
    expect(admin.resourceStackManager.currentIri.value).toBe(DRAFT)
    expect(probe.log).toEqual([`mounted ${LIVE}`])
    expect(probe.iris).toEqual([LIVE, DRAFT])
    expect(page.findComponent(CwaComponentTitle).props('iri')).toBe(DRAFT)
    expect(page.text()).toBe('Typed title')
  })
})
