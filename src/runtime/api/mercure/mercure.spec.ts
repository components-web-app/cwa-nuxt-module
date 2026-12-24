import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { createTestingPinia } from '@pinia/testing'
import { createPinia, setActivePinia } from 'pinia'
import { consola as logger } from 'consola'
import { computed } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { MercureStore } from '../../storage/stores/mercure/mercure-store'
import { ResourcesStore } from '../../storage/stores/resources/resources-store'
import { FetcherStore } from '../../storage/stores/fetcher/fetcher-store'
import * as processComposables from '../../utils/process'
import Mercure from './mercure'
import MercureClient from './mercure-client'
import { GoLive } from './go-live'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

vi.mock('./mercure-client', () => ({
  default: vi.fn(function () {
    return {
      init: vi.fn(),
      findHub: vi.fn(),
      setFetcher: vi.fn(),
      setRequestCount: vi.fn(),
      setSink: vi.fn(),
      revalidate: vi.fn().mockResolvedValue(undefined),
      wentLive: new Map<string, string>(),
    }
  }),
}))

vi.mock('./go-live', () => ({
  GoLive: vi.fn(function () {
    return {
      observe: vi.fn(),
      hydrate: vi.fn(),
      pushed: vi.fn(),
      hasGoneLive: vi.fn(() => false),
    }
  }),
}))

const validLinkHeader = '<https://some-domain/docs.jsonld>; rel="http://www.w3.org/ns/hydra/core#apiDocumentation",<https://localhost:8443/.well-known/mercure>; rel="mercure"'
const invalidLinkHeader = '<https://some-domain/docs.jsonld>; rel="http://INVALID", (INVALID); rel="mercure"'

let mercureStoreDef: MercureStore
let resourcesStoreDef: ResourcesStore
let fetcherStoreDef: FetcherStore

function createNuxtApp(isHydrating = false) {
  const hooks: Record<string, () => void> = {}
  return {
    isHydrating,
    hooks: {
      hookOnce: vi.fn((name: string, fn: () => void) => {
        hooks[name] = fn
      }),
    },
    callHook: (name: string) => hooks[name]?.(),
  }
}

let events: CwaEvents

function createMercure(nuxtApp = createNuxtApp()) {
  mercureStoreDef = new MercureStore('storeName')
  resourcesStoreDef = new ResourcesStore('storeName')
  fetcherStoreDef = new FetcherStore('storeName')
  events = new CwaEvents(CWA_EVENTS)
  return new Mercure(mercureStoreDef, resourcesStoreDef, fetcherStoreDef, nuxtApp as never, events)
}

function client(index = 0) {
  return vi.mocked(MercureClient).mock.results[index]!.value
}

beforeAll(() => {
  logger.wrapAll()
})

beforeEach(() => {
  setActivePinia(createTestingPinia({ createSpy: vi.fn }))
  logger.mockTypes(() => vi.fn())
  vi.spyOn(processComposables, 'useProcess').mockImplementation(() => ({ isClient: true, isServer: false }))
})

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('Mercure -> setMercureHubFromLinkHeader', () => {
  test('the link header is parsed and set, without loading the Mercure client', () => {
    const mercure = createMercure()
    mercure.setMercureHubFromLinkHeader(validLinkHeader)
    expect(mercureStoreDef.useStore().hub).toBe('https://localhost:8443/.well-known/mercure')
    expect(MercureClient).not.toHaveBeenCalled()
  })

  test.each([
    ['an invalid link header', invalidLinkHeader],
    ['a resource manifest\'s link header, which never carries a Mercure rel', '<https://some-domain/docs.jsonld>; rel="http://www.w3.org/ns/hydra/core#apiDocumentation"'],
  ])('%s sets no hub and logs no error, as the hub comes from another response', (_label, linkHeader) => {
    const mercure = createMercure()
    mercure.setMercureHubFromLinkHeader(linkHeader)
    expect(logger.error).not.toHaveBeenCalled()
    expect(logger.debug).toHaveBeenCalledWith('No Mercure rel in link header.')
    expect(mercureStoreDef.useStore().hub).toBeNull()
  })

  test('the hub is not replaced once set', () => {
    setActivePinia(createTestingPinia({
      createSpy: vi.fn,
      initialState: { 'storeName.mercure': { hub: 'https://someurl' } },
    }))
    const mercure = createMercure()
    mercure.setMercureHubFromLinkHeader(validLinkHeader)
    expect(mercureStoreDef.useStore().hub).toBe('https://someurl')
  })
})

