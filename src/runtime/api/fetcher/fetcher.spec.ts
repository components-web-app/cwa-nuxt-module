// @vitest-environment happy-dom

import { describe, vi, afterEach, test, expect, beforeEach } from 'vitest'
import { FetchError } from 'ofetch'
import { flushPromises } from '@vue/test-utils'
import { FinishFetchManifestType } from '../../storage/stores/fetcher/actions'
import { ResourcesStore } from '../../storage/stores/resources/resources-store'
import { CwaResourceTypes, ResourceTypeFromIri } from '../../resources/resource-utils'
import type { CwaResource } from '../../resources/resource-utils'
import { createCwaResourceError } from '../../errors/cwa-resource-error'
import Fetcher from './fetcher'
import CwaFetch from './cwa-fetch'
import FetchStatusManager from './fetch-status-manager'
import preloadHeaders from './preload-headers'
import { mockedInstance } from '../../../../test/utils/mocked-instance'
import { deferred } from '../../../../test/utils/deferred'

vi.mock('./cwa-fetch', () => {
  return {
    default: vi.fn(function () {
      return {
        fetch: {
          raw: vi.fn(),
        },
      }
    }),
  }
})
vi.mock('../../storage/stores/resources/resources-store', () => {
  return {
    ResourcesStore: vi.fn(function () {
      return {
        useStore: vi.fn(() => {
        }),
      }
    }),
  }
})
vi.mock('./fetch-status-manager')

function delay(time: number, returnValue: any = undefined) {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(returnValue)
    }, time)
  })
}

function createFetcher(query?: Record<string, string | null | (string | null)[]>, isServer?: boolean, followsRedirects?: (route: CwaResource) => boolean): Fetcher {
  const cwaFetch = new CwaFetch('https://api-url')
  const resourcesStore = mockedInstance(ResourcesStore)
  const statusManager = mockedInstance(FetchStatusManager)

  const vueRouter = {
    currentRoute: {
      value: {
        path: '/current-path',
        query,
      },
    },
  }

  return new Fetcher(cwaFetch, statusManager, vueRouter, resourcesStore, isServer, followsRedirects)
}

const validCwaResource = {
  '@id': 'resource-id',
  '@type': 'MyType',
  '_metadata': {
    persisted: true,
  },
}

