// @vitest-environment nuxt
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, createApp, defineComponent, h, ref, shallowRef, toRef } from 'vue'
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
import { installFakeEventSource } from '../utils/fake-event-source'
import { fakeWriteHeaders } from '../utils/fake-write-headers'
import { CwaServices } from '#cwa/cwa-services'
import { startMercure } from './realtime-harness'

const holder = vi.hoisted(() => ({ cwa: undefined as any }))
mockNuxtImport('useCwa', () => () => holder.cwa)

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => toast }))

const ROUTE = '/_/routes//'
const PAGE = '/_/pages/page'
const GROUP = '/_/component_groups/group'
const POSITION = '/_/component_positions/position'
const LIVE = '/component/titles/live'
const DRAFT = '/component/titles/draft'
const NEXT = '/component/titles/next'
const MADE = '/component/titles/made'

const CwaComponentTitle = defineComponent({
  props: { iri: { type: String, required: true } },
  setup(props) {
    const resource = useCwaResource(toRef(props, 'iri')).getResource()
    return () => h('h2', resource.value?.data?.title)
  },
})

interface Write { method: string, path: string, ifMatch?: string, body: unknown }

function notFound() {
  return Object.assign(new Error('Not Found'), { statusCode: 404, status: 404 })
}

function createApi() {
  const meta = (published: boolean, version: number) => ({ persisted: true, publishable: { published }, version })
  const records: Record<string, CwaResource> = {
    [LIVE]: { '@id': LIVE, '@type': 'Title', 'title': 'Live title', 'draftResource': DRAFT, 'componentPositions': [POSITION], '_metadata': meta(true, 1) },
    [DRAFT]: { '@id': DRAFT, '@type': 'Title', 'title': 'First draft', 'publishedResource': LIVE, 'componentPositions': [], '_metadata': meta(false, 1) },
  }
  const writes: Write[] = []
  const reads: string[] = []
  const refusesWrites = new Set<string>()

  function shownToAdmin() {
    const draft = records[LIVE]!.draftResource
    return typeof draft === 'string' && records[draft] ? draft : LIVE
  }

  function respond(url: string): unknown {
    const [path, query] = url.split('?')
    switch (path) {
      case '/_/resource_manifest//':
        return { resource_iris: [{ iri: ROUTE, children: [{ iri: PAGE, children: [{ iri: GROUP, children: [{ iri: POSITION, children: [{ iri: DRAFT, children: [] }] }] }] }] }] }
      case ROUTE:
        return { '@id': ROUTE, '@type': 'Route', 'path': '/', 'page': PAGE, '_metadata': { persisted: true } }
      case PAGE:
        return { '@id': PAGE, '@type': 'Page', 'componentGroups': [GROUP], '_metadata': { persisted: true } }
      case GROUP:
        return { '@id': GROUP, '@type': 'ComponentGroup', 'reference': `top_${PAGE}`, 'componentPositions': [POSITION], '_metadata': { persisted: true } }
      case POSITION:
        return { '@id': POSITION, '@type': 'ComponentPosition', 'componentGroup': GROUP, 'component': shownToAdmin(), 'sortValue': 0, '_metadata': { persisted: true } }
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
    reads.push(url)
    const body = respond(url)
    if (!body) {
      throw notFound()
    }
    return { _data: structuredClone(body), headers: new Headers(), status: 200 }
  }

  async function write(url: string, options: { method: string, headers: Record<string, string>, body: Record<string, unknown> }) {
    writes.push({ method: options.method, path: url, ifMatch: options.headers['If-Match'], body: options.body })
    if (writes.length > 6) {
      throw new Error('Too many writes')
    }
    requestsInFlight++
    await new Promise(resolve => setTimeout(resolve, 5))
    requestsInFlight--
    const [path, query] = url.split('?') as [string, string | undefined]
    const stored = records[path]
    if (!stored || refusesWrites.has(path)) {
      throw notFound()
    }
    const version = stored._metadata.version as number
    if (path === LIVE && query === 'published=false') {
      records[MADE] = { ...stored, ...options.body, '@id': MADE, 'draftResource': undefined, 'publishedResource': LIVE, 'componentPositions': [], '_metadata': meta(false, 1) } as CwaResource
      records[LIVE] = { ...stored, draftResource: MADE }
      return structuredClone(records[MADE])
    }
    if ('publishedAt' in options.body) {
      const live = records[LIVE]!
      records[LIVE] = { ...live, title: stored.title, draftResource: undefined, _metadata: meta(true, (live._metadata.version as number) + 1) }
      delete records[path]
      return structuredClone(records[LIVE])
    }
    records[path] = { ...stored, ...options.body, _metadata: { ...stored._metadata, version: version + 1 } }
    return structuredClone(records[path])
  }

  function publishedElsewhere({ newDraft }: { newDraft: boolean }) {
    const draft = records[DRAFT]!
    records[LIVE] = { ...records[LIVE]!, title: draft.title, draftResource: newDraft ? NEXT : undefined, _metadata: meta(true, 2) }
    delete records[DRAFT]
    if (newDraft) {
      records[NEXT] = { '@id': NEXT, '@type': 'Title', 'title': 'Second draft', 'publishedResource': LIVE, 'componentPositions': [], '_metadata': meta(false, 4) }
    }
  }

  return { raw, write, writes, reads, records, refusesWrites, publishedElsewhere }
}

let hub: ReturnType<typeof installFakeEventSource>
let wrappers: VueWrapper<any>[] = []
let isAdmin: Ref<boolean>
let requestsInFlight = 0

async function settle() {
  do {
    await new Promise(resolve => setTimeout(resolve, 30))
  } while (requestsInFlight)
}

async function openPage({ connectFirst = false, server = true }: { connectFirst?: boolean, server?: boolean } = {}) {
  ResourceTypeFromIri.setPathPrefix(undefined)
  const pinia = createPinia()
  setActivePinia(pinia)
  isAdmin = ref(true)
  const api = createApi()
  const resourcesStoreDef = new ResourcesStore('cwa')
  const fetcherStoreDef = new FetcherStore('cwa')
  const adminStoreDef = new AdminStore('cwa')
  const { writeHeaders, setWriteHeader } = fakeWriteHeaders()
  const cwaFetch = { setWriteHeader, fetch: Object.assign(vi.fn(api.write), { raw: api.raw }) }
  const $router = { currentRoute: shallowRef({ path: '/', query: {}, meta: {} }) }
  const manager = new FetchStatusManager(fetcherStoreDef, { observeExpiry() {}, connectForMissingPage() {}, liveFor() {} } as never, {} as never, resourcesStoreDef, undefined, { runWithContext: (fn: () => unknown) => fn() } as never)
  const fetcher = new Fetcher(cwaFetch as never, manager, $router as never, resourcesStoreDef)
  const resources = new Resources(resourcesStoreDef, fetcherStoreDef)
  const admin = new Admin(adminStoreDef, resourcesStoreDef, resources, {} as never)
  const app = createApp({})
  const resourcesManager = new ResourcesManager(cwaFetch as never, resourcesStoreDef, manager, new ErrorStore('cwa'), fetcher, admin, resources, app)
  const store = resourcesStoreDef.useStore()
  const $cwa = holder.cwa = {
    services: new CwaServices(),
    realtimeConfig: { enabled: true },
    apiUrlBase: 'https://api.test',
    cwaFetch,
    resources,
    resourcesManager,
    admin,
    componentGroupReorders: new ComponentGroupReorders(admin, resources, resourcesManager),
    auth: { isAdmin: computed(() => isAdmin.value), canEdit: computed(() => isAdmin.value), signedIn: computed(() => isAdmin.value), user: { '@id': '/users/1' }, hasRole: () => true },
    isStaticRender: false,
    addUniquePromise: async (_group: string, _key: string, fn: () => Promise<void>) => fn(),
    fetchResource: (event: any) => fetcher.fetchResource(event),
  }
  app.config.globalProperties.$cwa = $cwa

  async function connect() {
    setActivePinia(pinia)
    startMercure({ $cwa, resourcesStoreDef, fetcherStoreDef, fetcher, requestCount: resourcesManager.requestCount, $router })
    await vi.waitFor(() => expect(writeHeaders['X-CWA-Client-Id']).toBeDefined(), { timeout: 10000 })
    await vi.waitFor(() => expect(hub.instances.length).toBeGreaterThan(0))
    hub.latest().open()
  }

  connectFirst && await connect()
  await fetcher.fetchRoute({ path: '/', params: {}, matched: [{}], meta: { cwa: { fetch: true } }, query: {}, fullPath: '/' } as never)
  if (server) {
    Object.values(store.current.byId).forEach((resource) => {
      resource.apiState = { ...resource.apiState, ssr: true, fetchedAt: Date.now() + 3_600_000 } as typeof resource.apiState
    })
  }
  admin.toggleEdit(true)
  wrappers.push(mount(ComponentGroup, { props: { reference: 'top', location: PAGE }, attachTo: document.body, global: { components: { CwaComponentTitle } } }))
  await settle()

  function select(iri: string) {
    admin.resourceStackManager.showManager.value = true
    ;(admin.resourceStackManager as unknown as { currentResourceStack: Ref<unknown[]> }).currentResourceStack.value = [{ iri, domElements: ref([]), childIris: ref([]) }]
  }

  return { api, store, admin, resourcesManager, connect, select }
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

beforeAll(() => import('#cwa/admin/realtime/realtime-session'))

beforeEach(() => {
  vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: false, isClient: true })
  hub = installFakeEventSource()
})

