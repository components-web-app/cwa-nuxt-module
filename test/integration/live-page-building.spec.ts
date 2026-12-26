// @vitest-environment nuxt
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h, ref, shallowRef, toRef } from 'vue'
import type { Ref } from 'vue'
import { mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import * as processComposables from '#cwa/utils/process'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import { MercureStore } from '#cwa/storage/stores/mercure/mercure-store'
import { AdminStore } from '#cwa/storage/stores/admin/admin-store'
import { ErrorStore } from '#cwa/storage/stores/error/error-store'
import FetchStatusManager from '#cwa/api/fetcher/fetch-status-manager'
import Fetcher from '#cwa/api/fetcher/fetcher'
import Mercure from '#cwa/api/mercure/mercure'
import { Resources } from '#cwa/resources/resources'
import { ResourcesManager } from '#cwa/resources/resources-manager'
import { ResourceTypeFromIri } from '#cwa/resources/resource-utils'
import type { CwaResource } from '#cwa/resources/resource-utils'
import Admin from '#cwa/admin/admin'
import { watchRealtime } from '#cwa/admin/realtime/realtime-start'
import { ComponentGroupReorders } from '#cwa/admin/reorder/component-group-reorder'
import { useCwaResource } from '#cwa/composables/cwa-resource'
import ComponentGroup from '#cwa/templates/components/main/ComponentGroup.vue'
import { installFakeEventSource } from '../utils/fake-event-source'
import { fakeWriteHeaders } from '../utils/fake-write-headers'
import { CwaServices } from '#cwa/cwa-services'
import { HUB } from './realtime-harness'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const holder = vi.hoisted(() => ({ cwa: undefined as any }))
mockNuxtImport('useCwa', () => () => holder.cwa)

const error = vi.hoisted(() => ({ show: vi.fn(), clear: vi.fn() }))
vi.mock('nuxt/app', async importOriginal => ({
  ...await importOriginal<object>(),
  showError: error.show,
  clearError: error.clear,
  useError: () => ({ value: undefined }),
}))

const PAGE = '/_/pages/page'
const LAYOUT = '/_/layouts/layout'
const GROUP = '/_/component_groups/group'
const PATH = '/new-page'
const ROUTE = `/_/routes/${PATH}`
const OTHER_TAB = { clientId: 'other-tab', userId: '/users/2' }

const CwaComponentTitle = defineComponent({
  props: { iri: { type: String, required: true } },
  setup(props) {
    const resource = useCwaResource(toRef(props, 'iri')).getResource()
    const nested = computed<string[]>(() => resource.value?.data?.componentGroups ?? [])
    return () => h('div', [
      h('h2', resource.value?.data?.title),
      ...nested.value.map(iri => h(ComponentGroup, { key: iri, reference: holder.cwa.resources.getResource(iri).value?.data?.reference.split('_')[0], location: props.iri })),
    ])
  },
})

function createApi() {
  const stored = new Map<string, CwaResource>()
  const save = (resource: Partial<CwaResource> & { '@id': string }) => {
    const version = (stored.get(resource['@id'])?._metadata?.version ?? 0) + 1
    const next = { ...stored.get(resource['@id']), ...resource, _metadata: { persisted: true, version } } as CwaResource
    stored.set(resource['@id'], next)
    return next
  }
  const update = (iri: string) => structuredClone(stored.get(iri)!)
  const asWriter = (iri: string) => ({ ...update(iri), _metadata: { ...update(iri)._metadata, lastWrite: OTHER_TAB } })

  save({ '@id': LAYOUT, '@type': 'Layout', 'reference': 'main', 'pages': [PAGE] })
  save({ '@id': PAGE, '@type': 'Page', 'layout': LAYOUT, 'componentGroups': [] })

  let count = 0
  const addGroup = (iri: string, reference: string, location: string) => {
    save({ '@id': iri, '@type': 'ComponentGroup', 'reference': `${reference}_${location}`, 'componentPositions': [] })
    save({ '@id': location, 'componentGroups': [...stored.get(location)!.componentGroups ?? [], iri] })
  }
  const addComponent = (title: string, group = GROUP) => {
    const n = ++count
    const component = `/component/titles/${n}`
    const position = `/_/component_positions/${n}`
    save({ '@id': component, '@type': 'Title', title, 'componentPositions': [position] })
    save({ '@id': position, '@type': 'ComponentPosition', 'componentGroup': group, component, 'sortValue': n })
    save({ '@id': group, 'componentPositions': [...stored.get(group)!.componentPositions, position] })
    return { component, position, group }
  }
  const addDraft = (title: string) => {
    const added = addComponent(title)
    const { component: _hidden, ...position } = stored.get(added.position)!
    stored.set(added.position, position as CwaResource)
    return { ...added, publish: () => save({ '@id': added.position, 'component': added.component }) }
  }
  const remove = ({ position, group }: { position: string, group: string }) => {
    stored.delete(position)
    save({ '@id': group, 'componentPositions': stored.get(group)!.componentPositions.filter((iri: string) => iri !== position) })
  }
  const addRoute = (route: Partial<CwaResource> = {}) => save({ '@id': ROUTE, '@type': 'Route', 'path': PATH, 'page': PAGE, ...route })

  const requests: string[] = []
  const slow = new Set<string>()
  const raw = vi.fn(async (url: string) => {
    requests.push(url)
    requestsInFlight++
    await new Promise(resolve => setTimeout(resolve, slow.has(url.split('?')[0]!) ? 60 : 5))
    requestsInFlight--
    const headers = new Headers()
    const path = url.split('?')[0]!
    if (path === '/_/site_config_parameters') {
      headers.set('link', `<${HUB}>; rel="mercure"`)
      return { _data: { '@id': path, 'member': [] }, headers, status: 200 }
    }
    if (path.startsWith('/_/resource_manifest/')) {
      return { _data: { resource_iris: [] }, headers, status: 200 }
    }
    const body = stored.get(path) ?? [...stored.values()].find(resource => `/_/component_groups/${resource.reference}` === path)
    if (!body) {
      throw Object.assign(new Error('Not Found'), { statusCode: 404 })
    }
    return { _data: structuredClone(body), headers, status: 200 }
  })
  return { save, update, asWriter, addGroup, addComponent, addDraft, remove, addRoute, requests, slow, raw }
}

let hub: ReturnType<typeof installFakeEventSource>
let wrapper: VueWrapper<any> | undefined
let canEdit: Ref<boolean>
let requestsInFlight = 0

async function settle() {
  do {
    await new Promise(resolve => setTimeout(resolve, 30))
  } while (requestsInFlight)
}

interface PageOptions { editor: boolean, path?: string, group?: boolean, navigated?: boolean, prepare?: (api: ReturnType<typeof createApi>) => void }

async function open({ editor, path, group = true, navigated = false, prepare }: PageOptions) {
  ResourceTypeFromIri.setPathPrefix(undefined)
  const pinia = createPinia()
  setActivePinia(pinia)
  canEdit = ref(editor)
  const api = createApi()
  group && api.addGroup(GROUP, 'primary', PAGE)
  prepare?.(api)

  const resourcesStoreDef = new ResourcesStore('cwa')
  const fetcherStoreDef = new FetcherStore('cwa')
  const mercureStoreDef = new MercureStore('cwa')
  const adminStoreDef = new AdminStore('cwa')
  const { writeHeaders, setWriteHeader } = fakeWriteHeaders()
  const create = vi.fn(async (_endpoint: string, { body }: { body: { reference: string } }) => {
    api.save({ '@id': GROUP, '@type': 'ComponentGroup', 'componentPositions': [], ...body })
    return api.update(GROUP)
  })
  const cwaFetch = { setWriteHeader, fetch: Object.assign(create, { raw: api.raw }) }
  const route = path
    ? { path, params: {}, matched: [{}], meta: { cwa: { fetch: true } }, query: {}, fullPath: path }
    : { path: '/', params: {}, matched: [{}], meta: { cwa: { fetch: { iri: PAGE } } }, query: {}, fullPath: '/' }
  const $router = { currentRoute: shallowRef(route), replace: vi.fn() }
  const nuxtApp = { $router, runWithContext: (fn: () => unknown) => fn() } as any
  const events = new CwaEvents(CWA_EVENTS)
  const mercure = new Mercure(mercureStoreDef, resourcesStoreDef, fetcherStoreDef, nuxtApp, events)
  const manager = new FetchStatusManager(fetcherStoreDef, mercure, { setDocsPathFromLinkHeader() {} } as never, resourcesStoreDef, undefined, nuxtApp)
  const fetcher = new Fetcher(cwaFetch as never, manager, $router as never, resourcesStoreDef)
  const resources = new Resources(resourcesStoreDef, fetcherStoreDef)
  const admin = new Admin(adminStoreDef, resourcesStoreDef, resources, {} as never, events)
  const resourcesManager = new ResourcesManager(cwaFetch as never, resourcesStoreDef, manager, new ErrorStore('cwa'), fetcher, admin, resources, {} as never)
  mercure.setFetcher(fetcher)
  mercure.setRequestCount(resourcesManager.requestCount)
  const store = resourcesStoreDef.useStore()
  const mercureStore = mercureStoreDef.useStore()
  const $cwa = holder.cwa = {
    services: new CwaServices(),
    realtimeConfig: undefined,
    apiUrlBase: 'https://api.test',
    cwaFetch,
    resources,
    resourcesManager,
    admin,
    events,
    componentGroupReorders: new ComponentGroupReorders(admin, resources, resourcesManager),
    auth: { isAdmin: computed(() => canEdit.value), canEdit: computed(() => canEdit.value), signedIn: computed(() => canEdit.value), user: editor ? { '@id': '/users/1' } : undefined, hasRole: () => editor },
    isStaticRender: false,
    addUniquePromise: async (_group: string, _key: string, fn: () => Promise<void>) => fn(),
    fetchResource: (event: any) => fetcher.fetchResource(event),
  }
  nuxtApp.$cwa = $cwa

  await fetcher.fetchRoute(route as never)
  if (!path) {
    mercureStore.hub = HUB
    wrapper = mount(ComponentGroup, { props: { reference: 'primary', location: PAGE }, attachTo: document.body, global: { components: { CwaComponentTitle } } })
  }
  await settle()
  setActivePinia(pinia)
  !navigated && mercure.init()
  await vi.waitFor(() => expect(hub.instances.length).toBeGreaterThan(0), { timeout: 5000 })
  watchRealtime({ $cwa: $cwa as never, nuxtApp, resourcesStore: store, mercureStore, setSink: sink => mercure.setSink(sink) })
  editor && await vi.waitFor(() => expect(writeHeaders['X-CWA-Client-Id']).toBeDefined(), { timeout: 10000 })

  const deliver = (...iris: string[]) => iris.forEach(iri => hub.deliver(editor ? api.asWriter(iri) : api.update(iri)))
  const titles = () => wrapper!.findAll('h2').map(title => title.text())
  return { api, store, fetcher, $router, resourcesManager, deliver, titles }
}

vi.setConfig({ testTimeout: 15000 })

beforeAll(() => Promise.all([import('#cwa/admin/realtime/realtime-session'), import('#cwa/api/mercure/mercure-client')]), 30000)

beforeEach(() => {
  vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: false, isClient: true })
  hub = installFakeEventSource()
  vi.clearAllMocks()
})

