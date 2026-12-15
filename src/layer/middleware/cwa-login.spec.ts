// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { computed, ref } from 'vue'
import * as nuxt from 'nuxt/app'
import { createHooks } from 'hookable'
import { flushPromises } from '@vue/test-utils'
import { FetchError } from 'ofetch'
import cwaLoginMiddleware from './cwa-login'
import Auth from '#cwa/api/auth/auth'
import cwaRouteMiddleware from '#cwa/middleware/route-middleware'
import * as processComposables from '#cwa/composables/process'
import { useNuxtApp } from '#imports'

function login(query: Record<string, unknown> = {}) {
  return { path: '/login', fullPath: '/login', query, hash: '', params: {}, meta: {}, matched: [] } as unknown as RouteLocationNormalizedLoaded
}

function mockAuth({ believed, valid = believed }: { believed: boolean, valid?: boolean }) {
  const signedIn = ref(believed)
  const refreshUser = vi.fn(async () => {
    signedIn.value = valid
  })
  const auth = {
    signedIn: computed(() => signedIn.value),
    get user() {
      return signedIn.value ? {} : undefined
    },
    refreshUser,
    init: vi.fn(),
  }
  vi.spyOn(nuxt, 'useNuxtApp').mockImplementation(() => ({ payload: {}, $router: { afterEach: vi.fn() }, $cwa: { auth } }) as never)
  return refreshUser
}

describe('the login page for someone already signed in (#539)', () => {
  beforeEach(() => {
    vi.spyOn(nuxt, 'navigateTo').mockImplementation(() => 'redirected' as never)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test.each([
    ['home', {}, '/'],
    ['where they were going', { redirect: '/_cwa/pages?page=2' }, '/_cwa/pages?page=2'],
    ['home, never another site', { redirect: '//evil.example.com' }, '/'],
  ])('sends them on to %s, leaving the page they came from in the history', async (_, query, target) => {
    const refreshUser = mockAuth({ believed: true })
    expect(await cwaLoginMiddleware(login(query), login())).toBe('redirected')
    expect(refreshUser).toHaveBeenCalledExactlyOnceWith({ hold: false })
    expect(nuxt.navigateTo).toHaveBeenCalledExactlyOnceWith(target)
  })

  test('a tab whose session the API no longer knows gets the form', async () => {
    mockAuth({ believed: true, valid: false })
    expect(await cwaLoginMiddleware(login({ redirect: '/members' }), login())).toBeUndefined()
    expect(nuxt.navigateTo).not.toHaveBeenCalled()
  })

  test('a visitor not seen signed in, as on a server the API cookie never reaches, gets the form with no request', async () => {
    const refreshUser = mockAuth({ believed: false, valid: true })
    expect(await cwaLoginMiddleware(login(), login())).toBeUndefined()
    expect(refreshUser).not.toHaveBeenCalled()
    expect(nuxt.navigateTo).not.toHaveBeenCalled()
  })

  describe('a direct load with an API on another origin, whose cookie only the browser sends', () => {
    beforeEach(() => {
      useNuxtApp()._processingMiddleware = true
    })

    afterEach(() => {
      delete useNuxtApp()._processingMiddleware
    })

    function openLoginPage(side: 'server' | 'client', cookie: { value: string }, known: boolean, { hydrating = true, held = Promise.resolve() } = {}) {
      const raw = vi.fn(async () => {
        await held
        if (!known) {
          throw new FetchError('401')
        }
        return { headers: new Headers(), _data: { roles: ['ROLE_USER'] } }
      })
      const store = (data: object) => ({ useStore: () => data })
      vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: side === 'client', isServer: side === 'server' })
      const auth = new Auth(
        { fetch: { raw } } as never,
        { init: vi.fn() } as never,
        {} as never,
        { toggleEdit: vi.fn() } as never,
        {} as never,
        store({ data: {} }) as never,
        store({ clearResources: vi.fn() }) as never,
        store({ clearFetches: vi.fn() }) as never,
        cookie as never,
      )
      const $cwa = {
        auth,
        adminNavigationGuardFn: () => true,
        resourcesManager: { confirmDiscardAddingResource: async () => true },
        initClientSide: vi.fn(),
        clearPrimaryFetch: vi.fn(),
      }
      const hooks = createHooks()
      const currentRoute = ref({ path: hydrating ? '/login' : '/' })
      const committed: (() => void)[] = []
      const $router = { currentRoute, afterEach: (guard: () => void) => {
        committed.push(guard)
        return () => committed.splice(committed.indexOf(guard), 1)
      } }
      const app = { $cwa, $router, hooks, isHydrating: side === 'client' && hydrating, payload: { serverRendered: true }, runWithContext: (fn: () => unknown) => fn() }
      vi.spyOn(nuxt, 'useNuxtApp').mockImplementation(() => app as never)
      const to = { ...login({ redirect: '/members' }), matched: [{}] } as RouteLocationNormalizedLoaded
      return {
        raw,
        hydrated: async () => {
          await hooks.callHook('app:suspense:resolve')
          await flushPromises()
        },
        arrive: async (path: string) => {
          currentRoute.value = { path }
          ;[...committed].forEach(guard => guard())
          await flushPromises()
        },
        run: async () => {
          expect(await cwaRouteMiddleware(to, to)).toBeUndefined()
          return await cwaLoginMiddleware(to, to)
        },
      }
    }

    test('the server, refused by /me, leaves it to the browser, which hydrates the form and then sends someone signed in on, with no place in the history', async () => {
      const cookie = ref('1')
      const server = openLoginPage('server', cookie, false)
      expect(await server.run()).toBeUndefined()
      expect(server.raw).toHaveBeenCalledTimes(1)
      expect(cookie.value).toBe('0')

      const browser = openLoginPage('client', cookie, true)
      expect(await browser.run()).toBeUndefined()
      expect(nuxt.navigateTo).not.toHaveBeenCalled()
      await browser.hydrated()
      expect(nuxt.navigateTo).toHaveBeenCalledExactlyOnceWith('/members', { replace: true })
    })

    test('a visitor gets the form, with no /me on the server and one in the browser', async () => {
      const cookie = ref('0')
      const server = openLoginPage('server', cookie, false)
      expect(await server.run()).toBeUndefined()
      expect(server.raw).not.toHaveBeenCalled()

      const browser = openLoginPage('client', cookie, false)
      expect(await browser.run()).toBeUndefined()
      expect(browser.raw).not.toHaveBeenCalled()
      await browser.hydrated()
      expect(browser.raw).toHaveBeenCalledTimes(1)
      expect(nuxt.navigateTo).not.toHaveBeenCalled()
    })

    test('someone signed in who has left the login page before /me answers is not sent anywhere', async () => {
      let answer!: () => void
      const held = new Promise<void>((resolve) => {
        answer = resolve
      })
      const browser = openLoginPage('client', ref('0'), true, { held })
      await browser.run()
      await browser.hydrated()
      await browser.arrive('/about')
      answer()
      await flushPromises()
      expect(nuxt.navigateTo).not.toHaveBeenCalled()
    })

    test('a link to the login page followed while the first check is held shows the form, and sends someone signed in on once it has answered', async () => {
      const browser = openLoginPage('client', ref('0'), true, { hydrating: false })
      expect(await browser.run()).toBeUndefined()
      expect(nuxt.navigateTo).not.toHaveBeenCalled()
      await browser.arrive('/login')
      expect(nuxt.navigateTo).toHaveBeenCalledExactlyOnceWith('/members', { replace: true })
    })
  })
})