describe('Mercure -> init loads the client lazily (#382)', () => {
  test('nothing is loaded until init is called', async () => {
    createMercure()
    await flushPromises()
    expect(MercureClient).not.toHaveBeenCalled()
  })

  test('on the server the client is never loaded', async () => {
    vi.spyOn(processComposables, 'useProcess').mockImplementation(() => ({ isClient: false, isServer: true }))
    const mercure = createMercure()
    mercure.init()
    await flushPromises()
    expect(MercureClient).not.toHaveBeenCalled()
  })

  test('after hydration the client is loaded, given the stores, and initialised', async () => {
    const nuxtApp = createNuxtApp()
    const mercure = createMercure(nuxtApp)
    mercure.init(true)
    await flushPromises()
    expect(MercureClient).toHaveBeenCalledOnce()
    expect(MercureClient).toHaveBeenCalledWith(mercureStoreDef, resourcesStoreDef, fetcherStoreDef, events, expect.any(Function))
    expect(client().init).toHaveBeenCalledWith(true)
  })

  test('while hydrating, the client is not loaded until the app has resolved', async () => {
    const nuxtApp = createNuxtApp(true)
    const mercure = createMercure(nuxtApp)
    mercure.init()
    await flushPromises()
    expect(nuxtApp.hooks.hookOnce).toHaveBeenCalledWith('app:suspense:resolve', expect.any(Function))
    expect(MercureClient).not.toHaveBeenCalled()

    nuxtApp.callHook('app:suspense:resolve')
    await flushPromises()
    expect(MercureClient).toHaveBeenCalledOnce()
    expect(client().init).toHaveBeenCalledOnce()
  })

  test('repeated inits load one client and initialise it in the order they were asked', async () => {
    const mercure = createMercure()
    mercure.init()
    mercure.init(true)
    await flushPromises()
    mercure.init(false)
    await flushPromises()
    expect(MercureClient).toHaveBeenCalledOnce()
    expect(client().init.mock.calls).toEqual([[undefined], [true], [false]])
  })

  test('the client gets the fetcher and request count whether they are set before or after it loads', async () => {
    const mercure = createMercure()
    const fetcher = { fetcher: true }
    const requestCount = computed(() => 0)
    mercure.setFetcher(fetcher as never)
    mercure.init()
    await flushPromises()
    expect(client().setFetcher).toHaveBeenCalledWith(fetcher)

    mercure.setRequestCount(requestCount)
    expect(client().setRequestCount).toHaveBeenCalledWith(requestCount)
  })

  test('the client gets the message sink set before it loads, and any change after', async () => {
    const mercure = createMercure()
    const sink = { sink: true }
    mercure.setSink(sink as never)
    mercure.init()
    await flushPromises()
    expect(client().setSink).toHaveBeenCalledWith(sink)

    mercure.setSink(undefined)
    expect(client().setSink).toHaveBeenLastCalledWith(undefined)
  })

  test('a client that fails to load is logged', async () => {
    vi.mocked(MercureClient).mockImplementationOnce(function () {
      throw new Error('chunk failed')
    })
    const mercure = createMercure()
    mercure.init()
    await flushPromises()
    expect(logger.error).toHaveBeenCalledWith('Could not load the Mercure client', expect.any(Error))
  })
})