afterEach(async () => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  wrappers = []
  isAdmin.value = false
  await settle()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a draft published and replaced by someone else before this tab\'s Mercure connection opened', () => {
  test('Publish sent to the deleted draft re-reads the live component, then publishes its current draft with that draft\'s version', async () => {
    const { api, store, resourcesManager, select, admin } = await openPage()
    select(DRAFT)
    expect(admin.resourceStackManager.currentIri.value).toBe(DRAFT)
    api.publishedElsewhere({ newDraft: true })
    const readsBefore = api.reads.length

    const published = await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()

    expect(api.writes).toEqual([
      { method: 'PATCH', path: DRAFT, ifMatch: '"1"', body: { publishedAt: 'now' } },
      { method: 'PATCH', path: NEXT, ifMatch: '"4"', body: { publishedAt: 'now' } },
    ])
    expect(api.reads.slice(readsBefore)).toEqual([`${LIVE}?published=true`, NEXT, POSITION])
    expect(published?.['@id']).toBe(LIVE)
    expect(resourcesManager.errors).toEqual([])
    expect(store.current.byId[DRAFT]).toBeUndefined()
    expect(store.current.byId[NEXT]).toBeUndefined()
    expect(store.current.byId[LIVE]?.data?.title).toBe('Second draft')
  })

  test.each([
    { remaining: 'a new draft', newDraft: true, retried: NEXT, ifMatch: '"4"', draft: NEXT },
    { remaining: 'no draft', newDraft: false, retried: `${LIVE}?published=false`, ifMatch: '"2"', draft: MADE },
  ])('a field save to the deleted draft, with $remaining left, goes to the current draft and keeps every letter typed', async ({ newDraft, retried, ifMatch, draft }) => {
    const { api, store, select, admin, resourcesManager } = await openPage()
    select(DRAFT)
    const field = editTitle(admin.resourceStackManager.currentIri)
    api.publishedElsewhere({ newDraft })

    field.model.value = 'M'
    await vi.waitFor(() => expect(api.writes).toHaveLength(1), { interval: 1 })
    field.model.value = 'Mi'
    field.model.value = 'Min'
    field.model.value = 'Mine'
    await settle()
    await vi.waitFor(() => expect(store.current.byId[draft]?.data?.title).toBe('Mine'))

    expect(api.writes.map(({ path, ifMatch, body }) => ({ path, ifMatch, body }))).toEqual([
      { path: DRAFT, ifMatch: '"1"', body: { title: 'M' } },
      { path: retried, ifMatch, body: { title: 'M' } },
      { path: draft, ifMatch: newDraft ? '"5"' : '"1"', body: { title: 'Mine' } },
    ])
    expect(admin.resourceStackManager.currentIri.value).toBe(draft)
    expect(field.model.value).toBe('Mine')
    expect(field.state.value.status).not.toBe('error')
    expect(resourcesManager.errors).toEqual([])
    expect(store.current.byId[DRAFT]).toBeUndefined()
  })

  test('Publish pressed while a field\'s save to the deleted draft is sent again waits for it, then publishes the current draft', async () => {
    const { api, store, select, admin, resourcesManager } = await openPage()
    select(DRAFT)
    const field = editTitle(admin.resourceStackManager.currentIri)
    api.publishedElsewhere({ newDraft: true })

    field.model.value = 'Mine'
    await vi.waitFor(() => expect(api.writes).toHaveLength(1), { interval: 1 })
    const published = await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()

    expect(api.writes.map(({ path, ifMatch, body }) => ({ path, ifMatch, body }))).toEqual([
      { path: DRAFT, ifMatch: '"1"', body: { title: 'Mine' } },
      { path: NEXT, ifMatch: '"4"', body: { title: 'Mine' } },
      { path: NEXT, ifMatch: '"5"', body: { publishedAt: 'now' } },
    ])
    expect(published?.['@id']).toBe(LIVE)
    expect(store.current.byId[LIVE]?.data?.title).toBe('Mine')
    expect(resourcesManager.errors).toEqual([])
  })

  test('a second 404 after the retry stops and shows the error', async () => {
    const { api, resourcesManager, select } = await openPage()
    select(DRAFT)
    api.publishedElsewhere({ newDraft: true })
    api.refusesWrites.add(NEXT)

    const published = await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()

    expect(published).toBeUndefined()
    expect(api.writes.map(({ path }) => path)).toEqual([DRAFT, NEXT])
    expect(resourcesManager.errors).toHaveLength(1)
    expect(resourcesManager.errors[0]?.statusCode).toBe(404)
  })
})