afterEach(async () => {
  wrapper?.unmount()
  wrapper = undefined
  canEdit.value = false
  await settle()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a component another writer adds to a page on screen', () => {
  test('shows for an editor', async () => {
    const { api, deliver, titles, store } = await open({ editor: true })
    const added = api.addComponent('One')

    deliver(added.component, added.position, added.group)

    await vi.waitFor(() => expect(titles()).toEqual(['One']))
    expect(store.hasNewResources).toBe(false)
  })

  test('shows for an editor when three are added at once, each group update arriving before the last was read', async () => {
    const { api, deliver, titles } = await open({ editor: true })

    for (const title of ['One', 'Two', 'Three']) {
      const added = api.addComponent(title)
      deliver(added.component, added.position, added.group)
      await new Promise(resolve => setTimeout(resolve, 4))
    }

    await vi.waitFor(() => expect(titles()).toEqual(['One', 'Two', 'Three']))
    await settle()
    expect(titles()).toEqual(['One', 'Two', 'Three'])
  })

  test('ends on the newest version of the group when an earlier update takes longer to read', async () => {
    const { api, deliver, titles } = await open({ editor: true })
    const removed = api.addComponent('Removed')
    api.slow.add(removed.component)
    deliver(removed.group)
    await new Promise(resolve => setTimeout(resolve, 10))

    api.save({ '@id': GROUP, 'componentPositions': [] })
    deliver(GROUP)
    await new Promise(resolve => setTimeout(resolve, 120))
    await settle()

    expect(titles()).toEqual([])
  })

  test('follows a later edit to the component it added', async () => {
    const { api, deliver, titles } = await open({ editor: true })
    const added = api.addComponent('One')
    deliver(added.component, added.position, added.group)
    await vi.waitFor(() => expect(titles()).toEqual(['One']))

    api.save({ '@id': added.component, 'title': 'One edited' })
    deliver(added.component)

    await vi.waitFor(() => expect(titles()).toEqual(['One edited']))
  })

  test('brings the groups nested inside it, with their own components', async () => {
    const { api, deliver, titles } = await open({ editor: true })
    const outer = api.addComponent('Outer')
    api.addGroup('/_/component_groups/nested', 'inside', outer.component)
    api.addComponent('Inner', '/_/component_groups/nested')

    deliver(GROUP)

    await vi.waitFor(() => expect(titles()).toEqual(['Outer', 'Inner']))
  })

  test('raises the notice for a visitor, whose Update shows it as last edited', async () => {
    const { api, deliver, titles, store, resourcesManager } = await open({ editor: false })
    const added = api.addComponent('One')
    deliver(added.component, added.position, added.group)
    await settle()
    expect(store.hasNewResources).toBe(true)
    expect(titles()).toEqual([])

    api.save({ '@id': added.component, 'title': 'One edited' })
    deliver(added.component)
    await settle()
    resourcesManager.mergeNewResources()

    await vi.waitFor(() => expect(titles()).toEqual(['One edited']))
    expect(store.hasNewResources).toBe(false)
  })

  test('shows for the editor whose own tab created the group', async () => {
    const { api, deliver, titles } = await open({ editor: true, group: false })
    await vi.waitFor(() => expect(() => api.update(GROUP)['@id']).not.toThrow())
    await settle()
    const added = api.addComponent('One')

    deliver(added.component, added.position, added.group)

    await vi.waitFor(() => expect(titles()).toEqual(['One']))
  })

  test('is dropped when the visitor has moved to another page before it was read, so that page has no false notice', async () => {
    const { api, deliver, store, fetcher } = await open({ editor: false, prepare: api => api.save({ '@id': '/_/pages/other', '@type': 'Page', 'componentGroups': [] }) })
    const added = api.addComponent('One')

    deliver(added.group)
    await new Promise(resolve => setTimeout(resolve, 7))
    await fetcher.fetchResource({ path: '/_/pages/other', isPrimary: true })
    await settle()

    expect(store.hasNewResources).toBe(false)
  })
})