describe('Fetcher -> fetchRoute', () => {
  let fetcher: Fetcher
  beforeEach(() => {
    fetcher = createFetcher()
    vi.spyOn(fetcher, 'fetchResource').mockImplementation(() => (Promise.resolve(validCwaResource)))
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  test.each([
    {
      path: '/some-route', apiPath: '/_/routes//some-route', manifestPath: '/_/resource_manifest//some-route',
    },
    {
      path: '/page_data/abcdefg', apiPath: '/page_data/abcdefg', manifestPath: '/_/resource_manifest/abcdefg',
    },
    {
      path: '/_/pages/abcdefg', apiPath: '/_/pages/abcdefg', manifestPath: '/_/resource_manifest/abcdefg',
    },
  ])('If fetchRoute is called with the path $1', async ({ path, apiPath, manifestPath }) => {
    const result = await fetcher.fetchRoute({
      path,
      params: {
        cwaPage0: path,
      },
      matched: [{}] as any,
      fullPath: '',
      query: {},
      hash: '',
      name: '',
      meta: { cwa: { fetch: true } },
      redirectedFrom: undefined,
    })

    expect(fetcher.fetchResource).toHaveBeenCalledWith({ path: apiPath, isPrimary: true, manifestPath, pageQuery: {} })
    expect(result).toStrictEqual(validCwaResource)
  })

  test.each([
    ['the IRI and manifest its page meta names', { params: {}, meta: { cwa: { fetch: { iri: '/_/pages/named', manifestPath: '/_/resource_manifest/named' } } } }, { path: '/_/pages/named', manifestPath: '/_/resource_manifest/named' }],
    ['the IRI its page meta names, with no manifest', { params: {}, meta: { cwa: { fetch: { iri: '/_/pages/named' } } } }, { path: '/_/pages/named', manifestPath: undefined }],
    ['the route of a URL no page matches, which may be a redirect', { params: {}, matched: [], meta: {} }, { path: '/_/routes//anything', manifestPath: '/_/resource_manifest//anything' }],
    ['the page a param split into segments names', { params: { cwaPage0: ['_', 'pages', 'abcdefg'] }, meta: { cwa: { fetch: true } } }, { path: '/_/pages/abcdefg', manifestPath: '/_/resource_manifest/abcdefg' }],
  ])('fetchRoute fetches %s', async (_name, route, expected) => {
    await fetcher.fetchRoute({ path: '/anything', matched: [{}], fullPath: '', query: {}, hash: '', name: '', redirectedFrom: undefined, ...route } as any)

    expect(fetcher.fetchResource).toHaveBeenCalledWith({ ...expected, isPrimary: true, pageQuery: {} })
  })

  test('fetches nothing for a page that does not opt in', async () => {
    const fetchResourceSpy = vi.spyOn(fetcher, 'fetchResource')

    // @ts-expect-error
    await fetcher.fetchRoute({ matched: [{}], meta: {} })

    expect(fetchResourceSpy).not.toHaveBeenCalled()
  })

  describe('a page outside CWA that names its layout by reference', () => {
    afterEach(() => {
      ResourceTypeFromIri.setPathPrefix('')
    })

    test.each([
      ['', '/_/layouts/main'],
      ['/_api', '/_api/_/layouts/main'],
    ])('fetches the layout as its primary fetch, with no manifest, so the layout\'s groups render on the server (API prefix %j)', async (prefix, path) => {
      ResourceTypeFromIri.setPathPrefix(prefix)
      const fetchResourceSpy = vi.spyOn(fetcher, 'fetchResource').mockResolvedValue(undefined)

      // @ts-expect-error partial route
      await fetcher.fetchRoute({ matched: [{}], meta: { cwa: { layout: 'main' } } })

      expect(fetchResourceSpy).toHaveBeenCalledExactlyOnceWith({ path, isPrimary: true })
      expect(FetchStatusManager.mock.instances[0].clearPrimaryFetch).not.toHaveBeenCalled()
    })

    test('encodes the reference, so it is always one path segment', async () => {
      const fetchResourceSpy = vi.spyOn(fetcher, 'fetchResource').mockResolvedValue(undefined)

      // @ts-expect-error partial route
      await fetcher.fetchRoute({ matched: [{}], meta: { cwa: { layout: 'shop/main?x' } } })

      expect(fetchResourceSpy).toHaveBeenCalledExactlyOnceWith({ path: '/_/layouts/shop%2Fmain%3Fx', isPrimary: true })
    })
  })
})

describe('Fetcher -> fetchResource', () => {
  let fetcher: Fetcher

  beforeEach(() => {
    fetcher = createFetcher()
    FetchStatusManager.mock.instances[0].startFetch.mockImplementation((obj) => {
      return {
        continue: true,
        token: obj.token || 'new-token',
      }
    })
    vi.spyOn(fetcher, 'fetchManifest').mockImplementation(() => {
      return Promise.resolve()
    })
    vi.spyOn(fetcher, 'fetch').mockImplementation(() => {
      const response = Promise.resolve({
        '@id': '/some-resource',
      })
      return {
        response,
        headers: {
          path: 'my-path',
        },
      }
    })
    FetchStatusManager.mock.instances[0].startFetchResource.mockImplementation(() => true)
    FetchStatusManager.mock.instances[0].abortFetch.mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].getFetchedCurrentResource.mockImplementation((iri: string, timeout?: number) => `Mocked getFetchedCurrentResource Result ${iri} ${timeout}`)
    vi.spyOn(FetchStatusManager.mock.instances[0], 'primaryFetchPath', 'get').mockReturnValue('/primary-fetch-path')
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  test('Start fetch is called and if returns false we stop calling functions', async () => {
    FetchStatusManager.mock.instances[0].startFetch.mockImplementationOnce(() => {
      return {
        continue: false,
      }
    })
    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
    }
    const result = await fetcher.fetchResource(fetchResourceEvent)
    expect(FetchStatusManager.mock.instances[0].startFetch).toHaveBeenCalledWith(fetchResourceEvent)
    expect(FetchStatusManager.mock.instances[0].getFetchedCurrentResource).toHaveBeenCalledWith('/new-path')
    expect(fetcher.fetchManifest).not.toHaveBeenCalled()
    expect(FetchStatusManager.mock.instances[0].startFetchResource).not.toHaveBeenCalled()
    expect(result).toBe(FetchStatusManager.mock.instances[0].getFetchedCurrentResource.mock.results[0].value)
  })

  test('startFetchResource (without preload) and fetchManifest are called if startFetch returns continue as true', async () => {
    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
      manifestPath: '/my-manifest',
    }
    const result = await fetcher.fetchResource(fetchResourceEvent)

    expect(fetcher.fetchManifest).toHaveBeenCalledWith({
      manifestPath: '/my-manifest',
      token: 'any',
    })
    expect(fetcher.fetchManifest.mock.invocationCallOrder[0]).toBeGreaterThan(FetchStatusManager.mock.instances[0].startFetch.mock.invocationCallOrder[0])

    expect(FetchStatusManager.mock.instances[0].startFetchResource).toHaveBeenCalledWith({
      headers: {
        path: '/primary-fetch-path',
      },
      path: '/new-path',
      resource: fetchResourceEvent.path,
      token: fetchResourceEvent.token,
    })
    expect(FetchStatusManager.mock.instances[0].startFetchResource.mock.invocationCallOrder[0]).toBeGreaterThan(fetcher.fetchManifest.mock.invocationCallOrder[0])

    expect(fetcher.fetch).toHaveBeenCalledWith({
      path: '/new-path',
      preload: undefined,
    }, undefined)
    expect(fetcher.fetch.mock.invocationCallOrder[0]).toBeGreaterThan(FetchStatusManager.mock.instances[0].startFetchResource.mock.invocationCallOrder[0])

    expect(result).toBeUndefined()
  })

  test('If startFetchResource returns false, do not call the fetch function', async () => {
    FetchStatusManager.mock.instances[0].startFetchResource.mockImplementationOnce(() => false)
    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
      manifestPath: '/my-manifest',
    }
    const result = await fetcher.fetchResource(fetchResourceEvent)
    expect(FetchStatusManager.mock.instances[0].getFetchedCurrentResource).toHaveBeenCalledWith('/new-path')
    expect(fetcher.fetch).not.toHaveBeenCalled()
    expect(result).toBe(FetchStatusManager.mock.instances[0].getFetchedCurrentResource.mock.results[0].value)
  })

  test.each([
    { errorMessage: 'fetch error message', statusCode: 101 },
    { errorMessage: undefined, statusCode: undefined },
  ])('If an error is generated with the message $errorMessage and status $statusCode then the resulting message should contain the message $expectedErrorMessage and the same status code', async ({ errorMessage, statusCode }) => {
    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
    }

    let error: FetchError
    fetcher.fetch.mockImplementation(() => {
      error = new FetchError('Some error message')
      error.message = errorMessage
      error.statusCode = statusCode
      throw error
    })

    const result = await fetcher.fetchResource(fetchResourceEvent)

    expect(fetcher.fetchManifest).not.toHaveBeenCalled()

    expect(FetchStatusManager.mock.instances[0].finishFetchResource).toHaveBeenCalledWith({
      path: '/new-path',
      resource: fetchResourceEvent.path,
      token: fetchResourceEvent.token,
      success: false,
      error: createCwaResourceError(error),
    })
    expect(FetchStatusManager.mock.instances[0].finishFetchResource.mock.invocationCallOrder[0]).toBeGreaterThan(fetcher.fetch.mock.invocationCallOrder[0])
    expect(result).toBeUndefined()
  })

  test('noSave is forwarded to startFetchResource', async () => {
    fetcher.fetch.mockImplementation(() => {
      throw new TypeError('Load failed')
    })

    await fetcher.fetchResource({ path: '/new-path', token: 'any', noSave: true })

    expect(FetchStatusManager.mock.instances[0].startFetchResource).toHaveBeenCalledWith(expect.objectContaining({ noSave: true }))
  })

  test('finishFetchResource after fetch (with preload) is called if startFetch returns continue as true', async () => {
    vi.spyOn(fetcher, 'fetchAssociatedResources').mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => ({ some: 'resource' }))
    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
      preload: ['/something'],
    }
    const result = await fetcher.fetchResource(fetchResourceEvent)

    expect(fetcher.fetchManifest).not.toHaveBeenCalled()
    expect(fetcher.fetch).toHaveBeenCalledWith({
      path: '/new-path',
      preload: ['/something'],
    }, undefined)
    expect(fetcher.fetch.mock.invocationCallOrder[0]).toBeGreaterThan(FetchStatusManager.mock.instances[0].startFetchResource.mock.invocationCallOrder[0])
    expect(FetchStatusManager.mock.instances[0].finishFetchResource).toHaveBeenCalledWith({
      resource: fetchResourceEvent.path,
      token: fetchResourceEvent.token,
      success: true,
      headers: {
        path: 'my-path',
      },
      noSave: undefined,
      path: '/new-path',
      fetchResponse: {
        '@id': '/some-resource',
      },
    })
    expect(FetchStatusManager.mock.instances[0].finishFetchResource.mock.invocationCallOrder[0]).toBeGreaterThan(fetcher.fetch.mock.invocationCallOrder[0])

    expect(fetcher.fetchAssociatedResources).toBeCalledWith({ resource: { some: 'resource' }, token: 'any', noSave: false, onlyIfNoExist: false })
    expect(fetcher.fetchAssociatedResources.mock.invocationCallOrder[0]).toBeGreaterThan(FetchStatusManager.mock.instances[0].finishFetchResource.mock.invocationCallOrder[0])
    expect(result).toStrictEqual({ some: 'resource' })
  })

  test('finish fetch is not called if a previous token is provided', async () => {
    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
    }
    const result = await fetcher.fetchResource(fetchResourceEvent)
    expect(FetchStatusManager.mock.instances[0].finishFetch).not.toHaveBeenCalled()
    expect(result).toBeUndefined()
  })

  test('finish fetch is called if no previous token is provided', async () => {
    vi.spyOn(fetcher, 'fetchAssociatedResources').mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => ({ some: 'resource' }))

    let finishResolved = false
    FetchStatusManager.mock.instances[0].finishFetch.mockImplementationOnce(() => {
      return new Promise<void>((resolve) => {
        setTimeout(() => {
          finishResolved = true
          resolve()
        }, 1)
      })
    })

    const fetchResourceEvent = {
      path: '/new-path',
    }
    const result = await fetcher.fetchResource(fetchResourceEvent)

    expect(FetchStatusManager.mock.instances[0].finishFetch).toHaveBeenCalledWith({
      token: 'new-token',
    })
    expect(FetchStatusManager.mock.instances[0].finishFetch.mock.invocationCallOrder[0]).toBeGreaterThan(fetcher.fetchAssociatedResources.mock.invocationCallOrder[0])

    expect(result).toStrictEqual({ some: 'resource' })
    expect(finishResolved).toBe(true)
  })

  test('fetch status manager finishFetchResource is called with noSave', async () => {
    vi.spyOn(fetcher, 'fetchAssociatedResources').mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => ({ some: 'resource' }))
    const fetchResourceEvent = {
      path: '/new-path',
      noSave: true,
      token: 'token',
    }
    await fetcher.fetchResource(fetchResourceEvent)
    expect(FetchStatusManager.mock.instances[0].finishFetchResource).toHaveBeenCalledWith({
      resource: fetchResourceEvent.path,
      token: fetchResourceEvent.token,
      noSave: fetchResourceEvent.noSave,
      path: '/new-path',
      success: true,
      headers: {
        path: 'my-path',
      },
      fetchResponse: {
        '@id': '/some-resource',
      },
    })
    expect(fetcher.fetchAssociatedResources).toBeCalledWith({ resource: { some: 'resource' }, token: 'token', noSave: true, onlyIfNoExist: false })
  })

  test('if shallowFetch is passed, nested resources should not be fetched', async () => {
    vi.spyOn(fetcher, 'fetchAssociatedResources').mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => ({ some: 'resource' }))
    const fetchResourceEvent = {
      path: '/new-path',
      shallowFetch: true,
      token: 'token',
    }
    await fetcher.fetchResource(fetchResourceEvent)
    expect(fetcher.fetchAssociatedResources).not.toHaveBeenCalled()
  })

  test('if manifestPath is passed, fetchAssociatedResources is called only after the manifest promise resolves', async () => {
    let resolveManifest!: () => void
    const manifestPromise = new Promise<void>(resolve => (resolveManifest = resolve))
    vi.spyOn(fetcher, 'fetchManifest').mockReturnValue(manifestPromise)

    let associatedCalledAt = 0
    let tick = 0
    vi.spyOn(fetcher, 'fetchAssociatedResources').mockImplementation(() => {
      associatedCalledAt = ++tick
      return Promise.resolve([])
    })

    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => ({ some: 'resource' }))

    const fetchPromise = fetcher.fetchResource({
      path: '/_/routes//leaf',
      token: 'token',
      manifestPath: '/_/resource_manifest//leaf',
    })

    await Promise.resolve()
    const manifestResolvedAt = ++tick
    resolveManifest()

    await fetchPromise

    expect(fetcher.fetchManifest).toHaveBeenCalled()
    expect(fetcher.fetchAssociatedResources).toHaveBeenCalled()
    expect(associatedCalledAt).toBeGreaterThan(manifestResolvedAt)
  })

  test('if the primary response is a redirect, nested fetches should not occur and the fetch should be aborted', async () => {
    vi.spyOn(FetchStatusManager.mock.instances[0], 'primaryFetchPath', 'get').mockReturnValue('/_/routes//path')
    vi.spyOn(fetcher, 'fetchAssociatedResources').mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => ({ '@id': '/_/routes//path', 'redirectPath': '/my-redirect' }))
    const fetchResourceEvent = {
      path: '/_/routes//path',
      token: 'token',
    }
    await fetcher.fetchResource(fetchResourceEvent)
    expect(fetcher.fetchAssociatedResources).not.toHaveBeenCalled()
    expect(FetchStatusManager.mock.instances[0].abortFetch).toBeCalledTimes(1)
    expect(FetchStatusManager.mock.instances[0].abortFetch).toBeCalledWith('token', 'redirect')
  })

  test('a redirect the route middleware will not follow (editing, and not a Visit of that route) neither aborts the fetch nor skips its nested fetches, so the old page is not left on screen under the new URL', async () => {
    const followsRedirects = vi.fn(() => false)
    const editingFetcher = createFetcher(undefined, false, followsRedirects)
    const manager = FetchStatusManager.mock.instances.at(-1)
    vi.spyOn(manager, 'primaryFetchPath', 'get').mockReturnValue('/_/routes//path')
    vi.spyOn(editingFetcher, 'fetchAssociatedResources').mockImplementation(() => {})
    manager.startFetch.mockImplementation(() => ({ continue: true, token: 'token' }))
    manager.startFetchResource.mockImplementation(() => true)
    manager.finishFetchResource.mockImplementationOnce(() => ({ '@id': '/_/routes//path', 'redirectPath': '/my-redirect' }))
    vi.spyOn(editingFetcher, 'fetch').mockImplementation(() => ({ response: Promise.resolve({ _data: {} }), headers: {} }))
    await editingFetcher.fetchResource({ path: '/_/routes//path', token: 'token' })
    expect(followsRedirects).toHaveBeenCalledWith({ '@id': '/_/routes//path', 'redirectPath': '/my-redirect' })
    expect(manager.abortFetch).not.toHaveBeenCalled()
    expect(editingFetcher.fetchAssociatedResources).toHaveBeenCalled()
  })
})