describe('selecting a component after this tab\'s Mercure connection opened', () => {
  test.each([
    { loaded: 'on the server, whose clock is an hour ahead', server: true },
    { loaded: 'in the browser', server: false },
  ])('a component loaded $loaded before the connection opened is re-read alone, and only once', async ({ server }) => {
    const { api, store, admin, connect, select } = await openPage({ server })
    await connect()
    await settle()
    api.publishedElsewhere({ newDraft: true })
    const readsBefore = api.reads.length

    select(DRAFT)
    await settle()

    expect(api.reads.slice(readsBefore)).toEqual([`${LIVE}?published=true`, NEXT])
    expect(admin.resourceStackManager.currentIri.value).toBe(NEXT)
    expect(store.current.byId[DRAFT]).toBeUndefined()
    expect(store.current.byId[NEXT]?.data?.title).toBe('Second draft')

    admin.resourceStackManager.resetStack()
    await settle()
    select(LIVE)
    await settle()
    expect(api.reads.slice(readsBefore)).toEqual([`${LIVE}?published=true`, NEXT])
  })

  test('a component loaded after the connection opened is not re-read', async () => {
    const { api, select } = await openPage({ connectFirst: true, server: false })
    await settle()
    const readsBefore = api.reads.length

    select(DRAFT)
    await settle()

    expect(api.reads.slice(readsBefore)).toEqual([])
  })
})