describe('a draft added to a page a visitor has open', () => {
  test('raises no notice, and its publication then does, with Update showing it', async () => {
    const { api, deliver, titles, store, resourcesManager } = await open({ editor: false })
    const draft = api.addDraft('Draft')
    deliver(draft.position, draft.group)
    await settle()
    expect(store.hasNewResources).toBe(false)

    draft.publish()
    deliver(draft.component, draft.position)
    await settle()
    expect(store.hasNewResources).toBe(true)
    expect(titles()).toEqual([])

    resourcesManager.mergeNewResources()
    await vi.waitFor(() => expect(titles()).toEqual(['Draft']))
    expect(store.hasNewResources).toBe(false)
  })

  test('still raises the notice when a published component is added with it', async () => {
    const { api, deliver, titles, store, resourcesManager } = await open({ editor: false })
    const draft = api.addDraft('Draft')
    const live = api.addComponent('Live')
    deliver(draft.position, live.component, live.position, GROUP)
    await settle()
    expect(store.hasNewResources).toBe(true)

    resourcesManager.mergeNewResources()
    await vi.waitFor(() => expect(titles()).toEqual(['Live']))
  })

  test.each([
    ['together', false],
    ['one at a time, the first to arrive landing on its neighbour\'s number', true],
  ])('raises no notice when it goes in before others and renumbers them %s', async (_how, apart) => {
    const { api, deliver, titles, store } = await open({ editor: false, prepare: api => ['One', 'Two', 'Three'].forEach(title => api.addComponent(title)) })
    expect(titles()).toEqual(['One', 'Two', 'Three'])
    const draft = api.addDraft('Draft')
    api.save({ '@id': draft.position, 'sortValue': 1 })
    api.save({ '@id': '/_/component_positions/1', 'sortValue': 3 })
    api.save({ '@id': '/_/component_positions/2', 'sortValue': 4 })
    api.save({ '@id': '/_/component_positions/3', 'sortValue': 5 })
    for (const iri of [draft.position, draft.group, '/_/component_positions/1', '/_/component_positions/2', '/_/component_positions/3']) {
      deliver(iri)
      apart && await settle()
    }
    await settle()
    expect(store.hasNewResources).toBe(false)
    expect(titles()).toEqual(['One', 'Two', 'Three'])
    expect(store.current.byId['/_/component_positions/3']!.data!.sortValue).toBe(5)
  })

  test('still raises the notice when the components a visitor sees change places', async () => {
    const { api, deliver, titles, store, resourcesManager } = await open({ editor: false, prepare: api => ['One', 'Two'].forEach(title => api.addComponent(title)) })
    api.save({ '@id': '/_/component_positions/1', 'sortValue': 2 })
    api.save({ '@id': '/_/component_positions/2', 'sortValue': 1 })
    deliver('/_/component_positions/1', '/_/component_positions/2')
    await settle()
    expect(store.hasNewResources).toBe(true)
    expect(titles()).toEqual(['One', 'Two'])

    resourcesManager.mergeNewResources()
    await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  })

  test('raises the notice when a component is taken down, which stays on the page until Update', async () => {
    const { api, deliver, titles, store, resourcesManager } = await open({ editor: false, prepare: api => api.addComponent('Live') })
    expect(titles()).toEqual(['Live'])

    api.save({ '@id': '/_/component_positions/1', 'component': undefined })
    deliver('/_/component_positions/1')
    await settle()
    expect(store.hasNewResources).toBe(true)
    expect(titles()).toEqual(['Live'])

    resourcesManager.mergeNewResources()
    await vi.waitFor(() => expect(titles()).toEqual([]))
  })

  test('raises no notice when it is removed again, though removing the published one beside it does', async () => {
    const { api, deliver, store } = await open({ editor: false, prepare: api => api.addComponent('Live') })
    const draft = api.addDraft('Draft')
    deliver(draft.group)
    await settle()

    api.remove(draft)
    hub.deliver({ '@id': draft.position })
    deliver(draft.group)
    await settle()
    expect(store.hasNewResources).toBe(false)

    api.remove({ position: '/_/component_positions/1', group: GROUP })
    deliver(GROUP)
    await settle()
    expect(store.hasNewResources).toBe(true)
  })
})