describe('Fetcher -> fetchManifest', () => {
  let fetcher: Fetcher

  beforeEach(() => {
    fetcher = createFetcher()
    vi.spyOn(fetcher, 'fetch').mockImplementation(() => {
      return Promise.resolve()
    })
    vi.spyOn(fetcher, 'fetchBatch').mockImplementation(() => Promise.resolve())
    FetchStatusManager.mock.instances[0].startFetch.mockImplementation((startEvent) => {
      return {
        continue: true,
        token: startEvent.token,
      }
    })
    FetchStatusManager.mock.instances[0].startFetchResource.mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].finishFetch.mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].isCurrentFetchingToken.mockImplementation(() => true)
    vi.spyOn(FetchStatusManager.mock.instances[0], 'primaryFetchPath', 'get').mockReturnValue('/primary-fetch-path')
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  test
    .each([
      { resourceIris: undefined },
      { resourceIris: [] },
    ])('fetchBatch should not be called if we have not received any IRIs', async ({ resourceIris }) => {
      vi.spyOn(fetcher, 'fetch').mockImplementation((event) => {
        if (event.path !== '/my-manifest') {
          return Promise.resolve()
        }
        return new Promise((resolve) => {
          setTimeout(() => {
            resolve({
              _data: {
                resource_iris: resourceIris,
              },
            })
          }, 1)
        })
      })
      const fetchResourceEvent = {
        path: '/new-path',
        token: 'any',
        manifestPath: '/my-manifest',
      }
      await fetcher.fetchResource(fetchResourceEvent)
      expect(fetcher.fetchBatch).not.toHaveBeenCalled()
      await flushPromises()
      expect(fetcher.fetchBatch).not.toHaveBeenCalled()
    })

  test('a background manifest fetch is sent in the background and so is its batch', async () => {
    const fetch = vi.spyOn(fetcher, 'fetch').mockReturnValue({ response: Promise.resolve({ _data: { resource_iris: [{ iri: '/resolve-resource', children: [] }] } }), headers: {} })
    await fetcher.fetchManifest({ manifestPath: '/my-manifest', token: 'any', background: true })
    expect(fetch.mock.calls[0][0]).toStrictEqual({ path: '/my-manifest', background: true })
    expect(fetcher.fetchBatch.mock.calls[0][0].background).toBe(true)
  })

  test('a background batch fetches every path in the background', async () => {
    fetcher.fetchBatch.mockRestore()
    const fetchResource = vi.spyOn(fetcher, 'fetchResource').mockResolvedValue(undefined)
    await fetcher.fetchBatch({ paths: ['/a', '/b'], token: 't', background: true })
    expect(fetchResource.mock.calls.map(([event]) => event.background)).toEqual([true, true])
  })

  test('a manifest fetch finishes only once its batch has resolved, so an older page\'s responses never land after a newer page\'s', async () => {
    const batch = deferred()
    fetcher.fetchBatch.mockReturnValue(batch.promise)
    vi.spyOn(fetcher, 'fetch').mockReturnValue({ response: Promise.resolve({ _data: { resource_iris: [{ iri: '/resolve-resource', children: [] }] } }), headers: {} })
    const manifest = fetcher.fetchManifest({ manifestPath: '/my-manifest', token: 'any' })
    await flushPromises()
    expect(fetcher.fetchBatch).toHaveBeenCalledTimes(1)
    expect(FetchStatusManager.mock.instances[0].finishManifestFetch).not.toHaveBeenCalled()
    batch.resolve()
    await manifest
    expect(FetchStatusManager.mock.instances[0].finishManifestFetch).toHaveBeenCalledWith({ token: 'any', type: FinishFetchManifestType.SUCCESS })
  })

  test('fetchBatch should be called before finishing the manifest state', async () => {
    vi.spyOn(fetcher, 'fetch').mockImplementation((event) => {
      if (event.path !== '/my-manifest') {
        return Promise.resolve()
      }
      const responsePromise = new Promise((resolve) => {
        setTimeout(() => {
          resolve({
            _data: {
              resource_iris: [{ iri: '/resolve-resource', children: [] }],
            },
          })
        }, 1)
      })
      return {
        response: responsePromise,
      }
    })
    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
      manifestPath: '/my-manifest',
    }

    await fetcher.fetchResource(fetchResourceEvent)
    expect(FetchStatusManager.mock.instances[0].isCurrentFetchingToken).not.toHaveBeenCalled()
    expect(fetcher.fetchBatch).not.toHaveBeenCalled()
    await delay(2)
    expect(FetchStatusManager.mock.instances[0].isCurrentFetchingToken).toHaveBeenCalledWith('any')
    expect(FetchStatusManager.mock.instances[0].setManifestIrisByDepth).toHaveBeenCalledWith({ resourceIris: [{ iri: '/resolve-resource', children: [] }], token: 'any' })
    expect(fetcher.fetchBatch).toHaveBeenCalledTimes(1)
    expect(fetcher.fetchBatch).toHaveBeenCalledWith({ paths: ['/resolve-resource'], token: 'any' })
    expect(FetchStatusManager.mock.instances[0].isCurrentFetchingToken.mock.invocationCallOrder[0]).lessThan(FetchStatusManager.mock.instances[0].setManifestIrisByDepth.mock.invocationCallOrder[0])
    expect(FetchStatusManager.mock.instances[0].setManifestIrisByDepth.mock.invocationCallOrder[0]).lessThan(fetcher.fetchBatch.mock.invocationCallOrder[0])
    expect(FetchStatusManager.mock.instances[0].finishManifestFetch.mock.invocationCallOrder[0]).greaterThan(fetcher.fetchBatch.mock.invocationCallOrder[0])
  })

  test('if token is no longer current when manifest response arrives, setManifestIrisByDepth and fetchBatch are not called', async () => {
    FetchStatusManager.mock.instances[0].isCurrentFetchingToken.mockImplementation(() => false)
    vi.spyOn(fetcher, 'fetch').mockImplementation((event) => {
      if (event.path !== '/my-manifest') {
        return Promise.resolve()
      }
      const response = new Promise((resolve) => {
        setTimeout(() => {
          resolve({ _data: { resource_iris: [{ iri: '/resolve-resource', children: [] }] } })
        }, 1)
      })
      return { response }
    })

    await fetcher.fetchResource({
      path: '/new-path',
      token: 'any',
      manifestPath: '/my-manifest',
    })
    await delay(2)

    expect(FetchStatusManager.mock.instances[0].isCurrentFetchingToken).toHaveBeenCalledWith('any')
    expect(FetchStatusManager.mock.instances[0].setManifestIrisByDepth).not.toHaveBeenCalled()
    expect(fetcher.fetchBatch).not.toHaveBeenCalled()
    expect(FetchStatusManager.mock.instances[0].finishManifestFetch).toHaveBeenCalledWith({
      token: 'any',
      type: FinishFetchManifestType.SUCCESS,
    })
  })

  test('We finish the manifest status when completed', async () => {
    vi.spyOn(fetcher, 'fetch').mockImplementation((event) => {
      if (event.path !== '/my-manifest') {
        return Promise.resolve()
      }
      const response = new Promise((resolve) => {
        setTimeout(() => {
          resolve({
            _data: {
              resource_iris: [{ iri: '/manifest-resource-iri', children: [] }],
            },
          })
        }, 1)
      })
      return {
        response,
      }
    })

    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
      manifestPath: '/my-manifest',
    }
    await fetcher.fetchResource(fetchResourceEvent)
    await delay(2)
    expect(FetchStatusManager.mock.instances[0].setManifestIrisByDepth).toHaveBeenCalledWith({
      resourceIris: [{ iri: '/manifest-resource-iri', children: [] }],
      token: 'any',
    })
    expect(FetchStatusManager.mock.instances[0].finishManifestFetch).toHaveBeenCalledWith({
      token: 'any',
      type: FinishFetchManifestType.SUCCESS,
    })
  })

  test('fetchBatch receives every IRI flattened across depth trees and their nested children', async () => {
    const resourceTree = [
      { iri: '/routes/parent', children: [
        { iri: '/pages/parent-template', children: [
          { iri: '/component_groups/cg', children: [{ iri: '/component/hero', children: [] }] },
        ] },
      ] },
      { iri: '/routes/child', children: [{ iri: '/pages/child-template', children: [] }] },
    ]
    vi.spyOn(fetcher, 'fetch').mockImplementation((event) => {
      if (event.path !== '/my-manifest') {
        return Promise.resolve()
      }
      const response = new Promise((resolve) => {
        setTimeout(() => {
          resolve({ _data: { resource_iris: resourceTree } })
        }, 1)
      })
      return { response }
    })

    await fetcher.fetchResource({ path: '/new-path', token: 'any', manifestPath: '/my-manifest' })
    await delay(2)

    expect(fetcher.fetchBatch).toHaveBeenCalledWith({
      paths: ['/routes/parent', '/pages/parent-template', '/component_groups/cg', '/component/hero', '/routes/child', '/pages/child-template'],
      token: 'any',
    })
    expect(FetchStatusManager.mock.instances[0].setManifestIrisByDepth).toHaveBeenCalledWith({
      resourceIris: resourceTree,
      token: 'any',
    })
    expect(FetchStatusManager.mock.instances[0].finishManifestFetch).toHaveBeenCalledWith({
      token: 'any',
      type: FinishFetchManifestType.SUCCESS,
    })
  })

  test.each([
    { errorMessage: 'fetch error message', statusCode: 101 },
    { errorMessage: undefined, statusCode: undefined },
  ])('If an error is generated with the message $errorMessage and status $statusCode then the resulting message should contain the message $expectedErrorMessage and the same status code', async ({ errorMessage, statusCode }) => {
    let error: FetchError
    vi.spyOn(fetcher, 'fetch').mockImplementation((event) => {
      if (event.path !== '/my-manifest') {
        return Promise.resolve()
      }
      error = new FetchError('Some error message')
      error.message = errorMessage
      error.statusCode = statusCode
      throw error
    })

    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
      manifestPath: '/my-manifest',
    }
    await fetcher.fetchResource(fetchResourceEvent)
    expect(FetchStatusManager.mock.instances[0].finishManifestFetch).toHaveBeenCalledTimes(1)
    expect(FetchStatusManager.mock.instances[0].finishManifestFetch).toHaveBeenCalledWith({
      token: 'any',
      type: FinishFetchManifestType.ERROR,
      error: createCwaResourceError(error),
    })
  })
})

