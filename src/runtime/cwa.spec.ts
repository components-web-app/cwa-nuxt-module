// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi, beforeEach } from 'vitest'
import { createHooks } from 'hookable'
import { ref, watch } from 'vue'
import { flushPromises } from '@vue/test-utils'
import type { CwaModuleOptions } from '#cwa/types'
import type { Router } from 'vue-router'
import Cwa from './cwa'
import { Storage } from './storage/storage'
import ApiDocumentation from './api/api-documentation'
import Mercure from './api/mercure/mercure'
import Fetcher from './api/fetcher/fetcher'
import CwaFetch from './api/fetcher/cwa-fetch'
import FetchStatusManager from './api/fetcher/fetch-status-manager'
import { ResourcesManager } from './resources/resources-manager'
import { Resources } from './resources/resources'
import * as processComposables from './utils/process'
import Admin from './admin/admin'
import NavigationGuard from './admin/navigation-guard'
import { ComponentGroupReorders } from './admin/reorder/component-group-reorder'
import Auth from './api/auth/auth'
import SiteConfig from '#cwa/api/site/site-config'
import OrphanedResources from '#cwa/api/reports/orphaned-resources'
import { UNSET_API_URL } from '#cwa/api/api-url'
import { watchRealtime } from './admin/realtime/realtime-start'
import * as nuxtApp from '#app/nuxt'

vi.mock('#app/composables/cookie.js', () => {
  return {
    useCookie: vi.fn((...args) => ([...args])),
  }
})

vi.mock('./storage/storage', () => {
  return {
    Storage: vi.fn(function () {
      return {
        addUniquePromise: vi.fn(),
        stores: {
          apiDocumentation: {
            useStore: vi.fn(),
          },
          resources: {
            useStore: vi.fn(),
          },
          fetcher: {
            useStore: vi.fn(),
          },
          mercure: {
            useStore: vi.fn(),
          },
          admin: {
            useStore: vi.fn(),
          },
          auth: {
            useStore: vi.fn(),
          },
          error: {
            useStore: vi.fn(),
          },
          siteConfig: {
            useStore: vi.fn(),
          },
        },
      }
    }),
  }
})

vi.mock('./api/fetcher/fetcher', function () {
  return {
    default: vi.fn(function () {
      return {
        fetch: vi.fn(),
        fetchResource: vi.fn(),
        fetchRoute: vi.fn(),
      }
    }),
  }
})

vi.mock('./admin/realtime/realtime-start', () => ({ watchRealtime: vi.fn() }))

vi.mock('./api/mercure/mercure', function () {
  const MercureInstance = vi.fn(function () {
    return {
      name: 'MERCURE',
      setFetcher: vi.fn(),
      setRequestCount: vi.fn(),
    }
  })

  return {
    default: MercureInstance,
  }
})

vi.mock('./api/api-documentation', function () {
  const getApiDocumentation = vi.fn((refresh = false) => {
    return 'refresh:' + refresh
  })
  const getComponentMetadata = vi.fn()

  return {
    default: vi.fn(function () {
      return {
        getApiDocumentation,
        getComponentMetadata,
      }
    }),
  }
})

vi.mock('#cwa/api/site/site-config', function () {
  return {
    default: vi.fn(function () {
      return {
        config: { theme: 'default' },
      }
    }),
  }
})
vi.mock('./api/fetcher/cwa-fetch')
vi.mock('./api/fetcher/fetch-status-manager', function () {
  return {
    default: vi.fn(function () {
      return {
        clearPrimaryFetch: vi.fn(),
        onIncompleteRender: vi.fn(),
      }
    }),
  }
})
vi.mock('./resources/resources-manager', function () {
  return {
    ResourcesManager: vi.fn(function () {
      return {
        requestCount: 999,
      }
    }),
  }
})
vi.mock('./resources/resources')
vi.mock('./api/auth/auth', function () {
  return {
    default: vi.fn(function () {
      return {
        signedIn: 'am-i-signed-in?',
      }
    }),
  }
})
vi.mock('./api/forms')
vi.mock('#cwa/api/reports/orphaned-resources')
vi.mock('./admin/admin', function () {
  return {
    default: vi.fn(function () {
      return {
        resourceManager: 'resourceManagerMockAsString',
      }
    }),
  }
})
vi.mock('./admin/reorder/component-group-reorder')
vi.mock('./admin/navigation-guard', function () {
  return {
    default: vi.fn(function () {
      return {
        adminNavigationGuardFn: vi.fn(),
      }
    }),
  }
})

