// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { consola as logger } from 'consola'
import { computed, ref, shallowRef } from 'vue'
import type { Ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import type { NuxtApp } from 'nuxt/app'
import { MercureStore } from '#cwa/storage/stores/mercure/mercure-store'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import * as processComposables from '#cwa/utils/process'
import MercureClient from '#cwa/api/mercure/mercure-client'
import { watchRealtime } from '#cwa/admin/realtime/realtime-start'
import Mercure from '#cwa/api/mercure/mercure'
import ApiDocumentation from '#cwa/api/api-documentation'
import FetchStatusManager from '#cwa/api/fetcher/fetch-status-manager'
import Fetcher from '#cwa/api/fetcher/fetcher'
import { installFakeEventSource } from '../../../../test/utils/fake-event-source'
import { fakeWriteHeaders } from '../../../../test/utils/fake-write-headers'
import { CwaServices } from '#cwa/cwa-services'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'
import { mockedInstance } from '../../../../test/utils/mocked-instance'

vi.mock('#cwa/api/mercure/mercure')
vi.mock('#cwa/api/api-documentation')

const appCwa = vi.hoisted(() => ({ current: undefined as unknown }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => appCwa.current }))

const COLLECTION = '/component/titled_collections/1'
const TITLE = '/component/titles/1'
const LISTED = ['page', 'perPage', 'search']
const OTHER_TAB = { lastWrite: { clientId: 'other-tab', userId: '/_/users/2' } }

let hub: ReturnType<typeof installFakeEventSource>
let requested: string[]
let served: { title: string, queryParameters: string[], version?: number }
const admins: Ref<boolean>[] = []

function collection(url: string, title = served.title, queryParameters = served.queryParameters) {
  return {
    '@id': COLLECTION,
    '@type': 'TitledCollection',
    '_metadata': { persisted: true, version: served.version, collection: { queryParameters } },
    title,
    'resourceIri': '/_/routes',
    'collection': { member: [], view: { '@id': url } },
  }
}

function respond(url: string) {
  requested.push(url)
  const path = url.split('?')[0]
  const data = path === COLLECTION ? collection(url) : { '@id': path, '@type': 'Title', '_metadata': { persisted: true }, 'title': served.title }
  return Promise.resolve({ _data: data, headers: { get: () => null } })
}

async function connect({ isAdmin = false, query = { page: '2', utm_source: 'mail' } }: { isAdmin?: boolean, query?: Record<string, string> } = {}) {
  setActivePinia(createPinia())
  const mercureStoreDef = new MercureStore('cwa')
  mercureStoreDef.useStore().hub = 'https://api.test/.well-known/mercure'
  const resourcesStoreDef = new ResourcesStore('cwa')
  const resourcesStore = resourcesStoreDef.useStore()
  const fetcherStoreDef = new FetcherStore('cwa')
  const fetcherStore = fetcherStoreDef.useStore()
  const manager = new FetchStatusManager(fetcherStoreDef, mockedInstance(Mercure), mockedInstance(ApiDocumentation), resourcesStoreDef, undefined, { runWithContext: () => undefined } as never)
  const $router = { currentRoute: shallowRef({ path: '/blog', query, meta: {} }) }
  const fetcher = new Fetcher({ fetch: { raw: vi.fn(respond) } } as never, manager, $router as never, resourcesStoreDef, false)

  await fetcher.fetchResource({ path: COLLECTION })
  await fetcher.fetchResource({ path: TITLE })
  resourcesStore.resetCurrentResources([COLLECTION, TITLE])
  requested = []

  const admin = ref(isAdmin)
  admins.push(admin)
  const { writeHeaders, setWriteHeader } = fakeWriteHeaders()
  const $cwa = {
    services: new CwaServices(),
    events: new CwaEvents(CWA_EVENTS),
    apiUrlBase: 'https://api.test',
    cwaFetch: { setWriteHeader, fetch: vi.fn().mockResolvedValue(undefined) },
    resourcesManager: { onPreconditionFailed: () => () => undefined },
    resources: { displayPageIri: computed(() => '/_/pages/blog'), pageDataIriOf: () => computed(() => undefined), findAllPublishableIris: (iri: string) => resourcesStore.findAllPublishableIris(iri) },
    admin: { resourceStackManager: { currentIri: computed(() => undefined), getClosestStackItemByType: () => undefined } },
    auth: { user: { '@id': '/users/me' }, get canEdit() {
      return computed(() => admin.value)
    } },
  }
  appCwa.current = $cwa
  const client = new MercureClient(mercureStoreDef, resourcesStoreDef, fetcherStoreDef)
  client.setFetcher(fetcher)
  client.setRequestCount(computed(() => 0))
  client.init()
  watchRealtime({ $cwa: $cwa as never, nuxtApp: { $cwa, $router } as unknown as NuxtApp, resourcesStore: resourcesStoreDef.useStore(), mercureStore: mercureStoreDef.useStore(), setSink: sink => client.setSink(sink) })
  if (isAdmin) {
    await vi.waitFor(() => expect(writeHeaders['X-CWA-Client-Id']).toBeDefined())
  }
  return { resourcesStore, fetcherStore, writeHeaders }
}

