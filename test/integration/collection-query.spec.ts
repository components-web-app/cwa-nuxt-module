// @vitest-environment happy-dom

import { mockedInstance } from '../utils/mocked-instance'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { Pinia } from 'pinia'
import Mercure from '#cwa/api/mercure/mercure'
import ApiDocumentation from '#cwa/api/api-documentation'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import { CwaResourceApiStatuses } from '#cwa/storage/stores/resources/state'
import FetchStatusManager from '#cwa/api/fetcher/fetch-status-manager'
import Fetcher from '#cwa/api/fetcher/fetcher'

vi.mock('#cwa/api/mercure/mercure')
vi.mock('#cwa/api/api-documentation')

const collectionIri = '/component/titled_collections/1'
const routeIri = '/_/routes//blog'
const manifestPath = '/_/resource_manifest//blog'
const listed = ['order[path]', 'page', 'perPage', 'search', 'tags[]']

type Query = Record<string, string | string[]>

let pinia: Pinia
let resourcesStoreDef: ResourcesStore
let fetcherStoreDef: FetcherStore
let resourcesStore: ReturnType<ResourcesStore['useStore']>
let requested: string[]
let deferred: Record<string, { resolve: () => void }>
let queryParameters: string[] | undefined

function collection(url: string) {
  return {
    '@id': collectionIri,
    '@type': 'TitledCollection',
    '_metadata': { persisted: true, ...(queryParameters ? { collection: { queryParameters } } : {}) },
    'resourceIri': '/_/routes',
    'collection': { member: [], view: { '@id': url } },
  }
}

function respond(url: string) {
  requested.push(url)
  const path = url.split('?')[0]
  const data = path === collectionIri
    ? collection(url)
    : path === manifestPath
      ? { resource_iris: [{ iri: routeIri, children: [{ iri: collectionIri, children: [] }] }] }
      : { '@id': path, '@type': 'Route', '_metadata': { persisted: true }, 'path': '/blog' }
  const response = { _data: data, headers: { get: () => null } }
  if (deferred[url]) {
    return new Promise((resolve) => {
      deferred[url]!.resolve = () => resolve(response)
    })
  }
  return Promise.resolve(response)
}

function useStores() {
  resourcesStoreDef = new ResourcesStore('cwa')
  fetcherStoreDef = new FetcherStore('cwa')
  resourcesStore = resourcesStoreDef.useStore()
  fetcherStoreDef.useStore()
}

function createFetcher(query: Query = {}, isServer = false) {
  const manager = new FetchStatusManager(fetcherStoreDef, mockedInstance(Mercure), mockedInstance(ApiDocumentation), resourcesStoreDef, undefined, { runWithContext: () => undefined } as never)
  const router = { currentRoute: { value: { path: '/blog', query } } }
  return new Fetcher({ fetch: { raw: vi.fn(respond) } } as never, manager, router as never, resourcesStoreDef, isServer)
}