const storeName = 'dummystore'
const $router = vi.fn()
const requestNuxtApp = { name: 'REQUEST_NUXT_APP', vueApp: { name: 'REQUEST_VUE_APP', onUnmount: vi.fn() }, payload: {} }

type CwaTestOptions = CwaModuleOptions & {
  apiUrl?: string
  apiUrlBrowser?: string
  privateApiUrl?: string
}

let privateConfigReads = 0

function createCwa(opts: CwaTestOptions = { storeName }) {
  vi.spyOn(nuxtApp, 'useNuxtApp').mockReturnValue(requestNuxtApp as never)
  vi.spyOn(nuxtApp, 'useRuntimeConfig').mockImplementation(() => {
    const runtimeConfig = {
      public: {
        cwa: {
          apiUrlBrowser: opts.apiUrlBrowser,
          apiUrl: opts.apiUrl,
        },
      },
    }
    Object.defineProperty(runtimeConfig, 'cwa', {
      enumerable: true,
      get() {
        privateConfigReads++
        return opts.privateApiUrl === undefined ? undefined : { apiUrl: opts.privateApiUrl }
      },
    })
    return runtimeConfig as never
  })
  return new Cwa($router as Router, {
    storeName,
    ...opts,
  }, {
    version: 'abc',
    name: 'named',
  })
}

describe('$cwa.apiUrl tests', () => {
  beforeEach(() => {
    privateConfigReads = 0
  })

  describe('client-side requests', () => {
    beforeEach(() => {
      vi.spyOn(processComposables, 'useProcess').mockImplementation(() => ({ isClient: true, isServer: false }))
    })

    test('uses a host that can never be registered when nothing is configured', () => {
      expect(new URL(createCwa({ storeName }).apiUrl).hostname.endsWith('.invalid')).toBe(true)
    })

    test('prefers the browser URL', () => {
      expect(createCwa({ storeName, apiUrl: 'https://api-url', apiUrlBrowser: 'https://api-url-browser' }).apiUrl)
        .toBe('https://api-url-browser')
    })

    test('falls back to the deprecated public URL', () => {
      expect(createCwa({ storeName, apiUrl: 'https://api-url' }).apiUrl).toBe('https://api-url')
    })

    test('never reads the private runtime config, which the client proxy reports as an unknown key', () => {
      createCwa({ storeName, privateApiUrl: 'https://private-api-url', apiUrlBrowser: 'https://api-url-browser' })
      expect(privateConfigReads).toBe(0)
    })
  })

  describe('server-side requests', () => {
    beforeEach(() => {
      vi.spyOn(processComposables, 'useProcess').mockImplementation(() => ({ isClient: false, isServer: true }))
    })

    test('uses a host that can never be registered when nothing is configured', () => {
      expect(new URL(createCwa({ storeName }).apiUrl).hostname.endsWith('.invalid')).toBe(true)
    })

    test('prefers the private URL, which is never published to the browser', () => {
      expect(createCwa({
        storeName,
        privateApiUrl: 'https://private-api-url',
        apiUrl: 'https://api-url',
        apiUrlBrowser: 'https://api-url-browser',
      }).apiUrl).toBe('https://private-api-url')
    })

    test('falls back to the deprecated public URL', () => {
      expect(createCwa({ storeName, apiUrl: 'https://api-url', apiUrlBrowser: 'https://api-url-browser' }).apiUrl)
        .toBe('https://api-url')
    })

    test('falls back to the browser URL', () => {
      expect(createCwa({ storeName, apiUrlBrowser: 'https://api-url-browser' }).apiUrl).toBe('https://api-url-browser')
    })
  })
})