describe('a page created at the address of the 404 on screen', () => {
  const shownError = () => expect(error.show).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404 }))

  test('appears by itself for an editor', async () => {
    const { api, deliver, store } = await open({ editor: true, path: PATH })
    shownError()

    api.addRoute()
    deliver(ROUTE)

    await vi.waitFor(() => expect(store.current.byId[PAGE]?.data).toBeDefined())
    expect(store.current.byId[ROUTE]?.data?.page).toBe(PAGE)
    expect(store.hasNewResources).toBe(false)
  })

  test('appears by itself for an editor who followed a link to it from a page with no live updates', async () => {
    const { api, deliver, store } = await open({ editor: true, path: PATH, navigated: true })

    api.addRoute()
    deliver(ROUTE)

    await vi.waitFor(() => expect(store.current.byId[PAGE]?.data).toBeDefined())
  })

  test('raises the notice for a visitor once it is live, and Update opens it', async () => {
    const { api, deliver, store, resourcesManager } = await open({ editor: false, path: PATH })
    shownError()
    expect(store.hasNewResources).toBe(false)

    api.addRoute()
    deliver(ROUTE)
    await settle()
    expect(store.hasNewResources).toBe(true)
    expect(store.current.byId[PAGE]?.data).toBeUndefined()

    resourcesManager.mergeNewResources()

    await vi.waitFor(() => expect(store.current.byId[PAGE]?.data).toBeDefined())
    expect(store.hasNewResources).toBe(false)
  })

  test('follows the redirect when the address becomes one', async () => {
    const { api, deliver, $router } = await open({ editor: true, path: PATH })

    api.addRoute({ redirectPath: '/elsewhere' })
    deliver(ROUTE)

    await vi.waitFor(() => expect($router.replace).toHaveBeenCalledWith('/elsewhere'))
  })

  test.each([true, false])('is not mistaken for a page created at another address (editor: %s)', async (editor) => {
    const { api, deliver, store } = await open({ editor, path: PATH })
    const asked = api.requests.length

    api.save({ '@id': '/_/routes//other', '@type': 'Route', 'path': '/other', 'page': PAGE })
    deliver('/_/routes//other')
    await settle()

    expect(store.hasNewResources).toBe(false)
    expect(api.requests).toHaveLength(asked)
  })
})

describe('a hidden page added elsewhere', () => {
  test('raises no notice on another page of its layout, though a real change to the layout does', async () => {
    const { api, deliver, store } = await open({ editor: false })

    api.save({ '@id': LAYOUT, 'pages': [PAGE, '/_/pages/hidden'] })
    deliver(LAYOUT)
    await settle()
    expect(store.hasNewResources).toBe(false)

    api.save({ '@id': LAYOUT, 'uiComponent': 'CwaLayoutOther' })
    deliver(LAYOUT)
    await settle()
    expect(store.hasNewResources).toBe(true)
  })
})