describe('Mercure -> go-live of scheduled drafts', () => {
  const EXPIRES = 'Wed, 16 Dec 2026 12:01:00 GMT'
  const DATE = 'Wed, 16 Dec 2026 12:00:00 GMT'
  function headers(values: Record<string, string>) {
    return { get: (name: string) => values[name] ?? null }
  }
  function goLive() {
    return vi.mocked(GoLive).mock.results[0]!.value
  }

  test('on the server, a response whose Expires is after its own Date is listed for the page, and any other is not', () => {
    vi.spyOn(processComposables, 'useProcess').mockImplementation(() => ({ isClient: false, isServer: true }))
    const mercure = createMercure()
    mercure.observeExpiry('/a', headers({ expires: EXPIRES, date: DATE }))
    mercure.observeExpiry('/b', headers({ expires: DATE, date: DATE }))
    mercure.observeExpiry('/c', headers({ expires: EXPIRES }))

    expect(fetcherStoreDef.useStore().goLive).toEqual({ '/a': EXPIRES })
    expect(GoLive).not.toHaveBeenCalled()
  })

  describe('while the server renders two pages at once', () => {
    function startRequest() {
      setActivePinia(createPinia())
      const mercure = createMercure()
      return { mercure, goLive: fetcherStoreDef.useStore().goLive }
    }

    beforeEach(() => {
      vi.spyOn(processComposables, 'useProcess').mockImplementation(() => ({ isClient: false, isServer: true }))
    })

    test('each page lists only the go-lives of its own responses', () => {
      const first = startRequest()
      const second = startRequest()
      first.mercure.observeExpiry('/a', headers({ expires: EXPIRES, date: DATE }))
      second.mercure.observeExpiry('/b', headers({ expires: EXPIRES, date: DATE }))

      expect(first.goLive).toEqual({ '/a': EXPIRES })
      expect(second.goLive).toEqual({ '/b': EXPIRES })
    })

    test('a page still being rendered lists its go-lives after the other has finished', () => {
      const first = startRequest()
      startRequest()
      setActivePinia(undefined)
      first.mercure.observeExpiry('/a', headers({ expires: EXPIRES, date: DATE }))

      expect(first.goLive).toEqual({ '/a': EXPIRES })
    })
  })

  test('in the browser, nothing is loaded for a response with no Expires, and one with it is handed to the scheduler with when it arrived', async () => {
    vi.useFakeTimers({ now: 1000 })
    const mercure = createMercure()
    mercure.observeExpiry('/a', headers({ date: DATE }))
    await flushPromises()
    expect(GoLive).not.toHaveBeenCalled()

    const response = headers({ expires: EXPIRES, date: DATE })
    mercure.observeExpiry('/b', response)
    await flushPromises()
    expect(goLive().observe).toHaveBeenCalledExactlyOnceWith('/b', response, 1000)

    mercure.observeExpiry('/a', response)
    await flushPromises()
    expect(goLive().observe).toHaveBeenCalledTimes(2)
    expect(fetcherStoreDef.useStore().goLive).toEqual({})
    vi.useRealTimers()
  })

  test('in the browser, init hands the list the server render carried to the scheduler once, re-reads through the client, and a push reaches the scheduler', async () => {
    const mercure = createMercure()
    fetcherStoreDef.useStore().goLive['/a'] = EXPIRES
    mercure.init()
    mercure.init(true)
    await flushPromises()

    expect(GoLive).toHaveBeenCalledOnce()
    expect(goLive().hydrate).toHaveBeenCalledExactlyOnceWith({ '/a': EXPIRES })
    expect(fetcherStoreDef.useStore().goLive).toEqual({})

    const { revalidate, onScreen } = vi.mocked(GoLive).mock.calls[0]![0]
    await revalidate(['/a'])
    expect(client().revalidate).toHaveBeenCalledWith(['/a'])
    resourcesStoreDef.useStore().current.currentIds.push('/a')
    expect(onScreen('/a')).toBe(true)
    expect(onScreen('/b')).toBe(false)

    vi.mocked(MercureClient).mock.calls[0]![4]!('/a')
    expect(goLive().pushed).toHaveBeenCalledWith('/a')
  })

  describe('liveFor', () => {
    async function withDraft() {
      const mercure = createMercure()
      fetcherStoreDef.useStore().goLive['/draft'] = EXPIRES
      mercure.init()
      await flushPromises()
      resourcesStoreDef.useStore().current.byId['/draft'] = { data: { '@id': '/draft', 'publishedResource': '/live' } } as never
      resourcesStoreDef.useStore().current.byId['/live'] = { data: { '@id': '/live', 'draftResource': '/draft' } } as never
      return mercure
    }

    test('is nothing for a draft still to go live, or for a live component, so their saves are never held', async () => {
      const mercure = await withDraft()
      vi.mocked(goLive().hasGoneLive).mockReturnValue(true)

      expect(mercure.liveFor('/live')).toBeUndefined()
      vi.mocked(goLive().hasGoneLive).mockReturnValue(false)
      expect(mercure.liveFor('/draft')).toBeUndefined()
    })

    test('for a draft whose go-live passed, re-reads it first and then names the live component it became', async () => {
      const mercure = await withDraft()
      vi.mocked(goLive().hasGoneLive).mockReturnValue(true)
      vi.mocked(client().revalidate).mockImplementation(async () => {
        client().wentLive.set('/draft', '/live')
      })

      await expect(mercure.liveFor('/draft')).resolves.toBe('/live')
      expect(client().revalidate).toHaveBeenCalledExactlyOnceWith(['/draft'])

      await expect(mercure.liveFor('/draft')).resolves.toBe('/live')
      expect(client().revalidate).toHaveBeenCalledOnce()
    })
  })
})

describe('connecting for a page that has read nothing naming the hub', () => {
  test('the hub is looked for in the answer the page names', async () => {
    createMercure().connect('/_/audit_log_entries')
    await vi.waitFor(() => expect(client().findHub).toHaveBeenCalledExactlyOnceWith('/_/audit_log_entries'))
  })

  test('nothing is asked once the hub is known, since the connection is already being made', async () => {
    const mercure = createMercure()
    mercure.setMercureHubFromLinkHeader(validLinkHeader)
    mercure.connect('/_/audit_log_entries')
    await flushPromises()
    expect(MercureClient).not.toHaveBeenCalled()
  })

  test('nothing is asked on the server', async () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: true, isClient: false } as never)
    createMercure().connect('/_/audit_log_entries')
    await flushPromises()
    expect(MercureClient).not.toHaveBeenCalled()
  })

  test.each([
    ['a relative address is resolved against the API that answered', '</.well-known/mercure>; rel="mercure"', 'https://api.test/.well-known/mercure'],
    ['a full address is kept', '<https://hub.test/.well-known/mercure>; rel="mercure"', 'https://hub.test/.well-known/mercure'],
  ])('%s', async (_, link, hub) => {
    createMercure().connect('/_/audit_log_entries')
    await vi.waitFor(() => expect(client().findHub).toHaveBeenCalled())
    events.tell('cwa:mercure:discovered', { link, answeredBy: 'https://api.test/_api/_/audit_log_entries' })
    expect(mercureStoreDef.useStore().hub).toBe(hub)
  })
})