async function deliver(data: unknown) {
  hub.deliver(data)
  await flushPromises()
}

beforeAll(() => {
  logger.wrapAll()
  logger.mockTypes(() => vi.fn())
})

beforeEach(() => {
  vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: false, isClient: true })
  hub = installFakeEventSource()
  requested = []
  served = { title: 'before', queryParameters: LISTED }
})

afterEach(async () => {
  admins.splice(0).forEach((admin) => {
    admin.value = false
  })
  await flushPromises()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('MercureClient: a collection\'s message is re-fetched with the page query (#596)', () => {
  test('a visitor on ?page=2 gets page 2 behind the outdated notice, never the writer\'s page sent in the message', async () => {
    const { resourcesStore } = await connect()
    served.title = 'after'

    await deliver({ ...collection(COLLECTION), title: 'after' })

    expect(requested).toStrictEqual([`${COLLECTION}?page=2`])
    expect(resourcesStore.current.byId[COLLECTION]?.data?.title).toBe('before')
    expect(resourcesStore.new.byId[COLLECTION]?.resource.collection.view['@id']).toBe(`${COLLECTION}?page=2`)
    expect(resourcesStore.new.byId[COLLECTION]?.resource.title).toBe('after')
  })

  test('a collection is re-fetched by the parameters it was fetched with, whatever its message carries', async () => {
    await connect()

    await deliver({ '@id': COLLECTION, '@type': 'TitledCollection', 'title': 'after' })

    expect(requested).toStrictEqual([`${COLLECTION}?page=2`])
  })

  test('a page query key the collection does not list is never forwarded', async () => {
    await connect({ query: { utm_source: 'mail', search: 'cats' } })
    served.title = 'after'

    await deliver({ ...collection(COLLECTION), title: 'after' })

    expect(requested).toStrictEqual([`${COLLECTION}?search=cats`])
  })

  test('the re-fetch picks up a changed list of query parameters', async () => {
    const { fetcherStore } = await connect()
    served = { title: 'after', queryParameters: ['page', 'utm_source'] }

    await deliver({ ...collection(COLLECTION), title: 'after' })

    expect(fetcherStore.collectionQueryParameters[COLLECTION]).toStrictEqual(['page', 'utm_source'])
  })

  test('a collection that lists no query parameters is saved as sent', async () => {
    served.queryParameters = []
    const { resourcesStore } = await connect()

    await deliver(collection(`${COLLECTION}?sent`, 'sent', []))

    expect(requested).toStrictEqual([])
    expect(resourcesStore.new.byId[COLLECTION]?.resource.collection.view['@id']).toBe(`${COLLECTION}?sent`)
  })

  test('a message that is not a collection is saved as sent', async () => {
    const { resourcesStore } = await connect()

    await deliver({ '@id': TITLE, '@type': 'Title', '_metadata': { persisted: true }, 'title': 'sent' })

    expect(requested).toStrictEqual([])
    expect(resourcesStore.new.byId[TITLE]?.resource.title).toBe('sent')
  })

  test('a collection\'s delete is not re-fetched', async () => {
    const { resourcesStore } = await connect()

    await deliver({ '@id': COLLECTION })

    expect(requested).toStrictEqual([])
    expect(resourcesStore.new.byId[COLLECTION]?.resource).toStrictEqual({ '@id': COLLECTION })
  })

  test('an admin with real-time on gets another tab\'s change to page 2 in place', async () => {
    const { resourcesStore } = await connect({ isAdmin: true })
    served.title = 'after'

    await deliver({ ...collection(COLLECTION), title: 'after', _metadata: { persisted: true, collection: { queryParameters: LISTED }, ...OTHER_TAB } })

    expect(requested).toStrictEqual([`${COLLECTION}?page=2`])
    expect(resourcesStore.current.byId[COLLECTION]?.data?.collection.view['@id']).toBe(`${COLLECTION}?page=2`)
    expect(resourcesStore.current.byId[COLLECTION]?.data?.title).toBe('after')
    expect(resourcesStore.hasNewResources).toBe(false)
  })

  test('an admin is not sent an older version of a collection, with no re-fetch', async () => {
    served.version = 5
    const { resourcesStore } = await connect({ isAdmin: true })

    await deliver({ ...collection(COLLECTION), title: 'older', _metadata: { persisted: true, version: 4, collection: { queryParameters: LISTED }, ...OTHER_TAB } })

    expect(requested).toStrictEqual([])
    expect(resourcesStore.current.byId[COLLECTION]?.data?.title).toBe('before')
  })

  test('an admin\'s own save of a collection coming back is still ignored, with no re-fetch', async () => {
    const { resourcesStore, writeHeaders } = await connect({ isAdmin: true })

    await deliver({ ...collection(COLLECTION), title: 'echo', _metadata: { persisted: true, collection: { queryParameters: LISTED }, lastWrite: { clientId: writeHeaders['X-CWA-Client-Id'], userId: '/_/users/1' } } })

    expect(requested).toStrictEqual([])
    expect(resourcesStore.current.byId[COLLECTION]?.data?.title).toBe('before')
    expect(resourcesStore.hasNewResources).toBe(false)
  })
})