function storedView() {
  return resourcesStore.current.byId[collectionIri]?.data?.collection.view['@id']
}

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  useStores()
  requested = []
  deferred = {}
  queryParameters = listed
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('a collection receives only the page query parameters it lists', () => {
  test('a site\'s own Collection subclass paginates: the first fetch learns its parameters and asks again for page 2', async () => {
    const resource = await createFetcher({ page: '2' }).fetchResource({ path: collectionIri })

    expect(requested).toEqual([collectionIri, `${collectionIri}?page=2`])
    expect(resource?.collection.view['@id']).toBe(`${collectionIri}?page=2`)
    expect(storedView()).toBe(`${collectionIri}?page=2`)
  })

  test('only the keys it lists are sent, each matched exactly', async () => {
    const fetcher = createFetcher({ 'page': '2', 'order[path]': 'asc', 'order[title]': 'desc', 'tags[]': ['a', 'b'], 'tags': 'c', 'utm_source': 'news' })
    await fetcher.fetchResource({ path: collectionIri })

    const sent = new URLSearchParams(requested[1]!.split('?')[1])
    expect([...new Set(sent.keys())]).toEqual(['page', 'order[path]', 'tags[]'])
    expect(sent.getAll('tags[]')).toEqual(['a', 'b'])
  })

  test('an empty list sends nothing from the page and asks only once', async () => {
    queryParameters = []
    await createFetcher({ page: '2', search: 'cats' }).fetchResource({ path: collectionIri })

    expect(requested).toEqual([collectionIri])
  })

  test('a resource with no collection metadata never receives the page query', async () => {
    queryParameters = undefined
    await createFetcher({ page: '2' }).fetchResource({ path: collectionIri })
    expect(requested).toEqual([collectionIri])
  })

  test('a collection that lists none of the page\'s keys is asked only once', async () => {
    await createFetcher({ utm_source: 'news' }).fetchResource({ path: collectionIri })
    expect(requested).toEqual([collectionIri])
  })

  test('a collection already known is asked with its parameters on its first request', async () => {
    await createFetcher({}).fetchResource({ path: collectionIri })
    requested = []

    await createFetcher({ page: '3' }).fetchResource({ path: collectionIri })

    expect(requested).toEqual([`${collectionIri}?page=3`])
  })

  test('a collection learnt through its published version is known by its IRI', async () => {
    await createFetcher({}).fetchResource({ path: `${collectionIri}?published=true` })
    requested = []

    await createFetcher({ page: '3' }).fetchResource({ path: collectionIri })

    expect(requested).toEqual([`${collectionIri}?page=3`])
  })

  test('a direct fetch of a known collection, as the collection plugin makes, sends the listed query', async () => {
    await createFetcher({}).fetchResource({ path: collectionIri })
    requested = []

    const fetcher = createFetcher({ page: '2', utm_source: 'news' })
    await fetcher.fetch({ path: collectionIri }).response

    expect(requested).toEqual([`${collectionIri}?page=2`])
  })

  test('noQuery still sends nothing from the page for a known collection', async () => {
    await createFetcher({}).fetchResource({ path: collectionIri })
    requested = []

    await createFetcher({ page: '2' }).fetch({ path: collectionIri, noQuery: true }).response

    expect(requested).toEqual([collectionIri])
  })

  test('the first answer is never stored, and the resource stays loading until the second arrives', async () => {
    deferred[`${collectionIri}?page=2`] = { resolve: () => {} }
    const fetching = createFetcher({ page: '2' }).fetchResource({ path: collectionIri })
    await vi.waitFor(() => expect(requested).toHaveLength(2))

    expect(resourcesStore.current.byId[collectionIri]?.data).toBeUndefined()
    expect(resourcesStore.current.byId[collectionIri]?.apiState.status).toBe(CwaResourceApiStatuses.IN_PROGRESS)

    deferred[`${collectionIri}?page=2`]!.resolve()
    await fetching

    expect(storedView()).toBe(`${collectionIri}?page=2`)
    expect(resourcesStore.current.byId[collectionIri]?.apiState.status).toBe(CwaResourceApiStatuses.SUCCESS)
  })

  test('a server render of a paged URL renders that page, although the router has not reached it yet', async () => {
    const fetcher = createFetcher({}, true)
    await fetcher.fetchRoute({ path: '/blog', params: { cwaPage0: '/blog' }, matched: [{}], meta: { cwa: { fetch: true } }, query: { page: '2' }, fullPath: '/blog?page=2', hash: '', name: '' } as never)

    expect(requested.filter(url => url.startsWith(collectionIri))).toEqual([collectionIri, `${collectionIri}?page=2`])
    expect(storedView()).toBe(`${collectionIri}?page=2`)
  })

  test('the list survives hydration, so the browser\'s first fetch is already filtered', async () => {
    await createFetcher({}, true).fetchResource({ path: collectionIri })
    const payload = JSON.parse(JSON.stringify(pinia.state.value))

    pinia = createPinia()
    pinia.state.value = payload
    setActivePinia(pinia)
    useStores()
    requested = []

    await createFetcher({ page: '2' }).fetchResource({ path: collectionIri })

    expect(requested).toEqual([`${collectionIri}?page=2`])
  })

  test('a background re-fetch, as Mercure makes, learns the list and keeps the page query', async () => {
    const resource = await createFetcher({ page: '2' }).fetchResource({ path: collectionIri, noSave: true, shallowFetch: true, background: true })

    expect(requested).toEqual([collectionIri, `${collectionIri}?page=2`])
    expect(resource?.collection.view['@id']).toBe(`${collectionIri}?page=2`)

    requested = []
    await createFetcher({ page: '2' }).fetchResource({ path: collectionIri, noSave: true, shallowFetch: true, background: true })
    expect(requested).toEqual([`${collectionIri}?page=2`])
  })
})
