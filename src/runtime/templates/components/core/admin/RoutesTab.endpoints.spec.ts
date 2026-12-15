// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import RoutesTab from './RoutesTab.vue'
import RoutesTabView from './RoutesTabView.vue'
import RoutesTabManage from './RoutesTabManage.vue'
import * as cwaComposable from '#cwa/composables/public/cwa'
import Mercure from '#cwa/api/mercure/mercure'
import ApiDocumentation from '#cwa/api/api-documentation'
import Fetcher from '#cwa/api/fetcher/fetcher'
import FetchStatusManager from '#cwa/api/fetcher/fetch-status-manager'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import { CwaResourceApiStatuses } from '#cwa/storage/stores/resources/state'
import { ResourceTypeFromIri } from '#cwa/resources/resource-utils'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { mockedInstance } from '../../../../../../test/utils/mocked-instance'

vi.mock('#cwa/api/mercure/mercure')
vi.mock('#cwa/api/api-documentation')

enableAutoUnmount(afterEach)

const oldAddress = { '@id': '/_api/_/routes//old', '@type': 'Route', 'path': '/old', '_metadata': { persisted: true } }

describe.each([
  { path: '/contact', inIri: '/contact' },
  { path: '/help/redirects', inIri: '/help/redirects' },
  { path: '/_/routes/nested', inIri: '/_/routes/nested' },
  { path: '/café', inIri: '/café' },
  { path: '/a%20b', inIri: '/a%2520b' },
  { path: '/50%-off', inIri: '/50%-off' },
])('the Routes tab of the route $path, with the API under /_api', ({ path, inIri }) => {
  const routeIri = `/_api/_/routes/${inIri}`
  const redirectsPath = `/_api/_/route_redirects/${inIri}`
  const childrenPath = `/_api/_/route_children/${inIri}`
  const plainRoute = { '@id': routeIri, '@type': 'Route', path, 'liveAt': null, '_metadata': { persisted: true } }

  let store: ReturnType<ResourcesStore['useStore']>
  let fetcher: Fetcher
  let send: ReturnType<typeof vi.fn>
  let updateResource: ReturnType<typeof vi.fn>

  const asked = (url: string) => send.mock.calls.filter(([sent]) => sent === url).length
  const stored = () => store.current.byId[routeIri]!

  beforeEach(() => {
    ResourceTypeFromIri.setPathPrefix('/_api')
    setActivePinia(createPinia())
    const resourcesStore = new ResourcesStore('cwa')
    const fetcherStore = new FetcherStore('cwa')
    store = resourcesStore.useStore()
    const answers: Record<string, () => unknown> = {
      [routeIri]: () => ({ ...plainRoute }),
      [redirectsPath]: () => ({ ...plainRoute, redirectedFrom: [oldAddress] }),
      [childrenPath]: () => ({ children: [{ route: `${routeIri}/child`, path: `${path}/child`, children: [] }] }),
    }
    send = vi.fn(async (url: string) => {
      if (!answers[url]) {
        throw Object.assign(new Error('Not found'), { statusCode: 404 })
      }
      return { _data: answers[url](), headers: new Headers() }
    })
    const manager = new FetchStatusManager(fetcherStore, mockedInstance(Mercure), mockedInstance(ApiDocumentation), resourcesStore, undefined, { runWithContext: (fn: () => unknown) => fn() } as never)
    fetcher = new Fetcher({ fetch: { raw: send } } as never, manager, { currentRoute: { value: { path: '/', query: {} } } } as never, resourcesStore)
    updateResource = vi.fn(async ({ data }: { data: object }) => {
      const resource = { ...plainRoute, ...data } as CwaResource
      store.saveResource({ resource })
      return resource
    })
    vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
      resources: { getResource: (iri: string) => computed(() => store.current.byId[iri]) },
      resourcesManager: { updateResource, errors: [] },
      fetchResource: fetcher.fetchResource.bind(fetcher),
      fetch: fetcher.fetch.bind(fetcher),
      getApiDocumentation: async () => undefined,
    }) as never)
  })

  afterEach(() => {
    ResourceTypeFromIri.setPathPrefix(undefined)
    vi.restoreAllMocks()
  })

  async function mountTab() {
    const wrapper = mount(RoutesTab, {
      props: { pageResource: { '@id': '/_api/_/pages/contact', '@type': 'Page', 'title': 'Contact', 'route': routeIri, '_metadata': { persisted: true } } },
      shallow: true,
      global: { stubs: { CwaUiSubView: { template: '<div><slot name="main" /><slot /></div>' } } },
    })
    await flushPromises()
    return wrapper
  }

  test('loads the redirects and children from their own endpoints and stores the redirects on the route', async () => {
    const wrapper = await mountTab()

    expect(asked(redirectsPath)).toBe(1)
    expect(asked(childrenPath)).toBeGreaterThan(0)
    expect(stored().data?.redirectedFrom).toEqual([oldAddress])
    expect(stored().apiState).toMatchObject({ status: CwaResourceApiStatuses.SUCCESS, path: redirectsPath, responseIri: routeIri })
    expect(Object.keys(store.current.byId)).toEqual([routeIri])
    expect(wrapper.findComponent(RoutesTabView).props()).toMatchObject({ redirectCount: 1, childCount: 1, isLoading: false })
  })

  test('keeps the redirects when the page on screen already loaded the route', async () => {
    await fetcher.fetchResource({ path: routeIri, shallowFetch: true })
    await mountTab()

    expect(asked(redirectsPath)).toBe(1)
    expect(stored().data?.redirectedFrom).toEqual([oldAddress])
  })

  test('loads the redirects again, once, when the route alone is fetched while the tab is open', async () => {
    const wrapper = await mountTab()

    await fetcher.fetchResource({ path: routeIri, shallowFetch: true })
    await flushPromises()

    expect(asked(redirectsPath)).toBe(2)
    expect(stored().data?.redirectedFrom).toEqual([oldAddress])
    expect(wrapper.findComponent(RoutesTabView).props('isLoading')).toBe(false)
  })

  test('loads the redirects again, once, after the background re-fetch a Mercure reconnect makes', async () => {
    await mountTab()

    await fetcher.fetchResource({ path: routeIri, shallowFetch: true, noSave: true })
    await flushPromises()

    expect(asked(redirectsPath)).toBe(2)
    expect(stored().data?.redirectedFrom).toEqual([oldAddress])
  })

  test('saves to the route itself, then loads its redirects again', async () => {
    const wrapper = await mountTab()
    await wrapper.findComponent(RoutesTabView).vm.$emit('open', 'route')
    await wrapper.findComponent(RoutesTabManage).vm.$emit('update:liveAt', '2030-01-01T00:00:00Z')
    await wrapper.findAllComponents({ name: 'CwaUiButton' }).find(button => button.props('label') === 'Save route')!.vm.$emit('click')
    await flushPromises()

    expect(updateResource).toHaveBeenCalledOnce()
    expect(updateResource.mock.calls[0]![0]).toMatchObject({ endpoint: routeIri, data: { liveAt: '2030-01-01T00:00:00Z' } })
    expect(asked(redirectsPath)).toBe(2)
    expect(stored().data?.redirectedFrom).toEqual([oldAddress])
  })

  test('still stores the redirects when the route alone finishes loading first', async () => {
    const answer = send.getMockImplementation()!
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    send.mockImplementation(async (url: string) => {
      if (url === redirectsPath) {
        await held
      }
      return answer(url)
    })
    const loading = fetcher.fetchResource({ path: redirectsPath, iri: routeIri, shallowFetch: true })
    await fetcher.fetchResource({ path: routeIri, shallowFetch: true })
    expect(stored().data?.redirectedFrom).toBeUndefined()
    release()
    await loading

    expect(stored().data?.redirectedFrom).toEqual([oldAddress])
  })

  test('still stores the redirects when a navigation resets the resources on screen while they load', async () => {
    await fetcher.fetchResource({ path: routeIri, shallowFetch: true })
    const loading = fetcher.fetchResource({ path: redirectsPath, iri: routeIri, shallowFetch: true })
    store.resetCurrentResources([routeIri])
    await loading

    expect(stored().data?.redirectedFrom).toEqual([oldAddress])
  })
})
