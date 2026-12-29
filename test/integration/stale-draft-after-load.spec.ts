// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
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
import { RemoteChanges } from '#cwa/admin/realtime/remote-changes'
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

  function publishedElsewhere({ newDraft, title = 'Second draft', liveTitle }: { newDraft: boolean, title?: string, liveTitle?: string }) {
    const draft = records[DRAFT]!
    records[LIVE] = { ...records[LIVE]!, title: liveTitle ?? draft.title, draftResource: newDraft ? NEXT : undefined, _metadata: meta(true, 2) }
    delete records[DRAFT]
    if (newDraft) {
      records[NEXT] = { '@id': NEXT, '@type': 'Title', title, 'publishedResource': LIVE, 'componentPositions': [], '_metadata': meta(false, 4) }
    }
  }

  return { raw, write, writes, reads, records, refusesWrites, publishedElsewhere }
}

let wrappers: VueWrapper<any>[] = []
let isAdmin: Ref<boolean>
let requestsInFlight = 0

async function settle() {
  do {
    await new Promise(resolve => setTimeout(resolve, 30))
  } while (requestsInFlight)
}

async function openPage({ realtime = true } = {}) {
  ResourceTypeFromIri.setPathPrefix(undefined)
  const pinia = createPinia()
  setActivePinia(pinia)
  isAdmin = ref(true)
  const api = createApi()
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
  realtime && new RemoteChanges($cwa as never, store as never).connect()

  await fetcher.fetchRoute({ path: '/', params: {}, matched: [{}], meta: { cwa: { fetch: true } }, query: {}, fullPath: '/' } as never)
  Object.values(store.current.byId).forEach((resource) => {
    resource.apiState.ssr = true
  })
  admin.toggleEdit(true)
  wrappers.push(mount(ComponentGroup, { props: { reference: 'top', location: PAGE }, attachTo: document.body, global: { components: { CwaComponentTitle } } }))
  await settle()

  function select(iri: string) {
    admin.resourceStackManager.showManager.value = true
    ;(admin.resourceStackManager as unknown as { currentResourceStack: Ref<unknown[]> }).currentResourceStack.value = [{ iri, domElements: ref([]), childIris: ref([]) }]
  }

  return { api, store, admin, resourcesManager, select }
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
  test('Publish sent to the deleted draft finds someone else\'s newer draft, publishes nothing and holds the title as a conflict', async () => {
    const { api, store, resourcesManager, select, admin } = await openPage()
    select(DRAFT)
    const field = editTitle(admin.resourceStackManager.currentIri)
    api.publishedElsewhere({ newDraft: true })
    const busyWhenShown: unknown[] = []
    const onHeld = vi.fn(() => {
      busyWhenShown.push(resourcesManager.isBusy(NEXT))
    })

    const published = await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' }, onHeld })
    await settle()

    expect(published).toBeUndefined()
    expect(onHeld).toHaveBeenCalledOnce()
    expect(busyWhenShown).toEqual([false])
    expect(api.writes).toEqual([{ method: 'PATCH', path: DRAFT, ifMatch: '"1"', body: { publishedAt: 'now' } }])
    expect(resourcesManager.errors).toEqual([])
    expect(admin.resourceStackManager.currentIri.value).toBe(NEXT)
    expect(store.current.byId[DRAFT]).toBeUndefined()
    expect(store.current.byId[NEXT]?.data?.title).toBe('Second draft')
    expect(field.remoteChange.value?.value).toBe('Second draft')
    expect(field.model.value).toBe('First draft')
    expect(field.state.value.status).toBe('conflict')

    const pressedAgain = await resourcesManager.updateResource({ endpoint: NEXT, data: { publishedAt: 'now' }, onHeld })
    expect(pressedAgain).toBeUndefined()
    expect(onHeld).toHaveBeenCalledTimes(2)
    expect(api.writes).toHaveLength(1)
  })

  test.each([
    { answer: 'Keep mine', keep: true, sent: [{ path: NEXT, ifMatch: '"4"', body: { title: 'First draft' } }, { path: NEXT, ifMatch: '"5"', body: { publishedAt: 'now' } }], live: 'First draft' },
    { answer: 'Use theirs', keep: false, sent: [{ path: NEXT, ifMatch: '"4"', body: { publishedAt: 'now' } }], live: 'Second draft' },
  ])('after $answer on the held title, a second Publish publishes what the admin chose', async ({ keep, sent, live }) => {
    const { api, store, resourcesManager, select, admin } = await openPage()
    select(DRAFT)
    const field = editTitle(admin.resourceStackManager.currentIri)
    api.publishedElsewhere({ newDraft: true })
    await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()

    keep ? await field.remoteChange.value!.keep() : field.remoteChange.value!.accept()
    await settle()
    const published = await resourcesManager.updateResource({ endpoint: NEXT, data: { publishedAt: 'now' } })
    await settle()

    expect(api.writes.slice(1).map(({ path, ifMatch, body }) => ({ path, ifMatch, body }))).toEqual(sent)
    expect(published?.['@id']).toBe(LIVE)
    expect(store.current.byId[LIVE]?.data?.title).toBe(live)
    expect(resourcesManager.errors).toEqual([])
  })

  test('Publish sent to the deleted draft publishes the current draft when it holds what the admin had', async () => {
    const { api, store, resourcesManager, select } = await openPage()
    select(DRAFT)
    api.publishedElsewhere({ newDraft: true, title: 'First draft' })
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
    expect(store.current.byId[LIVE]?.data?.title).toBe('First draft')
  })

  test('Publish whose draft another admin\'s publish removed from the store while it was sent still compares the current draft with what the admin had, and publishes it when it holds the same', async () => {
    const { api, store, resourcesManager, select } = await openPage()
    select(DRAFT)
    api.publishedElsewhere({ newDraft: true, title: 'First draft' })

    const record = api.writes.push.bind(api.writes)
    api.writes.push = (...sent) => {
      Reflect.deleteProperty(api.writes, 'push')
      const count = record(...sent)
      ;(resourcesManager as unknown as { removeResource: (event: { resource: string }) => void }).removeResource({ resource: DRAFT })
      return count
    }

    const published = await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()

    expect(api.writes).toEqual([
      { method: 'PATCH', path: DRAFT, ifMatch: '"1"', body: { publishedAt: 'now' } },
      { method: 'PATCH', path: NEXT, ifMatch: '"4"', body: { publishedAt: 'now' } },
    ])
    expect(published?.['@id']).toBe(LIVE)
    expect(resourcesManager.errors).toEqual([])
    expect(store.current.byId[LIVE]?.data?.title).toBe('First draft')
  })

  test('Publish sent to a draft someone else published unchanged sends nothing more, as what the admin had is live, and keeps the component selected on its live version', async () => {
    const { api, store, resourcesManager, select, admin } = await openPage()
    select(DRAFT)
    api.publishedElsewhere({ newDraft: false })

    const published = await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()

    expect(api.writes.map(({ path }) => path)).toEqual([DRAFT])
    expect(published?.['@id']).toBe(LIVE)
    expect(resourcesManager.errors).toEqual([])
    expect(store.current.byId[DRAFT]).toBeUndefined()
    expect(store.current.byId[LIVE]?.data?.title).toBe('First draft')
    expect(admin.resourceStackManager.currentIri.value).toBe(LIVE)
  })

  test('Publish sent to a draft someone else changed and published holds the title as a conflict against the live version, and Keep mine saves the admin\'s title', async () => {
    const { api, resourcesManager, select, admin } = await openPage()
    select(DRAFT)
    const field = editTitle(admin.resourceStackManager.currentIri)
    api.publishedElsewhere({ newDraft: false, liveTitle: 'Their title' })

    const published = await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()

    expect(published).toBeUndefined()
    expect(api.writes.map(({ path }) => path)).toEqual([DRAFT])
    expect(admin.resourceStackManager.currentIri.value).toBe(LIVE)
    expect(field.remoteChange.value?.value).toBe('Their title')

    await field.remoteChange.value!.keep()
    await settle()

    expect(api.writes.slice(1).map(({ path, body }) => ({ path, body }))).toEqual([{ path: LIVE, body: { title: 'First draft' } }])
    expect(resourcesManager.errors).toEqual([])
  })

  test('without real-time conflicts, Publish sent to the deleted draft shows the error and publishes nothing it had not seen', async () => {
    const { api, resourcesManager, select } = await openPage({ realtime: false })
    select(DRAFT)
    api.publishedElsewhere({ newDraft: true })

    const published = await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()

    expect(published).toBeUndefined()
    expect(api.writes.map(({ path }) => path)).toEqual([DRAFT])
    expect(resourcesManager.errors).toHaveLength(1)
    expect(resourcesManager.errors[0]?.statusCode).toBe(404)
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
    api.publishedElsewhere({ newDraft: true, title: 'First draft' })
    api.refusesWrites.add(NEXT)

    const published = await resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    await settle()

    expect(published).toBeUndefined()
    expect(api.writes.map(({ path }) => path)).toEqual([DRAFT, NEXT])
    expect(resourcesManager.errors).toHaveLength(1)
    expect(resourcesManager.errors[0]?.statusCode).toBe(404)
  })
})
