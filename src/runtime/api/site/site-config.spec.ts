// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi, beforeEach } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import SiteConfig from '#cwa/api/site/site-config'
import CwaFetch from '#cwa/api/fetcher/cwa-fetch'
import { createPinia, setActivePinia } from 'pinia'
import { SiteConfigStore } from '#cwa/storage/stores/site-config/site-config-store'
import { defaultSiteConfig } from '#cwa/build-shared/site-config'

const mockUpdateSiteConfig = vi.hoisted(() => vi.fn())
mockNuxtImport('updateSiteConfig', () => mockUpdateSiteConfig)

const warmModule = vi.hoisted(() => ({ loads: 0 }))
const saveModule = vi.hoisted(() => ({ loads: 0 }))
vi.mock('#cwa/api/site/site-config-save', async (importOriginal) => {
  saveModule.loads++
  return await importOriginal()
})
vi.mock('#cwa/api/site/page-cache-warm', async (importOriginal) => {
  warmModule.loads++
  return await importOriginal()
})

function buildSiteConfig(opts: {
  serverConfig?: Record<string, any> | null
  getConfig?: Record<string, any>
  userConfig?: Record<string, any>
  fetchResponse?: any
  cwaFetch?: CwaFetch
} = {}) {
  const mockPatch = vi.fn((patch: Record<string, any>) => {
    Object.assign(mockStore, patch, patch.config ? { getConfig: patch.config } : {})
  })
  const mockStore: any = {
    $patch: mockPatch,
    isLoading: false,
    serverConfig: opts.serverConfig ?? null,
    getConfig: opts.getConfig ?? {},
  }
  const mockFetch = vi.fn().mockResolvedValue(opts.fetchResponse ?? {})
  const mockGetRequestOptions = vi.fn().mockReturnValue({ method: 'POST', headers: {} })
  const mockCwaFetch: any = {
    fetch: mockFetch,
    getRequestOptions: mockGetRequestOptions,
  }
  const mockStoreDefinition: any = {
    useStore: vi.fn().mockReturnValue(mockStore),
  }

  const siteConfig = new SiteConfig(opts.cwaFetch ?? mockCwaFetch, mockStoreDefinition, opts.userConfig ?? {})

  return { siteConfig, mockStore, mockPatch, mockFetch, mockGetRequestOptions }
}