describe('Cwa class test', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('Storage class is setup', () => {
    createCwa({ storeName })
    expect(Storage).toBeCalledWith(storeName)
  })

  test('ApiDocumentation is setup and proxy method works', async () => {
    const $cwa = createCwa({ storeName })
    const stores = Storage.mock.results[0].value.stores
    expect(ApiDocumentation).toBeCalledWith(CwaFetch.mock.results[0].value, stores.apiDocumentation)

    expect(await $cwa.getApiDocumentation(true)).toBe('refresh:true')
    expect(await $cwa.getApiDocumentation(false)).toBe('refresh:false')
    expect(await $cwa.getApiDocumentation()).toBe('refresh:false')
    expect(ApiDocumentation.mock.results[0].value.getApiDocumentation).toBeCalledTimes(3)
  })

  test('CwaFetch created to provide a fetch instance with defaults', () => {
    createCwa({ storeName })
    expect(CwaFetch).toBeCalledWith(UNSET_API_URL, expect.any(Object))
  })

  test('FetchStatusManager is initialised', () => {
    createCwa({ storeName })
    const stores = Storage.mock.results[0].value.stores
    expect(FetchStatusManager).toBeCalledWith(stores.fetcher, Mercure.mock.results[0].value, ApiDocumentation.mock.results[0].value, stores.resources, undefined, requestNuxtApp)
    expect(nuxtApp.useNuxtApp).toHaveBeenCalled()
  })

  test.each([
    { isServer: true },
    { isServer: false },
  ])('Fetcher is initialised and told whether it runs on the server ($isServer)', ({ isServer }) => {
    vi.spyOn(processComposables, 'useProcess').mockImplementation(() => ({ isClient: !isServer, isServer }))
    createCwa({ storeName })
    const stores = Storage.mock.results[0].value.stores
    expect(Fetcher).toBeCalledWith(CwaFetch.mock.results[0].value, FetchStatusManager.mock.results[0].value, $router, stores.resources, isServer, expect.any(Function))
  })

  test.each([
    { navigationDisabled: true, visitPath: undefined, follows: false },
    { navigationDisabled: false, visitPath: undefined, follows: true },
    { navigationDisabled: true, visitPath: '/old', follows: true },
    { navigationDisabled: true, visitPath: '/elsewhere', follows: false },
  ])('the fetcher and the route middleware follow a route redirect only when navigation is enabled or the editor chose Visit for that route (navigationDisabled: $navigationDisabled, visitPath: $visitPath)', ({ navigationDisabled, visitPath, follows }) => {
    const $cwa = createCwa({ storeName })
    Object.defineProperty($cwa.adminNavGuard, 'navigationDisabled', { value: navigationDisabled })
    $cwa.admin.visitPath = visitPath
    const route = { '@id': '/_/routes//old', 'path': '/old', 'redirectPath': '/new' }
    const followsRedirects = Fetcher.mock.calls[0][5]
    expect(followsRedirects(route)).toBe(follows)
    expect($cwa.followsRedirect(route)).toBe(follows)
  })

  test('the services filled for one Cwa are disposed of, with their watchers, when its Vue app unmounts', () => {
    const $cwa = createCwa({ storeName })
    const source = ref(0)
    const seen: number[] = []
    const first = $cwa.services.get('sitePath', () => {
      watch(source, value => seen.push(value), { flush: 'sync' })
      return { path: '/first' }
    })

    const unmounted = requestNuxtApp.vueApp.onUnmount.mock.calls.at(-1)![0] as () => void
    unmounted()
    source.value = 1

    expect(seen).toEqual([])
    expect($cwa.services.get('sitePath', () => ({ path: '/' }))).not.toBe(first)
  })

  test('Resources is initialised and accessible', () => {
    const $cwa = createCwa({ storeName })
    const stores = Storage.mock.results[0].value.stores
    expect(Resources).toBeCalledWith(stores.resources, stores.fetcher)
    expect($cwa.resources).toBe(Resources.mock.results[0].value)
  })

  test('ResourcesManager is initialised and accessible', () => {
    const $cwa = createCwa({ storeName })
    const stores = Storage.mock.results[0].value.stores
    expect(ResourcesManager).toBeCalledWith(CwaFetch.mock.results[0].value, stores.resources, FetchStatusManager.mock.results[0].value, stores.error, Fetcher.mock.results[0].value, Admin.mock.results[0].value, Resources.mock.results[0].value, requestNuxtApp.vueApp)
    expect($cwa.resourcesManager).toBe(ResourcesManager.mock.results[0].value)
  })

  test('Mercure instance created and accessible', () => {
    const $cwa = createCwa({ storeName })
    const stores = Storage.mock.results[0].value.stores
    expect(Mercure).toBeCalledWith(stores.mercure, stores.resources, stores.fetcher, requestNuxtApp, $cwa.events)
    expect(Mercure.mock.results[0].value.setFetcher).toBeCalledWith(Fetcher.mock.results[0].value)
    expect(Mercure.mock.results[0].value.setRequestCount).toBeCalledWith(ResourcesManager.mock.results[0].value.requestCount)
  })

  test('Auth is initialised and accessible', () => {
    const $cwa = createCwa({ storeName })
    const stores = Storage.mock.results[0].value.stores

    expect(Auth).toBeCalledWith(
      CwaFetch.mock.results[0].value,
      Mercure.mock.results[0].value,
      Fetcher.mock.results[0].value,
      Admin.mock.results[0].value,
      ApiDocumentation.mock.results[0].value,
      stores.auth,
      stores.resources,
      stores.fetcher,
      ['cwa_auth', { sameSite: 'strict' }],
      expect.any(Function),
      $cwa.events,
    )
    expect($cwa.auth).toBe(Auth.mock.results[0].value)
  })

  test('Auth settles every waiting save through the resources manager before signing out', async () => {
    createCwa({ storeName })
    const settleEverything = vi.fn(() => Promise.resolve())
    ResourcesManager.mock.results[0].value.settleEverything = settleEverything
    await Auth.mock.calls[0][9]()
    expect(settleEverything).toHaveBeenCalledOnce()
  })

  test('Admin is initialised and accessible', () => {
    const $cwa = createCwa({ storeName })
    const stores = Storage.mock.results[0].value.stores
    expect(Admin).toBeCalledWith(stores.admin, stores.resources, Resources.mock.results[0].value, requestNuxtApp.vueApp, $cwa.events)
    expect($cwa.admin).toBe(Admin.mock.results[0].value)
  })

  test('one component group reorder registry is held per Cwa instance', () => {
    const $cwa = createCwa({ storeName })
    expect(ComponentGroupReorders).toBeCalledWith(Admin.mock.results[0].value, Resources.mock.results[0].value, ResourcesManager.mock.results[0].value)
    expect($cwa.componentGroupReorders).toBe(vi.mocked(ComponentGroupReorders).mock.instances[0])
  })

  test('Admin navigation guard is initialised', () => {
    const $cwa = createCwa({ storeName })
    const stores = Storage.mock.results[0].value.stores
    expect(NavigationGuard).toBeCalledWith($router, stores.admin, requestNuxtApp.payload)
    expect($cwa.adminNavGuard).toBe(NavigationGuard.mock.results[0].value)
    expect($cwa.adminNavigationGuardFn).toBe(NavigationGuard.mock.results[0].value.adminNavigationGuardFn)
  })

  test('SiteConfig is initialised', () => {
    createCwa({ storeName })
    const stores = Storage.mock.results[0].value.stores
    expect(SiteConfig).toBeCalledWith(CwaFetch.mock.results[0].value, stores.siteConfig, undefined)
  })

  test('OrphanedResources is initialised with the shared fetch', () => {
    const $cwa = createCwa({ storeName })
    expect(OrphanedResources).toBeCalledWith(CwaFetch.mock.results[0].value)
    expect($cwa.orphanedResources).toBe(OrphanedResources.mock.instances[0])
  })
})

