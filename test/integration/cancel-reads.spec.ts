// @vitest-environment happy-dom

import { mockedInstance } from '../utils/mocked-instance'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import Mercure from '#cwa/api/mercure/mercure'
import ApiDocumentation from '#cwa/api/api-documentation'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import { CwaResourceApiStatuses } from '#cwa/storage/stores/resources/state'
import type { CwaResource } from '#cwa/resources/resource-utils'
import FetchStatusManager from '#cwa/api/fetcher/fetch-status-manager'
import Fetcher from '#cwa/api/fetcher/fetcher'

vi.mock('#cwa/api/mercure/mercure')
vi.mock('#cwa/api/api-documentation')

const componentIri = '/component/html_contents/hero'
const loadedData = { '@id': componentIri, '@type': 'HtmlContent', '_metadata': { persisted: true }, 'html': '<p>good</p>' } as unknown as CwaResource

let resourcesStoreDef: ResourcesStore
let fetcherStoreDef: FetcherStore
let resourcesStore: ReturnType<ResourcesStore['useStore']>
let rawFetch: ReturnType<typeof vi.fn>

function create(isServer = false) {
  const manager = new FetchStatusManager(fetcherStoreDef, mockedInstance(Mercure), mockedInstance(ApiDocumentation), resourcesStoreDef, undefined, { runWithContext: () => undefined } as never)
  const incompleteRender = vi.fn()
  manager.onIncompleteRender(incompleteRender)
  const vueRouter = { currentRoute: { value: { path: '/', query: {} } } }
  const fetcher = new Fetcher({ fetch: { raw: rawFetch } } as never, manager, vueRouter as never, resourcesStoreDef, isServer)
  return { fetcher, incompleteRender }
}

function seedLoadedResource() {
  resourcesStore.setResourceFetchStatus({ iri: componentIri, isComplete: false, path: componentIri, headers: {} })
  resourcesStore.saveResource({ resource: loadedData })
  resourcesStore.setResourceFetchStatus({ iri: componentIri, isComplete: true, path: componentIri, headers: { path: '/' } })
  return JSON.parse(JSON.stringify(resourcesStore.current.byId[componentIri]))
}

function waitUntilCancelled() {
  rawFetch.mockImplementation((_url: string, options: { signal?: AbortSignal }) => new Promise((_resolve, reject) => {
    options.signal?.addEventListener('abort', () => reject(Object.assign(new Error('The operation was aborted.'), { name: 'FetchError', cause: options.signal!.reason })))
  }))
}

beforeEach(() => {
  setActivePinia(createPinia())
  resourcesStoreDef = new ResourcesStore('cwa')
  fetcherStoreDef = new FetcherStore('cwa')
  resourcesStore = resourcesStoreDef.useStore()
  fetcherStoreDef.useStore()
  rawFetch = vi.fn()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('cancelling the reads still waiting, for sign-out (#706)', () => {
  test('cancels every read still waiting, and never a read started afterwards', async () => {
    waitUntilCancelled()
    const { fetcher } = create()
    const waiting = fetcher.fetchResource({ path: componentIri, shallowFetch: true })
    await vi.waitFor(() => expect(rawFetch).toHaveBeenCalledOnce())
    const cancelled = rawFetch.mock.calls[0]![1].signal as AbortSignal
    expect(cancelled.aborted).toBe(false)

    expect(fetcher.cancelReads()).toBe(true)
    expect(cancelled.aborted).toBe(true)
    await waiting

    rawFetch.mockResolvedValue({ _data: loadedData, headers: new Headers() })
    await fetcher.fetch({ path: '/component/html_contents/other' }).response
    expect((rawFetch.mock.calls[1]![1].signal as AbortSignal).aborted).toBe(false)
    expect(fetcher.cancelReads()).toBe(false)
  })

  test('a cancelled read shows no error, marks the page complete, and puts back the state a loaded resource had', async () => {
    const before = seedLoadedResource()
    waitUntilCancelled()
    const { fetcher, incompleteRender } = create()
    const waiting = fetcher.fetchResource({ path: componentIri, shallowFetch: true })
    await vi.waitFor(() => expect(rawFetch).toHaveBeenCalledOnce())
    expect(resourcesStore.current.byId[componentIri]!.apiState.status).toBe(CwaResourceApiStatuses.IN_PROGRESS)

    fetcher.cancelReads()
    await waiting

    expect(JSON.parse(JSON.stringify(resourcesStore.current.byId[componentIri]))).toEqual(before)
    expect(incompleteRender).not.toHaveBeenCalled()
  })

  test('a cancelled read of a resource never loaded is never shown as an error', async () => {
    waitUntilCancelled()
    const { fetcher, incompleteRender } = create()
    const waiting = fetcher.fetchResource({ path: componentIri, shallowFetch: true })
    await vi.waitFor(() => expect(rawFetch).toHaveBeenCalledOnce())
    fetcher.cancelReads()
    await waiting

    expect(resourcesStore.current.byId[componentIri]?.apiState.status).not.toBe(CwaResourceApiStatuses.ERROR)
    expect(incompleteRender).not.toHaveBeenCalled()
  })

  test('a read that fails for any other reason still shows its error', async () => {
    rawFetch.mockRejectedValue(Object.assign(new Error('HTTP 503'), { statusCode: 503 }))
    const { fetcher } = create()
    await fetcher.fetchResource({ path: componentIri, shallowFetch: true })
    expect(resourcesStore.current.byId[componentIri]?.apiState.status).toBe(CwaResourceApiStatuses.ERROR)
  })

  test('a server render\'s reads are never cancellable', async () => {
    rawFetch.mockResolvedValue({ _data: loadedData, headers: new Headers() })
    const { fetcher } = create(true)
    await fetcher.fetch({ path: componentIri }).response
    expect(rawFetch.mock.calls[0]![1]).not.toHaveProperty('signal')
  })
})
