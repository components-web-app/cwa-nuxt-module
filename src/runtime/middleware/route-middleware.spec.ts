// @vitest-environment nuxt
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { RouteLocationNormalizedLoaded, RouteLocationRaw } from 'vue-router'
import { flushPromises } from '@vue/test-utils'
import { computed } from 'vue'
import * as processComposables from '../composables/process'
import routeMiddleware from './route-middleware'
import * as nuxt from 'nuxt/app'
import { consola } from 'consola'

function createToRoute(cwa?: boolean | undefined): RouteLocationNormalizedLoaded {
  if (cwa === undefined) {
    cwa = true
  }
  return {
    name: '',
    path: '/',
    fullPath: '/',
    query: {},
    hash: '',
    matched: [{}] as RouteLocationNormalizedLoaded['matched'],
    params: {},
    meta: cwa ? { cwa: { fetch: true } } : {},
    redirectedFrom: undefined,
  }
}

describe('Test route middleware', () => {
  let fetchRouteRedirectResolved = false

  const fetchRouteFn = vi.fn(() => {
    return new Promise((resolve) => {
      setTimeout(() => {
        fetchRouteRedirectResolved = true
        resolve(true)
      }, 5)
    })
  })

  const fetchRouteRedirectFn = vi.fn(() => {
    return new Promise((resolve) => {
      fetchRouteRedirectResolved = true
      resolve({ redirectPath: '/redirect-path' })
    })
  })

  const initClientSide = vi.fn()
  const adminNavigationGuardFn = vi.fn((): boolean | RouteLocationRaw => true)
  const confirmDiscardAddingResource = vi.fn((): boolean => true)
  const clearPrimaryFetch = vi.fn()

  beforeAll(() => {
    vi.spyOn(nuxt, 'useNuxtApp').mockImplementation(() => {
      return {
        payload: {},
        $cwa: { fetchRoute: fetchRouteFn, initClientSide, adminNavigationGuardFn, clearPrimaryFetch, resourcesManager: { confirmDiscardAddingResource }, auth: { isAdmin: computed(() => false) }, admin: { isEditing: false }, siteConfig: { loadRenderConfig: vi.fn(async () => {}) } },
      }
    })
    vi.spyOn(nuxt, 'callWithNuxt').mockImplementation(() => 'callWithNuxtResponse')
    vi.spyOn(nuxt, 'navigateTo').mockImplementation(() => 'navigateToResponse')
    vi.spyOn(nuxt, 'abortNavigation').mockImplementation(() => 'abortNavigationResponse')
    vi.spyOn(nuxt, 'navigateTo').mockImplementation(() => 'navigateToResponse')
  })

  beforeEach(() => {
    fetchRouteRedirectResolved = false
  })

  afterEach(() => {
    nuxt.callWithNuxt.mockClear()
    nuxt.navigateTo.mockClear()
    fetchRouteFn.mockClear()
    fetchRouteRedirectFn.mockClear()
    initClientSide.mockClear()
  })

  test('Admin Route Guard responding false results in aborted navigation', async () => {
    const toRoute = createToRoute()
    adminNavigationGuardFn.mockImplementationOnce(() => false)
    const response = await routeMiddleware(toRoute)
    expect(nuxt.abortNavigation).toHaveBeenCalled()
    expect(response).toEqual('abortNavigationResponse')
  })

  test('Admin Route Guard responding false results in aborted navigation', async () => {
    const toRoute = createToRoute()
    adminNavigationGuardFn.mockImplementationOnce(() => ({ path: 'path' }))
    const response = await routeMiddleware(toRoute)
    expect(nuxt.navigateTo).toHaveBeenCalledWith({ path: 'path' })
    expect(response).toEqual('navigateToResponse')
  })

  test('a page that opts in with cwa.fetch is fetched', async () => {
    vi.useFakeTimers()
    const toRoute = createToRoute()
    await routeMiddleware(toRoute)
    vi.runAllTimers()
    expect(fetchRouteFn).toHaveBeenCalledTimes(1)
    expect(fetchRouteFn).toHaveBeenCalledWith(toRoute)
    expect(nuxt.callWithNuxt).not.toHaveBeenCalled()
    expect(fetchRouteRedirectResolved).toBe(true)
    vi.useRealTimers()
  })

  test('a URL no page matches still asks the API, which may redirect it or answers with the 404', async () => {
    const toRoute = { ...createToRoute(false), matched: [] }
    await routeMiddleware(toRoute)
    expect(fetchRouteFn).toHaveBeenCalledTimes(1)
    expect(fetchRouteFn).toHaveBeenCalledWith(toRoute)
    expect(nuxt.callWithNuxt).not.toHaveBeenCalled()
  })

  test('a page that does not opt in is left alone: nothing is fetched, and the CWA page is not cleared before the navigation ends', async () => {
    const toRoute = createToRoute(false)
    await routeMiddleware(toRoute)
    expect(clearPrimaryFetch).not.toHaveBeenCalled()
    expect(fetchRouteFn).not.toHaveBeenCalled()
    expect(nuxt.callWithNuxt).not.toHaveBeenCalled()
  })

  test('a page outside CWA that names its layout still fetches, so its layout loads on every navigation', async () => {
    const toRoute = createToRoute(false)
    toRoute.meta.cwa = { layout: 'main' }
    await routeMiddleware(toRoute)
    expect(fetchRouteFn).toHaveBeenCalledExactlyOnceWith(toRoute)
    expect(clearPrimaryFetch).not.toHaveBeenCalled()
  })

  test('a page with staticLayout left in its meta, now removed, is not warned about', async () => {
    const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
    const toRoute = createToRoute(false)
    Object.assign(toRoute.meta, { cwa: { staticLayout: 'CwaLayoutPrimary' } })
    await routeMiddleware(toRoute)
    expect(fetchRouteFn).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  test('Server-side passes event context to loadConfig so preloaded config skips API call', async () => {
    const loadConfigFn = vi.fn(async () => {})
    vi.spyOn(nuxt, 'useNuxtApp').mockImplementationOnce(() => {
      return {
        payload: {},
        $cwa: { fetchRoute: fetchRouteFn, initClientSide, adminNavigationGuardFn, clearPrimaryFetch, resourcesManager: { confirmDiscardAddingResource }, auth: { isAdmin: computed(() => false) }, siteConfig: { loadRenderConfig: loadConfigFn } },
      }
    })
    const eventContext = { cwaSiteConfig: { maintenanceModeEnabled: false } }
    vi.spyOn(nuxt, 'useRequestEvent').mockReturnValueOnce({ context: eventContext } as any)
    vi.spyOn(processComposables, 'useProcess').mockImplementationOnce(() => ({
      isClient: false,
      isServer: true,
    }))
    await routeMiddleware(createToRoute())
    expect(loadConfigFn).toHaveBeenCalledWith(eventContext)
  })

  test('a site config that cannot be loaded is reported, not left as an unhandled rejection', async () => {
    const loadConfigFn = vi.fn(async () => {
      throw new Error('fetch failed')
    })
    vi.spyOn(nuxt, 'useNuxtApp').mockImplementationOnce(() => {
      return {
        payload: {},
        $cwa: { fetchRoute: fetchRouteFn, initClientSide, adminNavigationGuardFn, clearPrimaryFetch, resourcesManager: { confirmDiscardAddingResource }, auth: { isAdmin: computed(() => false) }, siteConfig: { loadRenderConfig: loadConfigFn } },
      }
    })
    vi.spyOn(nuxt, 'useRequestEvent').mockReturnValueOnce(undefined as any)
    vi.spyOn(processComposables, 'useProcess').mockImplementationOnce(() => ({
      isClient: false,
      isServer: true,
    }))
    const logged = vi.spyOn(consola, 'error').mockImplementationOnce(() => {})

    await expect(routeMiddleware(createToRoute())).resolves.not.toThrow()
    await flushPromises()

    expect(logged).toHaveBeenCalled()
  })

  test('Server-side passes undefined context to loadConfig when no request event', async () => {
    const loadConfigFn = vi.fn(async () => {})
    vi.spyOn(nuxt, 'useNuxtApp').mockImplementationOnce(() => {
      return {
        payload: {},
        $cwa: { fetchRoute: fetchRouteFn, initClientSide, adminNavigationGuardFn, clearPrimaryFetch, resourcesManager: { confirmDiscardAddingResource }, auth: { isAdmin: computed(() => false) }, siteConfig: { loadRenderConfig: loadConfigFn } },
      }
    })
    vi.spyOn(nuxt, 'useRequestEvent').mockReturnValueOnce(undefined)
    vi.spyOn(processComposables, 'useProcess').mockImplementationOnce(() => ({
      isClient: false,
      isServer: true,
    }))
    await routeMiddleware(createToRoute())
    expect(loadConfigFn).toHaveBeenCalledWith(undefined)
  })

  test('Server-side waits for the route fetch before the middleware ends', async () => {
    vi.spyOn(processComposables, 'useProcess').mockImplementation(() => {
      return {
        isClient: false,
        isServer: true,
      }
    })
    const toRoute = createToRoute()
    await routeMiddleware(toRoute)
    expect(fetchRouteFn).toHaveBeenCalledTimes(1)
    expect(fetchRouteFn).toHaveBeenCalledWith(toRoute)
    expect(nuxt.callWithNuxt).not.toHaveBeenCalled()
    expect(fetchRouteRedirectResolved).toBe(true)
  })

  test('Test we do not await promise for client-side requests. See notes on middleware file re returning to original page if new page fetch not complete.', async () => {
    vi.spyOn(processComposables, 'useProcess').mockImplementation(() => {
      return {
        isClient: true,
        isServer: false,
      }
    })
    const toRoute = createToRoute()
    await routeMiddleware(toRoute)
    expect(fetchRouteFn).toHaveBeenCalledTimes(1)
    expect(fetchRouteFn).toHaveBeenCalledWith(toRoute)
    expect(nuxt.callWithNuxt).not.toHaveBeenCalled()
    expect(fetchRouteRedirectResolved).toBe(false)
  })

  test('Server-side redirects send the 308 at once to the base-URL path, without navigating to and loading the target page', async () => {
    fetchRouteRedirectFn.mockImplementationOnce(async () => {
      fetchRouteRedirectResolved = true
      return { redirectPath: '/redirect-path?x=1' }
    })
    vi.spyOn(nuxt, 'useNuxtApp').mockImplementationOnce(() => {
      return {
        payload: {},
        $config: { app: { baseURL: '/base/' } },
        $cwa: { fetchRoute: fetchRouteRedirectFn, initClientSide, adminNavigationGuardFn, resourcesManager: { confirmDiscardAddingResource }, auth: { isAdmin: computed(() => false) }, followsRedirect: () => true, siteConfig: { loadRenderConfig: vi.fn(async () => {}) } },
      }
    })
    vi.spyOn(processComposables, 'useProcess').mockImplementation(() => {
      return {
        isClient: false,
        isServer: true,
      }
    })
    const toRoute = createToRoute()
    await routeMiddleware(toRoute)
    expect(nuxt.navigateTo).toHaveBeenCalledWith('/base/redirect-path?x=1', { redirectCode: 308, external: true })
  })

  test('Client-side redirects stay an internal navigation, so the browser does not reload the page', async () => {
    vi.spyOn(nuxt, 'useNuxtApp').mockImplementationOnce(() => {
      return {
        $cwa: { fetchRoute: fetchRouteRedirectFn, initClientSide, adminNavigationGuardFn, resourcesManager: { confirmDiscardAddingResource }, auth: { isAdmin: computed(() => false) }, admin: { isEditing: false }, followsRedirect: () => true },
      }
    })
    vi.spyOn(processComposables, 'useProcess').mockImplementation(() => {
      return {
        isClient: true,
        isServer: false,
      }
    })
    const toRoute = createToRoute()
    await routeMiddleware(toRoute)
    await flushPromises()
    expect(nuxt.navigateTo).toHaveBeenCalledWith('/redirect-path', { redirectCode: 308 })
  })

  test('client-side: follows a redirect while editing when $cwa follows that route\'s redirect, as after Visit, forced past the editing navigation guard', async () => {
    const followsRedirect = vi.fn(() => true)
    vi.spyOn(nuxt, 'useNuxtApp').mockImplementationOnce(() => ({
      $cwa: {
        fetchRoute: fetchRouteRedirectFn,
        initClientSide,
        adminNavigationGuardFn,
        resourcesManager: { confirmDiscardAddingResource },
        auth: { isAdmin: computed(() => false) },
        admin: { isEditing: true },
        navigationDisabled: true,
        followsRedirect,
      },
    }))
    vi.spyOn(processComposables, 'useProcess').mockImplementationOnce(() => ({ isClient: true, isServer: false }))
    await routeMiddleware(createToRoute())
    await flushPromises()
    expect(followsRedirect).toHaveBeenCalledWith({ redirectPath: '/redirect-path' })
    expect(nuxt.navigateTo).toHaveBeenCalledWith('/redirect-path?cwa_force=true', { redirectCode: 308 })
  })

  test.each([
    { admin: true, visitPath: '/old-address' },
    { admin: undefined, visitPath: undefined },
  ])('client-side: leaving an admin page is a visit, so a redirect route is followed there with edit mode still on (from admin: $admin, #526)', async ({ admin, visitPath }) => {
    const $cwa = { fetchRoute: fetchRouteFn, initClientSide, adminNavigationGuardFn, resourcesManager: { confirmDiscardAddingResource }, admin: { isEditing: true, allowVisit: vi.fn() } }
    vi.spyOn(nuxt, 'useNuxtApp').mockImplementationOnce(() => ({ $cwa }))
    vi.spyOn(processComposables, 'useProcess').mockImplementationOnce(() => ({ isClient: true, isServer: false }))
    await routeMiddleware({ ...createToRoute(), path: '/old-address' }, { ...createToRoute(), meta: { cwa: { admin } } })
    expect(fetchRouteFn).toHaveBeenCalled()
    if (visitPath) {
      expect($cwa.admin.allowVisit).toHaveBeenCalledExactlyOnceWith(visitPath)
    }
    else {
      expect($cwa.admin.allowVisit).not.toHaveBeenCalled()
    }
  })

  describe('admin editing guard — redirect suppressed when admin is in edit mode', () => {
    test('server-side: does not redirect when admin is editing', async () => {
      vi.spyOn(nuxt, 'useNuxtApp').mockImplementationOnce(() => ({
        payload: {},
        $cwa: {
          fetchRoute: fetchRouteRedirectFn,
          initClientSide,
          adminNavigationGuardFn,
          resourcesManager: { confirmDiscardAddingResource },
          auth: { isAdmin: computed(() => false) },
          admin: { isEditing: true },
          followsRedirect: () => false,
          siteConfig: { loadRenderConfig: vi.fn(async () => {}) },
        },
      }))
      vi.spyOn(processComposables, 'useProcess').mockImplementationOnce(() => ({ isClient: false, isServer: true }))
      await routeMiddleware(createToRoute())
      expect(fetchRouteRedirectFn).toHaveBeenCalled()
      expect(nuxt.navigateTo).not.toHaveBeenCalled()
    })

    test('client-side: does not redirect when admin is editing', async () => {
      vi.spyOn(nuxt, 'useNuxtApp').mockImplementationOnce(() => ({
        $cwa: {
          fetchRoute: fetchRouteRedirectFn,
          initClientSide,
          adminNavigationGuardFn,
          resourcesManager: { confirmDiscardAddingResource },
          auth: { isAdmin: computed(() => false) },
          admin: { isEditing: true },
          followsRedirect: () => false,
        },
      }))
      vi.spyOn(processComposables, 'useProcess').mockImplementationOnce(() => ({ isClient: true, isServer: false }))
      await routeMiddleware(createToRoute())
      await flushPromises()
      expect(fetchRouteRedirectFn).toHaveBeenCalled()
      expect(nuxt.navigateTo).not.toHaveBeenCalled()
    })
  })
})