describe('Cwa delegation methods and getters', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('fetch delegates to fetcher.fetch', () => {
    const $cwa = createCwa({ storeName })
    const fetcherInstance = Fetcher.mock.results[0].value
    const mockEvent = { path: '/test' }
    $cwa.fetch(mockEvent as any)
    expect(fetcherInstance.fetch).toHaveBeenCalledWith(mockEvent)
  })

  describe('initClientSide', () => {
    afterEach(() => {
      vi.useRealTimers()
      Object.assign(requestNuxtApp, { isHydrating: undefined, hooks: undefined })
    })

    function firstLoad({ signedIn, isHydrating = true }: { signedIn: boolean, isHydrating?: boolean }) {
      const hooks = createHooks()
      Object.assign(requestNuxtApp, { isHydrating, hooks })
      const $cwa = createCwa({ storeName })
      let answer!: () => void
      const me = new Promise<void>((resolve) => {
        answer = resolve
      })
      const auth = Object.assign(vi.mocked(Auth).mock.results[0]!.value, { signedIn: ref(signedIn), init: vi.fn(() => me) })
      const mercure = Object.assign(vi.mocked(Mercure).mock.results[0]!.value, { init: vi.fn(() => new Promise(() => {})) })
      const settled = vi.fn()
      return {
        $cwa,
        answer,
        auth,
        mercure,
        settled,
        start: () => $cwa.initClientSide().then(settled),
        hydrated: () => hooks.callHook('app:suspense:resolve' as never),
      }
    }

    test('someone signed in is waited for, then Mercure starts, without waiting for its client to load (#382)', async () => {
      const { start, settled, answer, mercure } = firstLoad({ signedIn: true })
      const started = start()
      await flushPromises()
      expect(settled).not.toHaveBeenCalled()
      expect(mercure.init).not.toHaveBeenCalled()
      answer()
      await started
      expect(mercure.init).toHaveBeenCalledOnce()
    })

    test('after 3 seconds the page goes on, the next navigation does not wait again, and the same check still starts Mercure', async () => {
      vi.useFakeTimers()
      const { $cwa, start, settled, answer, auth, mercure } = firstLoad({ signedIn: true })
      start()
      await vi.advanceTimersByTimeAsync(2999)
      expect(settled).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(settled).toHaveBeenCalledOnce()
      await $cwa.initClientSide()
      expect(auth.init).toHaveBeenCalledOnce()
      expect(mercure.init).not.toHaveBeenCalled()
      answer()
      await vi.advanceTimersByTimeAsync(0)
      expect(mercure.init).toHaveBeenCalledOnce()
    })

    test('a visitor never waits: the check starts once the page has hydrated, and holds up no hook', async () => {
      const { $cwa, start, hydrated, answer, auth, mercure } = firstLoad({ signedIn: false })
      await start()
      await flushPromises()
      expect(auth.init).not.toHaveBeenCalled()
      await hydrated()
      await flushPromises()
      expect(auth.init).toHaveBeenCalledOnce()
      await $cwa.initClientSide()
      expect(auth.init).toHaveBeenCalledOnce()
      expect(mercure.init).not.toHaveBeenCalled()
      answer()
      await flushPromises()
      expect(mercure.init).toHaveBeenCalledOnce()
    })

    test('once the page has hydrated, the admin side starts watching for real-time once, whatever the session check answers, given this Cwa, the stores and Mercure\'s message sink', async () => {
      const { $cwa, start, hydrated, mercure } = firstLoad({ signedIn: true })
      Object.assign(mercure, { setSink: vi.fn() })
      start()
      await flushPromises()
      expect(watchRealtime).not.toHaveBeenCalled()

      await hydrated()
      await flushPromises()
      expect(watchRealtime).toHaveBeenCalledOnce()

      await $cwa.initClientSide()
      await flushPromises()
      await hydrated()
      expect(watchRealtime).toHaveBeenCalledOnce()
      const storage = vi.mocked(Storage).mock.results[0]!.value
      const options = vi.mocked(watchRealtime).mock.calls[0]![0]
      expect(options).toMatchObject({ $cwa, nuxtApp: requestNuxtApp })
      expect(storage.stores.resources.useStore).toHaveBeenCalled()
      expect(storage.stores.mercure.useStore).toHaveBeenCalled()
      const sink = { sink: true }
      options.setSink(sink as never)
      expect(mercure.setSink).toHaveBeenCalledWith(sink)
    })

    test('with nothing hydrating the check starts at once, still without waiting', async () => {
      const { start, auth } = firstLoad({ signedIn: false, isHydrating: false })
      await start()
      await flushPromises()
      expect(auth.init).toHaveBeenCalledOnce()
    })
  })

  test('clearPrimaryFetch delegates to fetchStatusManager.clearPrimaryFetch', () => {
    const $cwa = createCwa({ storeName })
    const fsmInstance = FetchStatusManager.mock.results[0].value
    $cwa.clearPrimaryFetch()
    expect(fsmInstance.clearPrimaryFetch).toHaveBeenCalledOnce()
  })

  test('uploadConfig returns options.upload', () => {
    const upload = { image: { maxEdge: 1920 } }
    const $cwa = createCwa({ storeName, upload })
    expect($cwa.uploadConfig).toBe(upload)
  })

  test('config returns siteConfig.config', () => {
    const $cwa = createCwa({ storeName })
    expect($cwa.config).toBe(SiteConfig.mock.results[0].value.config)
  })

  test('#340 #401 an incomplete render marks the fetch instance unstorable', () => {
    createCwa({ storeName })
    const fsmInstance = FetchStatusManager.mock.results[0].value
    const cwaFetchInstance = CwaFetch.mock.results[0].value

    expect(fsmInstance.onIncompleteRender).toHaveBeenCalledOnce()
    fsmInstance.onIncompleteRender.mock.calls[0][0]()

    expect(cwaFetchInstance.markUnstorable).toHaveBeenCalledOnce()
  })

  test('#657 a request refused because the session must set up two-factor sign-in tells auth, which shows the setup', () => {
    const $cwa = createCwa({ storeName })

    expect(CwaFetch).toBeCalledWith(expect.any(String), $cwa.events)
    expect($cwa.auth.twoFactorEnrolmentRequired).toBeUndefined()
    $cwa.events.tell('cwa:auth:2fa:setup-required', undefined)

    expect($cwa.auth.twoFactorEnrolmentRequired).toBe(true)
  })

  test('apiHttpCacheState delegates to the fetch instance', () => {
    const $cwa = createCwa({ storeName })
    const state = { storable: false, sharedMaxAge: undefined }
    Object.defineProperty(CwaFetch.mock.results[0].value, 'httpCacheState', {
      get: () => state,
      configurable: true,
    })
    expect($cwa.apiHttpCacheState).toBe(state)
  })

  test('apiUrlBase returns the resolved apiUrl', () => {
    const $cwa = createCwa({ storeName, apiUrl: 'https://example.com' })
    expect($cwa.apiUrlBase).toBe('https://example.com')
  })

  test('addUniquePromise delegates to storage.addUniquePromise', () => {
    const $cwa = createCwa({ storeName })
    const storageInstance = Storage.mock.results[0].value
    const fn = vi.fn()
    $cwa.addUniquePromise('scope', 'key', fn)
    expect(storageInstance.addUniquePromise).toHaveBeenCalledWith('scope', 'key', fn)
  })

  test('getComponentMetadata delegates to apiDocumentation', async () => {
    const $cwa = createCwa({ storeName })
    const apiDocInstance = ApiDocumentation.mock.results[0].value
    apiDocInstance.getComponentMetadata.mockResolvedValue({ MyComp: { resourceName: 'MyComp' } })
    const result = await $cwa.getComponentMetadata(true, true)
    expect(apiDocInstance.getComponentMetadata).toHaveBeenCalledWith(true, true)
    expect(result).toEqual({ MyComp: { resourceName: 'MyComp' } })
  })
})