describe('Fetcher -> a route\'s manifest resources while it may redirect', () => {
  const routePath = '/_/routes//topic-1'
  let aborted: boolean

  function setup({ isServer, path, redirectPath }: { isServer: boolean, path: string, redirectPath?: string }) {
    const fetcher = createFetcher(undefined, isServer)
    const manager = FetchStatusManager.mock.instances[0]
    vi.spyOn(fetcher, 'fetchBatch').mockImplementation(() => Promise.resolve([]))
    vi.spyOn(fetcher, 'fetchAssociatedResources').mockImplementation(() => undefined)
    vi.spyOn(fetcher, 'fetch').mockImplementation((event) => {
      if (event.path === '/my-manifest') {
        return { response: delay(1, { _data: { resource_iris: [{ iri: '/target-page', children: [] }] } }) }
      }
      return { response: delay(5, { _data: {} }), headers: {} }
    })
    manager.startFetch.mockImplementation(() => ({ continue: true, token: 'token' }))
    manager.startFetchResource.mockImplementation(() => true)
    manager.finishFetchResource.mockImplementation(() => ({ '@id': path, redirectPath }))
    manager.abortFetch.mockImplementation(() => {
      aborted = true
    })
    manager.isCurrentFetchingToken.mockImplementation(() => !aborted)
    vi.spyOn(manager, 'primaryFetchPath', 'get').mockReturnValue(path)
    return { fetcher, manager }
  }

  beforeEach(() => {
    aborted = false
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  test('on the server, a redirecting route never fetches its manifest\'s resources, even when the manifest answers first, because the 308 discards them', async () => {
    const { fetcher, manager } = setup({ isServer: true, path: routePath, redirectPath: '/topic-1/chapter-one' })
    await fetcher.fetchResource({ path: routePath, isPrimary: true, manifestPath: '/my-manifest' })
    await delay(10)
    expect(manager.abortFetch).toHaveBeenCalledWith('token', 'redirect')
    expect(fetcher.fetchBatch).not.toHaveBeenCalled()
    expect(manager.finishManifestFetch).toHaveBeenCalledWith({ token: 'token', type: FinishFetchManifestType.SUCCESS })
  })

  test('on the server, a route that does not redirect fetches its manifest\'s resources once the route has answered', async () => {
    const { fetcher } = setup({ isServer: true, path: routePath })
    const fetched = fetcher.fetchResource({ path: routePath, isPrimary: true, manifestPath: '/my-manifest' })
    await delay(3)
    expect(fetcher.fetchBatch).not.toHaveBeenCalled()
    await fetched
    expect(fetcher.fetchBatch).toHaveBeenCalledWith({ paths: ['/target-page'], token: 'token' })
  })

  test('on the server, a page fetch starts its manifest\'s resources as soon as the manifest answers, as a page cannot redirect', async () => {
    const pagePath = '/_/pages/page-id'
    const { fetcher } = setup({ isServer: true, path: pagePath })
    const fetched = fetcher.fetchResource({ path: pagePath, isPrimary: true, manifestPath: '/my-manifest' })
    await delay(3)
    expect(fetcher.fetchBatch).toHaveBeenCalledWith({ paths: ['/target-page'], token: 'token' })
    await fetched
  })

  test('in the browser, a redirecting route still fetches its manifest\'s resources, which are the target page\'s, so the redirect needs no second round trip', async () => {
    const { fetcher, manager } = setup({ isServer: false, path: routePath, redirectPath: '/topic-1/chapter-one' })
    await fetcher.fetchResource({ path: routePath, isPrimary: true, manifestPath: '/my-manifest' })
    await delay(10)
    expect(manager.abortFetch).toHaveBeenCalledWith('token', 'redirect')
    expect(fetcher.fetchBatch).toHaveBeenCalledWith({ paths: ['/target-page'], token: 'token' })
  })
})

describe('Fetcher -> fetch', () => {
  let fetcher: Fetcher

  beforeEach(() => {
    fetcher = createFetcher()
    FetchStatusManager.mock.instances[0].startFetch.mockImplementation(() => {
      return {
        continue: true,
      }
    })
    FetchStatusManager.mock.instances[0].startFetchResource.mockImplementation(() => true)
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].finishFetch.mockImplementation(() => {})
    vi.spyOn(fetcher, 'createRequestHeaders').mockImplementation(() => ({ someHeader: 'someValue' }))
    vi.spyOn(FetchStatusManager.mock.instances[0], 'primaryFetchPath', 'get').mockReturnValue('/primary-fetch-path')
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  test('The path has query parameters appended to the fetch url', async () => {
    vi.spyOn(fetcher, 'requestPath').mockImplementation((path: string): string => {
      return `${path}?query=value`
    })
    const fetchResourceEvent = {
      path: '/component/collections/1',
      token: 'any',
    }
    await fetcher.fetchResource(fetchResourceEvent)
    expect(CwaFetch.mock.results[0].value.fetch.raw.mock.calls[0][0]).toBe('/component/collections/1?query=value')
    expect(CwaFetch.mock.results[0].value.fetch.raw.mock.calls[0][1]).toStrictEqual({ headers: { someHeader: 'someValue' }, signal: expect.any(AbortSignal) })
    expect(CwaFetch.mock.results[0].value.fetch.raw.mock.invocationCallOrder[0]).toBeGreaterThan(fetcher.requestPath.mock.invocationCallOrder[0])
  })
  test('a fetch the user did not cause is sent as a background request, and its stored headers stay the ones that key the cache', async () => {
    const raw = CwaFetch.mock.results[0].value.fetch.raw
    raw.mockReturnValue(Promise.resolve({ _data: { '@id': '/component/1' } }))
    const result = fetcher.fetch({ path: '/component/1', background: true })
    expect(raw.mock.calls[0][1]).toStrictEqual({ headers: { someHeader: 'someValue' }, background: true, signal: expect.any(AbortSignal) })
    expect(result.headers).toStrictEqual({ someHeader: 'someValue' })
    fetcher.fetch({ path: '/component/1' })
    expect(raw.mock.calls[1][1]).toStrictEqual({ headers: { someHeader: 'someValue' }, signal: expect.any(AbortSignal) })
  })

  test('a background fetch of a resource passes it on to its manifest, its own request and its nested resources', async () => {
    const fetch = vi.spyOn(fetcher, 'fetch').mockReturnValue({ response: Promise.resolve({ _data: { '@id': '/_/component_groups/1', 'componentPositions': ['/_/component_positions/1'] } }), headers: {} })
    const manifest = vi.spyOn(fetcher, 'fetchManifest').mockResolvedValue(undefined)
    const batch = vi.spyOn(fetcher, 'fetchBatch').mockResolvedValue([])
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementation(({ fetchResponse }) => fetchResponse?._data)
    await fetcher.fetchResource({ path: '/_/component_groups/1', manifestPath: '/m', background: true })
    expect(manifest.mock.calls[0][0].background).toBe(true)
    expect(fetch.mock.calls[0][0].background).toBe(true)
    expect(batch.mock.calls[0][0].background).toBe(true)
  })
})

describe('Fetcher -> page query forwarding', () => {
  afterEach(() => {
    ResourceTypeFromIri.setPathPrefix(undefined)
    vi.clearAllMocks()
  })

  function fetchedUrl(query: Record<string, string | null | (string | null)[]> | undefined, path: string, prefix?: string, queryParameters: string[] | null = ['page', 'search', 'k1185', 'tags[]', 'published', 'something']) {
    ResourceTypeFromIri.setPathPrefix(prefix)
    const fetcher = createFetcher(query)
    vi.spyOn(fetcher, 'createRequestHeaders').mockImplementation(() => ({}))
    FetchStatusManager.mock.instances[0].getCollectionQueryParameters.mockReturnValue(queryParameters ?? undefined)
    fetcher.fetch({ path })
    return CwaFetch.mock.results[0].value.fetch.raw.mock.calls[0][0]
  }

  test.each([
    '/_/routes//blog',
    '/_/resource_manifest//blog',
    '/_/layouts/1',
    '/_/pages/1',
    '/page_data/blog_articles/1',
    '/_/component_groups/1',
    '/_/component_positions/1',
    '/component/html_contents/1',
  ])('a tracking query on the page is not sent with %s, so the shared cache entry is reused', (path) => {
    expect(fetchedUrl({ utm_source: 'newsletter', fbclid: 'abc' }, path, undefined, null)).toBe(path)
  })

  test('a resource not known to be a collection gets nothing from the page, whatever its path', () => {
    expect(fetchedUrl({ page: '2' }, '/component/collections/1', undefined, null)).toBe('/component/collections/1')
  })

  test('the parameters a collection lists are looked up by its IRI, without its own query', () => {
    fetchedUrl({ page: '2' }, '/component/titled_collections/1?published=true')
    expect(FetchStatusManager.mock.instances[0].getCollectionQueryParameters).toHaveBeenCalledWith('/component/titled_collections/1')
  })

  test.each([
    { query: { something: '1' }, path: '/component/collections/1', result: '/component/collections/1?something=1' },
    { query: { something: '1' }, path: '/component/collections/1?existing=1', result: '/component/collections/1?existing=1&something=1' },
    { query: undefined, path: '/component/collections/1', result: '/component/collections/1' },
    { query: {}, path: '/component/collections/1', result: '/component/collections/1' },
  ])('with the page query $query a collection at $path is fetched at $result', ({ query, path, result }) => {
    expect(fetchedUrl(query, path)).toBe(result)
  })

  test('a resource asking for its published version keeps its own query and gains nothing from the page', () => {
    expect(fetchedUrl({ utm_source: 'newsletter' }, '/component/html_contents/1?published=true', undefined, null)).toBe('/component/html_contents/1?published=true')
  })

  test('a collection receives the page query parameters it lists so it can filter and paginate', () => {
    expect(fetchedUrl({ page: '2', search: 'cats' }, '/_api/component/collections/1', '/_api')).toBe('/_api/component/collections/1?page=2&search=cats')
  })

  test('a collection on a bare-host API still receives the page query parameters it lists', () => {
    expect(fetchedUrl({ page: '2' }, '/component/collections/1', '/')).toBe('/component/collections/1?page=2')
  })

  test('a valueless page parameter is not sent as the string null', () => {
    expect(fetchedUrl({ k1185: null }, '/component/collections/1')).toBe('/component/collections/1?k1185=')
  })

  test('page query values are encoded so they arrive as they were on the page', () => {
    const url = fetchedUrl({ search: 'a&b=c #d' }, '/component/collections/1')
    expect(new URLSearchParams(url.split('?')[1]).get('search')).toBe('a&b=c #d')
    expect([...new URLSearchParams(url.split('?')[1]).keys()]).toEqual(['search'])
  })

  test('repeated page parameters are each sent', () => {
    const url = fetchedUrl({ 'tags[]': ['a', 'b'] }, '/component/collections/1')
    expect(new URLSearchParams(url.split('?')[1]).getAll('tags[]')).toEqual(['a', 'b'])
  })

  test('the path\'s own query wins over a page parameter of the same name', () => {
    expect(fetchedUrl({ published: 'false', page: '2' }, '/component/collections/1?published=true')).toBe('/component/collections/1?published=true&page=2')
  })

  test('noQuery still skips the page query for a collection', () => {
    const fetcher = createFetcher({ page: '2' })
    vi.spyOn(fetcher, 'createRequestHeaders').mockImplementation(() => ({}))
    FetchStatusManager.mock.instances[0].getCollectionQueryParameters.mockReturnValue(['page'])
    fetcher.fetch({ path: '/component/collections/1', noQuery: true })
    expect(CwaFetch.mock.results[0].value.fetch.raw.mock.calls[0][0]).toBe('/component/collections/1')
  })
})

describe('Fetcher -> createRequestHeaders', () => {
  let fetcher: Fetcher

  beforeEach(() => {
    fetcher = createFetcher()
    FetchStatusManager.mock.instances[0].startFetch.mockImplementation(() => {
      return {
        continue: true,
      }
    })
    FetchStatusManager.mock.instances[0].startFetchResource.mockImplementation(() => true)
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].finishFetch.mockImplementation(() => {})
    vi.spyOn(FetchStatusManager.mock.instances[0], 'primaryFetchPath', 'get').mockReturnValue('/primary-fetch-path')
    vi.spyOn(fetcher, 'createRequestHeaders')
  })

  afterEach(() => {
    ResourceTypeFromIri.setPathPrefix(undefined)
    vi.clearAllMocks()
  })

  test
    .each([
      { preload: undefined, path: '/some-path', headers: { path: '/primary-fetch-path', preload: undefined } },
      { preload: ['/preload'], path: '/some-path', headers: { path: '/primary-fetch-path', preload: '/preload' } },
      { preload: undefined, path: '/_/routes//', headers: { path: '/primary-fetch-path', preload: preloadHeaders[CwaResourceTypes.ROUTE].join(',') } },
    ])('If I create headers passing preload as \'$preload\' and path as $path the headers should be $headers', async ({
      preload,
      path,
      headers,
    }) => {
      const fetchResourceEvent = {
        path,
        preload,
      }
      await fetcher.fetchResource(fetchResourceEvent)
      expect(fetcher.createRequestHeaders).toReturnWith(headers)
    })

  test('uses depth-aware path when IRI has a known depth and that depth has a path', async () => {
    FetchStatusManager.mock.instances[0].getDepthForIri.mockImplementation((iri: string) => iri === '/some-path' ? 0 : undefined)
    FetchStatusManager.mock.instances[0].getPathForDepth.mockImplementation((depth: number) => depth === 0 ? '/parent-route-path' : undefined)
    await fetcher.fetchResource({ path: '/some-path' })
    expect(fetcher.createRequestHeaders).toReturnWith({ path: '/parent-route-path', preload: undefined })
  })

  test('falls back to primaryFetchPath when getDepthForIri returns undefined', async () => {
    FetchStatusManager.mock.instances[0].getDepthForIri.mockReturnValue(undefined)
    await fetcher.fetchResource({ path: '/some-path' })
    expect(fetcher.createRequestHeaders).toReturnWith({ path: '/primary-fetch-path', preload: undefined })
  })

  test('falls back to primaryFetchPath when getPathForDepth returns undefined for a known depth', async () => {
    FetchStatusManager.mock.instances[0].getDepthForIri.mockReturnValue(0)
    FetchStatusManager.mock.instances[0].getPathForDepth.mockReturnValue(undefined)
    await fetcher.fetchResource({ path: '/some-path' })
    expect(fetcher.createRequestHeaders).toReturnWith({ path: '/primary-fetch-path', preload: undefined })
  })

  test('an API url with no path prefix still resolves the /_/routes/ prefix for the path header', async () => {
    ResourceTypeFromIri.setPathPrefix('/')
    FetchStatusManager.mock.instances[0].getDepthForIri.mockReturnValue(undefined)
    vi.spyOn(FetchStatusManager.mock.instances[0], 'primaryFetchPath', 'get').mockReturnValue('/_/routes//conference')
    await fetcher.fetchResource({ path: '/some-path' })
    expect(fetcher.createRequestHeaders).toReturnWith({ path: '/conference', preload: undefined })
  })

  test('an API url with a path prefix resolves the prefixed /_/routes/ prefix for the path header', async () => {
    ResourceTypeFromIri.setPathPrefix('/_api')
    FetchStatusManager.mock.instances[0].getDepthForIri.mockReturnValue(undefined)
    vi.spyOn(FetchStatusManager.mock.instances[0], 'primaryFetchPath', 'get').mockReturnValue('/_api/_/routes//conference')
    await fetcher.fetchResource({ path: '/some-path' })
    expect(fetcher.createRequestHeaders).toReturnWith({ path: '/conference', preload: undefined })
  })
})

describe('Fetcher -> fetchAssociatedResources', () => {
  let fetcher: Fetcher

  beforeEach(() => {
    fetcher = createFetcher()
    FetchStatusManager.mock.instances[0].startFetch.mockImplementation((obj) => {
      return {
        continue: true,
        token: obj.token || 'new-token',
      }
    })
    vi.spyOn(fetcher, 'fetchManifest').mockImplementation(() => {
      return Promise.resolve()
    })
    vi.spyOn(fetcher, 'fetch').mockImplementation(() => {
      return Promise.resolve()
    })
    FetchStatusManager.mock.instances[0].startFetchResource.mockImplementation(() => true)
    vi.spyOn(fetcher, 'fetchBatch').mockImplementation(() => {})
    vi.spyOn(FetchStatusManager.mock.instances[0], 'primaryFetchPath', 'get').mockReturnValue('/primary-fetch-path')
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  test('If we cannot get a resources type, do not fetch any nested resources', async () => {
    const mockResource: CwaResource = {
      '@id': '/unknown-resource',
      '@type': 'Resource',
      '_metadata': {
        persisted: true,
      },
      'layout': '/_/layouts/layout-resource',
      'componentGroups': ['/_/component_groups/component-group-1', '/_/component_groups/component-group-2'],
    }
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => (mockResource))

    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
      preload: ['/something'],
    }
    await fetcher.fetchResource(fetchResourceEvent)

    expect(fetcher.fetchBatch).not.toHaveBeenCalled()
  })

  test('We can call and return the fetch batch function results, also with the token, if the returned resource has properties either as an array or a string of nested resources', async () => {
    const mockResource: CwaResource = {
      '@id': '/_/pages/page-id',
      '@type': 'Resource',
      '_metadata': {
        persisted: true,
      },
      'layout': '/_/layouts/layout-resource',
      'componentGroups': ['/_/component_groups/component-group-1', '/_/component_groups/component-group-2'],
    }
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => (mockResource))
    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
      preload: ['/something'],
    }
    await fetcher.fetchResource(fetchResourceEvent)

    expect(fetcher.fetchBatch).toHaveBeenCalledTimes(1)
    expect(fetcher.fetchBatch).toHaveBeenCalledWith({
      noSave: false,
      paths: ['/_/layouts/layout-resource',
        '/_/component_groups/component-group-1',
        '/_/component_groups/component-group-2',
      ],
      token: 'any',
    })
  })

  test('If the resource property does not exist, we do continue and do not add anything to the nested resources', async () => {
    const mockResource: CwaResource = {
      '@id': '/_/pages/page-id',
      '@type': 'Resource',
      '_metadata': {
        persisted: true,
      },
      'layout': '/_/layouts/layout-resource',
    }
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => (mockResource))
    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
      preload: ['/something'],
    }
    await fetcher.fetchResource(fetchResourceEvent)

    expect(fetcher.fetchBatch).toHaveBeenCalledTimes(1)
    expect(fetcher.fetchBatch).toHaveBeenCalledWith({
      noSave: false,
      paths: ['/_/layouts/layout-resource'],
      token: 'any',
    })
  })

  test('extracts @id from embedded objects in array properties instead of pushing the raw object', async () => {
    const mockResource: CwaResource = {
      '@id': '/_/layouts/layout-id',
      '@type': 'Resource',
      '_metadata': { persisted: true },
      'componentGroups': [
        { '@id': '/_/component_groups/cg-1', 'location': 'top', 'componentPositions': [] },
        { '@id': '/_/component_groups/cg-2', 'location': 'bottom', 'componentPositions': [] },
      ] as any,
    }
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => mockResource)
    await fetcher.fetchResource({ path: '/new-path', token: 'any' })

    expect(fetcher.fetchBatch).toHaveBeenCalledWith({
      noSave: false,
      paths: ['/_/component_groups/cg-1', '/_/component_groups/cg-2'],
      token: 'any',
    })
  })

  test('fetches parentPage IRI when present on a PAGE resource', async () => {
    const mockResource: CwaResource = {
      '@id': '/_/pages/child-page',
      '@type': 'Resource',
      '_metadata': { persisted: true },
      'parentPage': '/_/pages/parent-page',
    }
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => mockResource)
    await fetcher.fetchResource({ path: '/new-path', token: 'any' })
    expect(fetcher.fetchBatch).toHaveBeenCalledWith({
      noSave: false,
      paths: ['/_/pages/parent-page'],
      token: 'any',
    })
  })

  test('fetches parentPageData IRI when present on a PAGE_DATA resource', async () => {
    const mockResource: CwaResource = {
      '@id': '/page_data/child',
      '@type': 'Resource',
      '_metadata': { persisted: true },
      'page': '/_/pages/child-page',
      'parentPageData': '/page_data/parent',
    }
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => mockResource)
    await fetcher.fetchResource({ path: '/new-path', token: 'any' })
    expect(fetcher.fetchBatch).toHaveBeenCalledWith({
      noSave: false,
      paths: ['/_/pages/child-page', '/page_data/parent'],
      token: 'any',
    })
  })

  test('registers depth of parent resource on each discovered nested IRI when parent depth is known', async () => {
    FetchStatusManager.mock.instances[0].getDepthForIri.mockImplementation((iri: string) => iri === '/_/pages/page-id' ? 0 : undefined)
    const mockResource: CwaResource = {
      '@id': '/_/pages/page-id',
      '@type': 'Resource',
      '_metadata': { persisted: true },
      'layout': '/_/layouts/layout-resource',
      'componentGroups': ['/_/component_groups/cg-1'],
    }
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => mockResource)
    await fetcher.fetchResource({ path: '/_/pages/page-id', token: 'any' })
    expect(FetchStatusManager.mock.instances[0].registerIriDepth).toHaveBeenCalledWith('/_/layouts/layout-resource', 0)
    expect(FetchStatusManager.mock.instances[0].registerIriDepth).toHaveBeenCalledWith('/_/component_groups/cg-1', 0)
  })

  test('does not call registerIriDepth when parent resource has no known depth', async () => {
    FetchStatusManager.mock.instances[0].getDepthForIri.mockReturnValue(undefined)
    const mockResource: CwaResource = {
      '@id': '/_/pages/page-id',
      '@type': 'Resource',
      '_metadata': { persisted: true },
      'layout': '/_/layouts/layout-resource',
    }
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => mockResource)
    await fetcher.fetchResource({ path: '/_/pages/page-id', token: 'any' })
    expect(FetchStatusManager.mock.instances[0].registerIriDepth).not.toHaveBeenCalled()
  })

  test('does not fetch parentPage when field is absent on a PAGE resource', async () => {
    const mockResource: CwaResource = {
      '@id': '/_/pages/page-id',
      '@type': 'Resource',
      '_metadata': { persisted: true },
      'layout': '/_/layouts/layout-resource',
    }
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementationOnce(() => mockResource)
    await fetcher.fetchResource({ path: '/new-path', token: 'any' })
    expect(fetcher.fetchBatch).toHaveBeenCalledWith({
      noSave: false,
      paths: ['/_/layouts/layout-resource'],
      token: 'any',
    })
  })
})