describe('SiteConfig', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('loadConfig', () => {
    test('sets isLoading true before fetch, false after', async () => {
      const { siteConfig, mockPatch } = buildSiteConfig()
      await siteConfig.loadConfig()
      expect(mockPatch).toHaveBeenNthCalledWith(1, { isLoading: true })
      expect(mockPatch).toHaveBeenLastCalledWith(expect.objectContaining({ isLoading: false }))
    })

    test('stops loading and rethrows when the API cannot be reached', async () => {
      const { siteConfig, mockPatch, mockFetch } = buildSiteConfig()
      mockFetch.mockRejectedValueOnce(new Error('fetch failed'))

      await expect(siteConfig.loadConfig()).rejects.toThrow('fetch failed')
      expect(mockPatch).toHaveBeenLastCalledWith({ isLoading: false })
    })

    test('sends the browser\'s cookies, so the settings load on a site that refuses requests without its own cookie', async () => {
      const browserFetch = vi.fn(async (_request: RequestInfo | URL, _init?: RequestInit) => Response.json({ member: [{ key: 'siteName', value: 'Private demo' }] }))
      vi.stubGlobal('fetch', browserFetch)
      const { siteConfig } = buildSiteConfig({ cwaFetch: new CwaFetch('https://demo.example/_api') })

      expect((await siteConfig.loadConfig()).siteName).toBe('Private demo')
      expect(browserFetch).toHaveBeenCalledOnce()
      const [request, init] = browserFetch.mock.calls[0]!
      expect(String(request)).toBe('https://demo.example/_api/_/site_config_parameters')
      expect(init?.credentials).toBe('include')
    })

    test('patches store with resolved config', async () => {
      const { siteConfig, mockPatch } = buildSiteConfig({
        fetchResponse: {
          '@id': '/site_config',
          'member': [
            { key: 'siteName', value: 'Test Site' },
          ],
        },
        userConfig: { siteName: 'User Name' },
      })
      await siteConfig.loadConfig()
      expect(mockPatch).toHaveBeenLastCalledWith(
        expect.objectContaining({
          config: expect.objectContaining({ siteName: 'Test Site' }),
        }),
      )
    })

    test('returns resolved config', async () => {
      const { siteConfig } = buildSiteConfig()
      const result = await siteConfig.loadConfig()
      expect(result).toBeDefined()
      expect(typeof result).toBe('object')
    })
  })

  describe('saveConfig (#461)', () => {
    function echo(mockFetch: ReturnType<typeof vi.fn>, refuse: Record<string, unknown> = {}) {
      mockFetch.mockImplementation(async (_path: string, { body }: any) => {
        if (body.key in refuse) {
          throw refuse[body.key]
        }
        return { key: body.key, value: body.value }
      })
    }

    test('the save code is only loaded when a save starts, so visitors never download it (#382)', async () => {
      const { siteConfig, mockFetch } = buildSiteConfig({ serverConfig: { siteName: 'Old' } })
      echo(mockFetch)
      expect(saveModule.loads).toBe(0)
      await siteConfig.saveConfig({ siteName: 'New' })
      expect(saveModule.loads).toBe(1)
    })

    test('a key that was never stored is created with a POST, and one already stored is changed with a PATCH', async () => {
      const { siteConfig, mockFetch, mockGetRequestOptions } = buildSiteConfig({ serverConfig: { siteName: 'Old' } })
      echo(mockFetch)
      await siteConfig.saveConfig({ siteName: 'New', robotsText: 'User-agent: *' })
      expect(mockGetRequestOptions.mock.calls).toEqual([['PATCH'], ['POST']])
      expect(mockFetch.mock.calls.map(([path]) => path)).toEqual(['/_/site_config_parameters/siteName', '/_/site_config_parameters'])
    })

    test('a boolean is sent as a JSON string', async () => {
      const { siteConfig, mockFetch } = buildSiteConfig({ serverConfig: { indexable: true } })
      echo(mockFetch)
      await siteConfig.saveConfig({ indexable: false })
      expect(mockFetch).toHaveBeenCalledWith('/_/site_config_parameters/indexable', expect.objectContaining({ body: { key: 'indexable', value: 'false' } }))
    })

    test('a key equal to the stored one is not sent', async () => {
      const { siteConfig, mockFetch } = buildSiteConfig({ serverConfig: { siteName: 'Same' } })
      await expect(siteConfig.saveConfig({ siteName: 'Same' })).resolves.toEqual([])
      expect(mockFetch).not.toHaveBeenCalled()
    })

    test('stores exactly what the API holds, with no defaults, and resolves the config from the app\'s options over it', async () => {
      const { siteConfig, mockFetch, mockPatch } = buildSiteConfig({ serverConfig: { siteName: 'Old' }, userConfig: { canonicalUrl: 'https://app.example' } })
      echo(mockFetch)

      await expect(siteConfig.saveConfig({ siteName: 'New', indexable: false })).resolves.toEqual([])

      expect(mockPatch).toHaveBeenLastCalledWith({
        serverConfig: { siteName: 'New', indexable: false },
        config: { ...defaultSiteConfig, canonicalUrl: 'https://app.example', siteName: 'New', indexable: false },
      })
      expect(mockUpdateSiteConfig).toHaveBeenCalledWith({ name: 'New', indexable: false, url: 'https://app.example' })
    })

    test('a key that fails is named with its error, the keys that saved are stored, and the failed one is still unstored', async () => {
      const refused = Object.assign(new Error('422'), { statusCode: 422 })
      const { siteConfig, mockFetch, mockPatch } = buildSiteConfig({ serverConfig: { siteName: 'Old' } })
      echo(mockFetch, { canonicalUrl: refused })

      await expect(siteConfig.saveConfig({ siteName: 'New', canonicalUrl: 'https://kitchens.example' })).resolves.toEqual([{ key: 'canonicalUrl', error: refused }])

      expect(mockPatch).toHaveBeenLastCalledWith(expect.objectContaining({ serverConfig: { siteName: 'New' } }))
    })

    test('a first POST that fails is retried as a POST, never a PATCH to a key that does not exist', async () => {
      const { siteConfig, mockFetch, mockGetRequestOptions } = buildSiteConfig({ serverConfig: { siteName: 'Old' } })
      echo(mockFetch, { canonicalUrl: Object.assign(new Error('500'), { statusCode: 500 }) })
      await siteConfig.saveConfig({ siteName: 'New', canonicalUrl: 'https://kitchens.example' })
      mockGetRequestOptions.mockClear()
      echo(mockFetch)

      await expect(siteConfig.saveConfig({ canonicalUrl: 'https://kitchens.example' })).resolves.toEqual([])

      expect(mockGetRequestOptions).toHaveBeenCalledWith('POST')
      expect(mockGetRequestOptions).not.toHaveBeenCalledWith('PATCH')
    })

    test('clearing a stored value stores it empty, and the config falls back to the app\'s option or the default', async () => {
      const { siteConfig, mockFetch, mockPatch } = buildSiteConfig({ serverConfig: { siteName: 'Kitchens', robotsText: 'User-agent: *' } })
      echo(mockFetch)

      await siteConfig.saveConfig({ siteName: '', robotsText: '' })

      expect(mockPatch).toHaveBeenLastCalledWith({
        serverConfig: { siteName: '', robotsText: '' },
        config: defaultSiteConfig,
      })
    })

    test('a null removes a stored key with a DELETE, so the API\'s own default applies again, and it leaves the stored config', async () => {
      const { siteConfig, mockFetch, mockGetRequestOptions, mockPatch } = buildSiteConfig({ serverConfig: { siteName: 'Kitchens', idleTimeoutMinutes: '15' } })
      mockGetRequestOptions.mockImplementation((method: string) => ({ method, headers: {} }))
      mockFetch.mockResolvedValue(undefined)

      await expect(siteConfig.saveConfig({ idleTimeoutMinutes: null })).resolves.toEqual([])

      expect(mockFetch.mock.calls).toEqual([['/_/site_config_parameters/idleTimeoutMinutes', { method: 'DELETE', headers: {} }]])
      expect(mockPatch).toHaveBeenLastCalledWith({ serverConfig: { siteName: 'Kitchens' }, config: { ...defaultSiteConfig, siteName: 'Kitchens' } })
    })

    test('a null for a key that was never stored sends nothing', async () => {
      const { siteConfig, mockFetch } = buildSiteConfig({ serverConfig: { siteName: 'Kitchens' } })
      await expect(siteConfig.saveConfig({ idleTimeoutMinutes: null })).resolves.toEqual([])
      expect(mockFetch).not.toHaveBeenCalled()
    })

    test('a removal that fails is named with its error, and the key stays stored', async () => {
      const refused = Object.assign(new Error('403'), { statusCode: 403 })
      const { siteConfig, mockFetch, mockPatch } = buildSiteConfig({ serverConfig: { idleTimeoutMinutes: '15' } })
      mockFetch.mockRejectedValue(refused)
      await expect(siteConfig.saveConfig({ idleTimeoutMinutes: null })).resolves.toEqual([{ key: 'idleTimeoutMinutes', error: refused }])
      expect(mockPatch).not.toHaveBeenCalled()
    })

    test('nothing is stored or announced when every key fails', async () => {
      const { siteConfig, mockFetch, mockPatch } = buildSiteConfig({ serverConfig: { siteName: 'Old' } })
      echo(mockFetch, { siteName: new Error('offline') })

      await siteConfig.saveConfig({ siteName: 'New' })

      expect(mockPatch).not.toHaveBeenCalled()
      expect(mockUpdateSiteConfig).not.toHaveBeenCalled()
    })
  })

  describe('what a server render sends to the browser', () => {
    const stored = { siteName: 'Kitchens', fallbackTitle: false, concatTitle: false, sitemapXml: '<urlset/>', robotsText: 'User-agent: *', canonicalUrl: 'https://kitchens.example', maintenanceModeEnabled: true }
    const fetchResponse = { '@id': '/site_config', 'member': Object.entries(stored).map(([key, value]) => ({ key, value: String(value) })) }

    function realStore() {
      const pinia = createPinia()
      setActivePinia(pinia)
      const fetch = vi.fn().mockResolvedValue(fetchResponse)
      const cwaFetch = { fetch, getRequestOptions: (method: string) => ({ method }) }
      return { pinia, fetch, siteConfig: new SiteConfig(cwaFetch as never, new SiteConfigStore('render'), {}) }
    }

    test.each([
      ['already loaded for the request', { cwaSiteConfig: { ...defaultSiteConfig, ...stored } }, 0],
      ['fetched because the request has none', { other: true }, 1],
      ['fetched because there is no request', undefined, 1],
    ])('is only what pages read, with the config %s', async (_, context, requests) => {
      const { pinia, fetch, siteConfig } = realStore()
      await siteConfig.loadRenderConfig(context)

      expect(fetch).toHaveBeenCalledTimes(requests)
      expect(JSON.parse(JSON.stringify(pinia.state.value))).toEqual({
        'render.siteConfig': { isLoading: false, config: { siteName: 'Kitchens', fallbackTitle: false, concatTitle: false } },
      })
    })

    test('a setting that was not sent is undefined, never its default, until the whole config is loaded', async () => {
      const { siteConfig } = realStore()
      await siteConfig.loadRenderConfig()
      expect(siteConfig.config).toEqual({ siteName: 'Kitchens', fallbackTitle: false, concatTitle: false })

      await siteConfig.loadConfig()
      expect(siteConfig.config).toEqual({ ...defaultSiteConfig, ...stored })
    })

    test('a save before loadConfig reads what is stored first, so a stored key is changed, a new one created and an equal one not sent', async () => {
      const { fetch, siteConfig } = realStore()
      await siteConfig.loadRenderConfig()
      fetch.mockReset().mockImplementation(async (_path: string, options?: any) => options?.body ?? fetchResponse)

      await expect(siteConfig.saveConfig({ siteName: 'Kitchens', robotsText: 'User-agent: x', indexable: false })).resolves.toEqual([])

      expect(fetch.mock.calls.map(([path, options]) => [path, options?.method])).toEqual([
        ['/_/site_config_parameters', undefined],
        ['/_/site_config_parameters/robotsText', 'PATCH'],
        ['/_/site_config_parameters', 'POST'],
      ])

      fetch.mockClear()
      await siteConfig.saveConfig({ robotsText: 'User-agent: y' })
      expect(fetch).toHaveBeenCalledExactlyOnceWith('/_/site_config_parameters/robotsText', expect.objectContaining({ method: 'PATCH' }))
    })

    test('when what is stored cannot be read, every key fails with that error and nothing is sent', async () => {
      const { fetch, siteConfig } = realStore()
      await siteConfig.loadRenderConfig()
      const offline = new Error('offline')
      fetch.mockReset().mockRejectedValue(offline)

      await expect(siteConfig.saveConfig({ siteName: 'New', robotsText: '' })).resolves.toEqual([{ key: 'siteName', error: offline }, { key: 'robotsText', error: offline }])
      expect(fetch).toHaveBeenCalledOnce()
    })
  })

  describe('isLoading getter', () => {
    test('returns store isLoading', () => {
      const { siteConfig, mockStore } = buildSiteConfig()
      mockStore.isLoading = true
      expect(siteConfig.isLoading).toBe(true)
    })
  })

  describe('savedSiteConfig getter', () => {
    test('returns store serverConfig', () => {
      const { siteConfig } = buildSiteConfig({ serverConfig: { siteName: 'My Site' } })
      expect(siteConfig.savedSiteConfig).toEqual({ siteName: 'My Site' })
    })
  })

  describe('warmPageCache', () => {
    test('the stream reader is only loaded when a warm is started, so visitors never download it (#382)', () => {
      buildSiteConfig()
      expect(warmModule.loads).toBe(0)
    })

    test('POSTs to the warm route as a stream and resolves with its summary', async () => {
      const { siteConfig, mockFetch } = buildSiteConfig()
      const encoder = new TextEncoder()
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('{"type":"start","total":1}\n{"type":"page","path":"/","status":200,"completed":1,"total":1}\n{"type":"done","total":1,"warmed":1,"failed":[]}\n'))
          controller.close()
        },
      })
      const mockGlobalFetch = vi.fn().mockResolvedValue(stream)
      vi.stubGlobal('$fetch', mockGlobalFetch)
      const onProgress = vi.fn()

      try {
        await expect(siteConfig.warmPageCache(onProgress)).resolves.toEqual({ total: 1, warmed: 1, failed: [] })
      }
      finally {
        vi.unstubAllGlobals()
      }

      expect(mockGlobalFetch).toHaveBeenCalledWith('/_cwa/page-cache/warm', { method: 'POST', responseType: 'stream' })
      expect(onProgress).toHaveBeenLastCalledWith({ completed: 1, total: 1 })
      expect(mockFetch).not.toHaveBeenCalled()
      expect(warmModule.loads).toBe(1)
    })
  })

  describe('purgePageCache', () => {
    test('POSTs to the rendered HTML purge operation', async () => {
      const { siteConfig, mockFetch, mockGetRequestOptions } = buildSiteConfig()
      await siteConfig.purgePageCache()
      expect(mockGetRequestOptions).toHaveBeenCalledWith('POST')
      expect(mockFetch).toHaveBeenCalledTimes(1)
      expect(mockFetch).toHaveBeenCalledWith('/_/rendered_html/purge', { method: 'POST', headers: {} })
      expect(mockFetch.mock.calls[0]![1]).not.toHaveProperty('body')
    })

    test('rejects with the fetch error', async () => {
      const { siteConfig, mockFetch } = buildSiteConfig()
      const error = Object.assign(new Error('Forbidden'), { statusCode: 403 })
      mockFetch.mockRejectedValueOnce(error)
      await expect(siteConfig.purgePageCache()).rejects.toBe(error)
    })
  })

  describe('purgeHttpCache', () => {
    test('purgeHttpCache posts { all: true } to /_/http_cache/purge', async () => {
      const { siteConfig, mockFetch, mockGetRequestOptions } = buildSiteConfig()
      await siteConfig.purgeHttpCache({ all: true })
      expect(mockGetRequestOptions).toHaveBeenCalledWith('POST')
      expect(mockFetch).toHaveBeenCalledTimes(1)
      expect(mockFetch).toHaveBeenCalledWith('/_/http_cache/purge', { method: 'POST', headers: {}, body: { all: true } })
    })

    test('rejects with the fetch error', async () => {
      const { siteConfig, mockFetch } = buildSiteConfig()
      const error = Object.assign(new Error('Not Implemented'), { statusCode: 501 })
      mockFetch.mockRejectedValueOnce(error)
      await expect(siteConfig.purgeHttpCache({ all: true })).rejects.toBe(error)
    })
  })

  describe('purgeHttpCache (#484)', () => {
    test('purgeHttpCache posts its paths and tags to /_/http_cache/purge', async () => {
      const { siteConfig, mockFetch } = buildSiteConfig()
      await siteConfig.purgeHttpCache({ paths: ['/about'], tags: ['/_/routes//about', 'manifest:/_/pages/about'] })
      expect(mockFetch).toHaveBeenCalledTimes(1)
      expect(mockFetch).toHaveBeenCalledWith('/_/http_cache/purge', {
        method: 'POST',
        headers: {},
        body: { paths: ['/about'], tags: ['/_/routes//about', 'manifest:/_/pages/about'] },
      })
    })
  })
})
