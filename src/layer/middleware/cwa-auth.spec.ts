// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { computed, ref } from 'vue'
import cwaAuthMiddleware from './cwa-auth'
import * as nuxt from 'nuxt/app'
import * as processComposables from '#cwa/composables/process'

vi.mock('#build/cwa-login-path', () => ({ loginPath: '/sign-in' }))

function createRoute(fullPath = '/members/area'): RouteLocationNormalizedLoaded {
  return {
    name: '',
    path: fullPath,
    fullPath,
    query: {},
    hash: '',
    matched: [],
    params: {},
    meta: {},
    redirectedFrom: undefined,
  }
}

function mockCwa({ signedIn }: { signedIn: boolean }) {
  const init = vi.fn()
  vi.spyOn(nuxt, 'useNuxtApp').mockImplementation(() => ({
    $cwa: {
      auth: {
        init,
        signedIn: computed(() => signedIn),
        isAdmin: computed(() => false),
        user: ref(undefined),
      },
    },
  }) as never)
  return { init }
}

describe('cwa-auth middleware', () => {
  beforeEach(() => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: true, isServer: false })
    vi.spyOn(nuxt, 'navigateTo').mockImplementation(() => 'navigateToResponse' as never)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('lets a signed-in visitor through', async () => {
    mockCwa({ signedIn: true })
    const result = await cwaAuthMiddleware(createRoute(), createRoute())
    expect(result).toBeUndefined()
    expect(nuxt.navigateTo).not.toHaveBeenCalled()
  })

  test('sends a signed-out visitor to login, carrying where they were going', async () => {
    mockCwa({ signedIn: false })
    await cwaAuthMiddleware(createRoute('/members/area?tab=2'), createRoute())
    expect(nuxt.navigateTo).toHaveBeenCalledWith({
      path: '/sign-in',
      query: { redirect: '/members/area?tab=2' },
    })
  })

  test('resolves the session before deciding', async () => {
    const { init } = mockCwa({ signedIn: true })
    await cwaAuthMiddleware(createRoute(), createRoute())
    expect(init).toHaveBeenCalled()
  })

  describe('on the server, where a cross-origin API cookie is not sent', () => {
    beforeEach(() => {
      vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })
    })

    test('does not redirect a visitor it cannot see signed in, and leaves the decision to the browser', async () => {
      const { init } = mockCwa({ signedIn: false })
      const result = await cwaAuthMiddleware(createRoute('/reports'), createRoute())
      expect(init).toHaveBeenCalled()
      expect(result).toBeUndefined()
      expect(nuxt.navigateTo).not.toHaveBeenCalled()
    })
  })
})