describe('Fetcher -> fetchBatch', () => {
  let fetcher: Fetcher

  beforeEach(() => {
    fetcher = createFetcher()
    vi.spyOn(fetcher, 'fetch').mockImplementation(() => {
      return Promise.resolve()
    })
    FetchStatusManager.mock.instances[0].startFetch.mockImplementation((startEvent) => {
      return {
        continue: true,
        token: startEvent.token,
      }
    })

    FetchStatusManager.mock.instances[0].startFetchResource.mockImplementation(() => false)
    FetchStatusManager.mock.instances[0].getFetchedCurrentResource.mockImplementation(path => ({ path }))
    FetchStatusManager.mock.instances[0].finishFetchResource.mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].finishFetch.mockImplementation(() => {})
    FetchStatusManager.mock.instances[0].isCurrentFetchingToken.mockImplementation(() => true)
    vi.spyOn(FetchStatusManager.mock.instances[0], 'primaryFetchPath', 'get').mockReturnValue('/primary-fetch-path')

    vi.spyOn(fetcher, 'fetch').mockImplementation((event) => {
      if (event.path !== '/my-manifest') {
        return Promise.resolve()
      }
      const response = new Promise((resolve) => {
        setTimeout(() => {
          resolve({
            _data: {
              resource_iris: [
                { iri: '/resolve-resource', children: [] },
                { iri: '/resolve-another-resource', children: [] },
              ],
            },
          })
        }, 1)
      })
      return {
        response,
      }
    })
    vi.spyOn(fetcher, 'fetchBatch')
    vi.spyOn(fetcher, 'fetchResource')
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  test('fetchBatch should return the promise all with the results', async () => {
    const fetchResourceEvent = {
      path: '/new-path',
      token: 'any',
      manifestPath: '/my-manifest',
    }
    await fetcher.fetchResource(fetchResourceEvent)
    fetcher.fetchResource.mockClear()
    expect(fetcher.fetchBatch).not.toHaveBeenCalled()

    await delay(2)
    expect(fetcher.fetchBatch).toHaveBeenCalledTimes(1)
    expect(fetcher.fetchBatch).toHaveBeenCalledWith({ paths: ['/resolve-resource', '/resolve-another-resource'], token: 'any' })
    expect(fetcher.fetchResource).toHaveBeenCalledWith({
      path: '/resolve-resource',
      token: 'any',
    })
    expect(fetcher.fetchResource).toHaveBeenCalledWith({
      path: '/resolve-another-resource',
      token: 'any',
    })
    expect(fetcher.fetchResource).toHaveBeenCalledTimes(2)

    expect(await fetcher.fetchBatch.mock.results[0].value).toStrictEqual([
      {
        path: '/resolve-resource',
      },
      {
        path: '/resolve-another-resource',
      },
    ])
  })
})
