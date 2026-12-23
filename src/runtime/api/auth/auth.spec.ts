// @vitest-environment nuxt

import { afterEach, describe, expect, test, vi } from 'vitest'
import { FetchError } from 'ofetch'
import { flushPromises } from '@vue/test-utils'
import { CwaUserRoles } from '../../storage/stores/auth/state'
import * as processComposables from '../../utils/process'
import Auth, { CwaAuthStatus, SSO_SIGN_IN_KEY } from './auth'
import { useRoute } from '#app'
import { reactive, ref } from '#imports'

const nuxtMockState = vi.hoisted(() => ({
  enabled: false,
  nuxtApp: { _processingMiddleware: false } as any,
  nuxtAppThrows: false,
  route: { meta: {} } as any,
  routerReplace: vi.fn(),
  contextApp: undefined as any,
  calls: [] as { name: string, inContext: boolean }[],
}))

function recordCall(name: string) {
  nuxtMockState.calls.push({ name, inContext: nuxtMockState.contextApp !== undefined })
}

vi.mock('#app/nuxt', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#app/nuxt')>()
  return {
    ...actual,
    useNuxtApp: (...args: any[]) => {
      if (!nuxtMockState.enabled) {
        return (actual.useNuxtApp as any)(...args)
      }
      recordCall('useNuxtApp')
      if (nuxtMockState.nuxtAppThrows) {
        throw new Error('useNuxtApp unavailable')
      }
      return nuxtMockState.contextApp ?? nuxtMockState.nuxtApp
    },
  }
})

vi.mock('#app/composables/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#app/composables/router')>()
  return {
    ...actual,
    useRoute: (...args: any[]) => {
      if (!nuxtMockState.enabled) {
        return (actual.useRoute as any)(...args)
      }
      recordCall('useRoute')
      return nuxtMockState.route
    },
    useRouter: (...args: any[]) => {
      if (!nuxtMockState.enabled) {
        return (actual.useRouter as any)(...args)
      }
      recordCall('useRouter')
      return { replace: nuxtMockState.routerReplace }
    },
  }
})

afterEach(() => {
  vi.useRealTimers()
  nuxtMockState.enabled = false
  nuxtMockState.nuxtApp = { _processingMiddleware: false }
  nuxtMockState.nuxtAppThrows = false
  nuxtMockState.route = { meta: {} }
  nuxtMockState.routerReplace = vi.fn()
  nuxtMockState.contextApp = undefined
  nuxtMockState.calls = []
  vi.restoreAllMocks()
})

function createCapturedApp(processingMiddleware: boolean) {
  const app: any = { _processingMiddleware: processingMiddleware }
  app.runWithContext = vi.fn((fn: () => unknown) => {
    const previous = nuxtMockState.contextApp
    nuxtMockState.contextApp = app
    try {
      return fn()
    }
    finally {
      nuxtMockState.contextApp = previous
    }
  })
  return app
}

function createAuthWithCapturedApp(capturedApp: any, otherApp: any) {
  nuxtMockState.enabled = true
  nuxtMockState.nuxtApp = capturedApp
  const created = createAuth()
  nuxtMockState.nuxtApp = otherApp
  return created
}

function createAuth(settleWrites?: () => Promise<unknown>) {
  const mockUserData = {
    data: {
      user: {},
    },
  }
  const mockResources = {
    clearResources: vi.fn(),
  }
  const mockFetcherData = {
    clearFetches: vi.fn(),
  }
  const mockFetch = {
    fetch: vi.fn(),
  }
  mockFetch.fetch.raw = vi.fn()
  const mockAuthStore = {
    useStore() {
      return mockUserData
    },
  }
  const mockResourcesStore = {
    useStore() {
      return mockResources
    },
  }
  const mockFetcherStore = {
    useStore() {
      return mockFetcherData
    },
  }
  const mockMercure = {
    init: vi.fn(),
    setMercureHubFromLinkHeader: vi.fn(),
  }
  const mockFetcher = {
    fetchRoute: vi.fn(),
    cancelReads: vi.fn(() => false),
  }
  const mockAdmin = {
    toggleEdit: vi.fn(),
  }
  const mockApiDocumentation = {
    setDocsPathFromLinkHeader: vi.fn(),
  }
  const mockCookie = ref('0')
  const auth = new Auth(
    // @ts-expect-error
    mockFetch,
    mockMercure,
    mockFetcher,
    mockAdmin,
    mockApiDocumentation,
    mockAuthStore,
    mockResourcesStore,
    mockFetcherStore,
    mockCookie,
    settleWrites,
  )

  return {
    auth,
    cwaFetch: mockFetch,
    mercure: mockMercure,
    authStore: mockAuthStore,
    fetcherStore: mockFetcherStore,
    resourcesStore: mockResourcesStore,
    fetcher: mockFetcher,
    cookie: mockCookie,
    admin: mockAdmin,
    apiDocumentation: mockApiDocumentation,
  }
}

describe('Auth', () => {
  describe('signIn', () => {
    const credentials = { username: 'mock-user', password: 'sEcrEt' }

    test('should return error IF login request fails', async () => {
      const { auth, mercure } = createAuth()
      const mockError = new FetchError('oops')
      const loginRequestSpy = vi.spyOn(auth, 'loginRequest').mockImplementationOnce(() => {
        return new Promise(resolve => resolve(mockError))
      })
      const refreshSpy = vi.spyOn(auth, 'refreshUser')

      const result = await auth.signIn(credentials)
      expect(loginRequestSpy).toHaveBeenCalledWith(credentials)
      expect(mercure.init).not.toHaveBeenCalled()
      expect(refreshSpy).not.toHaveBeenCalled()
      expect(result).toEqual(mockError)
    })

    test('should init mercure AND refresh user', async () => {
      const { auth, mercure } = createAuth()
      const mockRefreshResult = { name: 'Mock' }
      const loginRequestSpy = vi.spyOn(auth, 'loginRequest').mockImplementationOnce(() => {})
      const refreshSpy = vi.spyOn(auth, 'refreshUser').mockResolvedValue(Promise.resolve(mockRefreshResult))

      const result = await auth.signIn(credentials)
      expect(loginRequestSpy).toHaveBeenCalledWith(credentials)
      expect(mercure.init).toHaveBeenCalledWith(true)
      expect(refreshSpy).toHaveBeenCalled()
      expect(result).toEqual(await refreshSpy.mock.results[0].value)
    })

    test('a password that needs a second factor answers the challenge, reads no user, keeps the auth cookie unset and leaves Mercure alone (#657)', async () => {
      const { auth, mercure, cwaFetch, cookie } = createAuth()
      const challenge = { twoFactor: { methods: ['totp', 'recovery'] } }
      cwaFetch.fetch.mockResolvedValue(challenge)
      const refreshSpy = vi.spyOn(auth, 'refreshUser')

      const result = await auth.signIn(credentials)

      expect(cwaFetch.fetch).toHaveBeenCalledWith('/login', { method: 'POST', body: credentials })
      expect(result).toBe(challenge)
      expect(refreshSpy).not.toHaveBeenCalled()
      expect(mercure.init).not.toHaveBeenCalled()
      expect(cookie.value).toBe('0')
      expect(auth.status.value).toBe(CwaAuthStatus.SIGNED_OUT)
    })

    test('completing a sign-in after the second factor starts Mercure, reads the user and returns it (#657)', async () => {
      const { auth, mercure } = createAuth()
      const user = { '@id': '/users/1' }
      const refreshSpy = vi.spyOn(auth, 'refreshUser').mockResolvedValue(user as any)

      expect(await auth.completeSignIn()).toBe(user)
      expect(mercure.init).toHaveBeenCalledWith(true)
      expect(refreshSpy).toHaveBeenCalledOnce()
    })
  })

  describe('forgotPassword', () => {
    const mockUserName = 'george'

    test('should return error IF request fails', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new FetchError('oops')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)

      const result = await auth.forgotPassword(mockUserName)

      expect(result).toEqual(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(`/password/reset/request/${mockUserName}`, {
        method: 'POST',
        retry: 0,
      })
    })

    test('a 401 while a session lock holds the session leaves the page and the user alone, for the lock to ask for a sign-in', async () => {
      const { auth, cwaFetch, mercure, resourcesStore, fetcher, authStore, cookie } = createAuth()
      const user = { '@id': '/users/1' }
      authStore.useStore().data.user = user
      cookie.value = '1'
      const hold = vi.fn(() => true)
      auth.holdSession(hold)
      const error = Object.assign(new FetchError('401'), { statusCode: 401 })
      cwaFetch.fetch.raw = vi.fn().mockRejectedValue(error)

      expect(await auth.refreshUser()).toBe(error)

      expect(hold).toHaveBeenCalled()
      expect(authStore.useStore().data.user).toBe(user)
      expect(cookie.value).toBe('1')
      expect(mercure.init).not.toHaveBeenCalled()
      expect(resourcesStore.useStore().clearResources).not.toHaveBeenCalled()
      expect(fetcher.fetchRoute).not.toHaveBeenCalled()
    })

    test('the session is held while any registered hold holds it, and a removed hold no longer counts', async () => {
      const { auth, cwaFetch, resourcesStore, authStore, cookie } = createAuth()
      authStore.useStore().data.user = { '@id': '/users/1' }
      cookie.value = '1'
      const letsGo = vi.fn(() => false)
      const holds = vi.fn(() => true)
      auth.holdSession(letsGo)
      const release = auth.holdSession(holds)
      cwaFetch.fetch.raw = vi.fn().mockRejectedValue(Object.assign(new FetchError('401'), { statusCode: 401 }))

      await auth.refreshUser()
      expect(holds).toHaveBeenCalledOnce()
      expect(resourcesStore.useStore().clearResources).not.toHaveBeenCalled()

      release()
      await auth.refreshUser()
      expect(letsGo).toHaveBeenCalledTimes(2)
      expect(holds).toHaveBeenCalledOnce()
      expect(resourcesStore.useStore().clearResources).toHaveBeenCalled()
    })

    test('a 401 asked for by the login page itself is never held, so it shows its form once the session is gone', async () => {
      const { auth, cwaFetch, resourcesStore, authStore } = createAuth()
      authStore.useStore().data.user = { '@id': '/users/1' }
      const hold = vi.fn(() => true)
      auth.holdSession(hold)
      cwaFetch.fetch.raw = vi.fn().mockRejectedValue(Object.assign(new FetchError('401'), { statusCode: 401 }))
      await auth.refreshUser({ hold: false })
      expect(hold).not.toHaveBeenCalled()
      expect(resourcesStore.useStore().clearResources).toHaveBeenCalled()
    })

    test.each([
      ['no lock holds it', undefined, 401],
      ['the lock lets go', () => false, 401],
      ['the failure is not a 401', () => true, 500],
    ])('the session is cleared as before when %s', async (_, hold, statusCode) => {
      const { auth, cwaFetch, resourcesStore } = createAuth()
      hold && auth.holdSession(hold)
      cwaFetch.fetch.raw = vi.fn().mockRejectedValue(Object.assign(new FetchError('failed'), { statusCode }))
      await auth.refreshUser()
      expect(resourcesStore.useStore().clearResources).toHaveBeenCalled()
    })

    test('should throw error IF request fails AND error is not instance of FetchError', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new Error('oops')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)
      cwaFetch.fetch.raw = vi.fn()

      await expect(auth.forgotPassword(mockUserName)).rejects.toThrow(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(`/password/reset/request/${mockUserName}`, {
        method: 'POST',
        retry: 0,
      })
    })

    test('should return result IF request succeeds', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockResult = { success: true }

      cwaFetch.fetch = vi.fn().mockResolvedValue(mockResult)

      const result = await auth.forgotPassword(mockUserName)

      expect(result).toEqual(mockResult)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(`/password/reset/request/${mockUserName}`, {
        method: 'POST',
        retry: 0,
      })
    })
  })

  describe('resetPassword', () => {
    const mockPayload = {
      username: 'mock-user',
      token: 'abcd1234',
      passwords: {
        first: 'new_pass',
        second: 'new_pass',
      },
    }

    test('should return error IF request fails', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new FetchError('oops')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)

      const result = await auth.resetPassword(mockPayload)

      expect(result).toEqual(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith('/component/forms/password_reset/submit', {
        method: 'POST',
        body: {
          password_update: {
            username: mockPayload.username,
            plainNewPasswordConfirmationToken: mockPayload.token,
            plainPassword: mockPayload.passwords,
          },
        },
      })
    })

    test('should throw error IF request fails AND error is not instance of FetchError', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new Error('oops')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)
      cwaFetch.fetch.raw = vi.fn()

      await expect(auth.resetPassword(mockPayload)).rejects.toThrow(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith('/component/forms/password_reset/submit', {
        method: 'POST',
        body: {
          password_update: {
            username: mockPayload.username,
            plainNewPasswordConfirmationToken: mockPayload.token,
            plainPassword: mockPayload.passwords,
          },
        },
      })
    })

    test('should return result IF request succeeds', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockResult = { success: true }

      cwaFetch.fetch = vi.fn().mockResolvedValue(mockResult)

      const result = await auth.resetPassword(mockPayload)

      expect(result).toEqual(mockResult)
      expect(cwaFetch.fetch).toHaveBeenCalledWith('/component/forms/password_reset/submit', {
        method: 'POST',
        body: {
          password_update: {
            username: mockPayload.username,
            plainNewPasswordConfirmationToken: mockPayload.token,
            plainPassword: mockPayload.passwords,
          },
        },
      })
    })
  })

  describe('resendVerifyEmail', () => {
    const mockUserName = 'george'

    test('should return result IF request succeeds', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockResult = { success: true }

      cwaFetch.fetch = vi.fn().mockResolvedValue(mockResult)

      const result = await auth.resendVerifyEmail(mockUserName)

      expect(result).toEqual(mockResult)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(`/resend-verify-email/${mockUserName}`, {
        method: 'POST',
        retry: 0,
      })
    })

    test('should return error IF request fails with a FetchError', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new FetchError('oops')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)

      const result = await auth.resendVerifyEmail(mockUserName)

      expect(result).toEqual(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(`/resend-verify-email/${mockUserName}`, {
        method: 'POST',
        retry: 0,
      })
    })

    test('should throw error IF request fails AND error is not instance of FetchError', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new Error('oops')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)

      await expect(auth.resendVerifyEmail(mockUserName)).rejects.toThrow(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(`/resend-verify-email/${mockUserName}`, {
        method: 'POST',
        retry: 0,
      })
    })
  })

  describe('resendVerifyNewEmail', () => {
    const mockUserName = 'george'

    test('should return result IF request succeeds', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockResult = { success: true }

      cwaFetch.fetch = vi.fn().mockResolvedValue(mockResult)

      const result = await auth.resendVerifyNewEmail(mockUserName)

      expect(result).toEqual(mockResult)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(`/resend-verify-new-email/${mockUserName}`, {
        method: 'POST',
        retry: 0,
      })
    })

    test('should return error IF request fails with a FetchError', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new FetchError('oops')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)

      const result = await auth.resendVerifyNewEmail(mockUserName)

      expect(result).toEqual(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(`/resend-verify-new-email/${mockUserName}`, {
        method: 'POST',
        retry: 0,
      })
    })

    test('should throw error IF request fails AND error is not instance of FetchError', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new Error('oops')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)

      await expect(auth.resendVerifyNewEmail(mockUserName)).rejects.toThrow(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(`/resend-verify-new-email/${mockUserName}`, {
        method: 'POST',
        retry: 0,
      })
    })
  })

  describe('confirmEmail', () => {
    const mockEvent = {
      username: 'george',
      newEmail: 'new@example.com',
      token: 'tok123',
    }
    const expectedPath = `/confirm-email/${encodeURIComponent(mockEvent.username)}/${encodeURIComponent(mockEvent.newEmail)}/${encodeURIComponent(mockEvent.token)}`

    test('should return result IF request succeeds', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockResult = { success: true }

      cwaFetch.fetch = vi.fn().mockResolvedValue(mockResult)

      const result = await auth.confirmEmail(mockEvent)

      expect(result).toEqual(mockResult)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(expectedPath, {
        retry: 0,
      })
    })

    test('should return error IF request fails with a FetchError', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new FetchError('oops')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)

      const result = await auth.confirmEmail(mockEvent)

      expect(result).toEqual(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(expectedPath, {
        retry: 0,
      })
    })

    test('should throw error IF request fails AND error is not instance of FetchError', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new Error('oops')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)

      await expect(auth.confirmEmail(mockEvent)).rejects.toThrow(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(expectedPath, {
        retry: 0,
      })
    })
  })

  describe('verifyEmail', () => {
    const mockEvent = {
      username: 'george',
      token: 'tok123',
    }
    const expectedPath = `/verify-email/${encodeURIComponent(mockEvent.username)}/${encodeURIComponent(mockEvent.token)}`

    test('should return result IF request succeeds', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockResult = { success: true }

      cwaFetch.fetch = vi.fn().mockResolvedValue(mockResult)

      const result = await auth.verifyEmail(mockEvent)

      expect(result).toEqual(mockResult)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(expectedPath, {
        retry: 0,
      })
    })

    test('should return error IF request fails with a FetchError', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new FetchError('oops')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)

      const result = await auth.verifyEmail(mockEvent)

      expect(result).toEqual(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(expectedPath, {
        retry: 0,
      })
    })

    test('should throw error IF request fails AND error is not instance of FetchError', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new Error('oops')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)

      await expect(auth.verifyEmail(mockEvent)).rejects.toThrow(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith(expectedPath, {
        retry: 0,
      })
    })
  })

  describe('signOut', () => {
    test('should return error IF request fails', async () => {
      vi.useFakeTimers()
      const { auth, cwaFetch } = createAuth()
      const mockError = new FetchError('oops')
      const clearSessionSpy = vi.spyOn(auth, 'clearSession')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)

      const signingOut = auth.signOut()
      await vi.runAllTimersAsync()
      const result = await signingOut

      expect(cwaFetch.fetch).toHaveBeenCalledWith('/logout', {
        method: 'POST',
      })
      expect(clearSessionSpy).not.toHaveBeenCalled()
      expect(result).toEqual(mockError)
    })

    test('should throw error IF request fails AND error is not instance of FetchError', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new Error('oops')
      const clearSessionSpy = vi.spyOn(auth, 'clearSession')

      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)
      cwaFetch.fetch.raw = vi.fn()

      await expect(auth.signOut()).rejects.toThrow(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith('/logout', {
        method: 'POST',
      })
      expect(clearSessionSpy).not.toHaveBeenCalled()
    })

    test('should return result IF request succeeds AND do cleanup', async () => {
      const {
        auth,
        cwaFetch,
      } = createAuth()
      const mockResult = { success: true }
      const clearSessionSpy = vi.spyOn(auth, 'clearSession')

      cwaFetch.fetch = vi.fn().mockResolvedValue(mockResult)

      const result = await auth.signOut()
      expect(cwaFetch.fetch).toHaveBeenCalledWith('/logout', {
        method: 'POST',
      })
      expect(clearSessionSpy).toHaveBeenCalled()
      expect(result).toEqual(mockResult)
    })

    const busy = (statusCode?: number) => Object.assign(new FetchError('busy'), { statusCode })

    test('a sign-out the API is too busy for, or that gets no answer, is sent again after 1 s, staying loading, and then signs out', async () => {
      vi.useFakeTimers()
      const { auth, cwaFetch } = createAuth()
      const clearSessionSpy = vi.spyOn(auth, 'clearSession')
      cwaFetch.fetch = vi.fn().mockRejectedValueOnce(busy(503)).mockResolvedValueOnce(undefined)

      const signingOut = auth.signOut()
      await vi.advanceTimersByTimeAsync(999)
      expect(cwaFetch.fetch).toHaveBeenCalledTimes(1)
      expect(auth.loading.value).toBe(true)
      await vi.advanceTimersByTimeAsync(1)
      await signingOut

      expect(cwaFetch.fetch).toHaveBeenCalledTimes(2)
      expect(clearSessionSpy).toHaveBeenCalledOnce()
      expect(auth.loading.value).toBe(false)
    })

    test('a sign-out still refused after two more tries, 1 s and then 2 s apart, returns the error and keeps the session', async () => {
      vi.useFakeTimers()
      const { auth, cwaFetch } = createAuth()
      const clearSessionSpy = vi.spyOn(auth, 'clearSession')
      const last = busy(504)
      cwaFetch.fetch = vi.fn().mockRejectedValueOnce(busy()).mockRejectedValueOnce(busy(502)).mockRejectedValueOnce(last)

      const signingOut = auth.signOut()
      await vi.advanceTimersByTimeAsync(1000)
      expect(cwaFetch.fetch).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(1999)
      expect(cwaFetch.fetch).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(1)

      expect(await signingOut).toBe(last)
      expect(cwaFetch.fetch).toHaveBeenCalledTimes(3)
      expect(clearSessionSpy).not.toHaveBeenCalled()
    })

    test('signing out sends the waiting saves and waits for them before sign-out is sent, so the last typing is saved with a live session', async () => {
      const { auth, cwaFetch } = createAuth(vi.fn(() => new Promise<void>((resolve) => {
        finish = resolve
      })))
      let finish = () => {}
      cwaFetch.fetch = vi.fn().mockResolvedValue(undefined)

      const signingOut = auth.signOut()
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(cwaFetch.fetch).not.toHaveBeenCalled()

      finish()
      await signingOut
      expect(cwaFetch.fetch).toHaveBeenCalledExactlyOnceWith('/logout', { method: 'POST' })
    })

    test('a save that never answers holds sign-out no longer than 10 seconds, then it signs out', async () => {
      vi.useFakeTimers()
      const { auth, cwaFetch } = createAuth(() => new Promise(() => {}))
      cwaFetch.fetch = vi.fn().mockResolvedValue(undefined)

      const signingOut = auth.signOut()
      await vi.advanceTimersByTimeAsync(9_999)
      expect(cwaFetch.fetch).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      await signingOut
      expect(cwaFetch.fetch).toHaveBeenCalledExactlyOnceWith('/logout', { method: 'POST' })
    })

    test('a session that has already ended refuses the waiting saves at once, and sign-out goes on without waiting out its 10 seconds', async () => {
      vi.useFakeTimers()
      const { auth, cwaFetch } = createAuth(() => new Promise((_resolve, reject) => {
        setTimeout(() => reject(Object.assign(new Error('Unauthorized'), { statusCode: 401 })), 20)
      }))
      cwaFetch.fetch = vi.fn().mockResolvedValue(undefined)

      const signingOut = auth.signOut()
      await vi.advanceTimersByTimeAsync(20)
      expect(cwaFetch.fetch).toHaveBeenCalledExactlyOnceWith('/logout', { method: 'POST' })
      await signingOut
    })

    test('while the session lock holds writes, sign-out sends no waiting save and goes at once, as a held save would only wait out its 10 seconds', async () => {
      vi.useFakeTimers()
      const settleWrites = vi.fn(() => new Promise(() => {}))
      const { auth, cwaFetch } = createAuth(settleWrites)
      cwaFetch.fetch = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(cwaFetch, 'writesHeld', { get: () => true })

      const signingOut = auth.signOut()
      await vi.advanceTimersByTimeAsync(0)
      expect(cwaFetch.fetch).toHaveBeenCalledExactlyOnceWith('/logout', { method: 'POST' })
      expect(settleWrites).not.toHaveBeenCalled()
      await signingOut
    })

    test('a save that fails still signs out, as the field already shows the failure', async () => {
      const { auth, cwaFetch } = createAuth(() => Promise.reject(new Error('refused')))
      cwaFetch.fetch = vi.fn().mockResolvedValue(undefined)

      await auth.signOut()
      expect(cwaFetch.fetch).toHaveBeenCalledExactlyOnceWith('/logout', { method: 'POST' })
    })

    test('the reads are cancelled before the waiting saves are sent, so the saves never queue behind them', async () => {
      const settleWrites = vi.fn(() => Promise.resolve())
      const { auth, cwaFetch, fetcher } = createAuth(settleWrites)
      fetcher.cancelReads = vi.fn(() => true)
      cwaFetch.fetch = vi.fn().mockResolvedValue(undefined)

      await auth.signOut()
      expect(fetcher.cancelReads.mock.invocationCallOrder[0]).toBeLessThan(settleWrites.mock.invocationCallOrder[0])
    })

    test('the reads this tab still has waiting are cancelled before sign-out is sent, as the API runs them first', async () => {
      const { auth, cwaFetch, fetcher } = createAuth()
      fetcher.cancelReads = vi.fn(() => true)
      cwaFetch.fetch = vi.fn().mockResolvedValue(undefined)

      await auth.signOut()

      expect(fetcher.cancelReads).toHaveBeenCalledOnce()
      expect(fetcher.cancelReads.mock.invocationCallOrder[0]).toBeLessThan(cwaFetch.fetch.mock.invocationCallOrder[0])
    })

    test('when sign-out still fails, the page on screen is fetched again, so nothing it cancelled is left half loaded', async () => {
      vi.useFakeTimers()
      const { auth, cwaFetch, fetcher } = createAuth()
      fetcher.cancelReads = vi.fn(() => true)
      fetcher.fetchRoute = vi.fn()
      cwaFetch.fetch = vi.fn().mockRejectedValue(busy(503))

      const signingOut = auth.signOut()
      await vi.runAllTimersAsync()
      await signingOut

      expect(fetcher.fetchRoute).toHaveBeenCalledExactlyOnceWith(useRoute())
    })

    test('when sign-out fails having cancelled nothing, nothing is fetched again', async () => {
      const { auth, cwaFetch, fetcher } = createAuth()
      fetcher.cancelReads = vi.fn(() => false)
      fetcher.fetchRoute = vi.fn()
      cwaFetch.fetch = vi.fn().mockRejectedValue(busy(401))

      await auth.signOut()

      expect(fetcher.fetchRoute).not.toHaveBeenCalled()
    })

    test('any other refusal, such as already being signed out, is not sent again', async () => {
      const { auth, cwaFetch } = createAuth()
      const refused = busy(401)
      cwaFetch.fetch = vi.fn().mockRejectedValue(refused)

      expect(await auth.signOut()).toBe(refused)
      expect(cwaFetch.fetch).toHaveBeenCalledOnce()
    })
  })

  describe('endSession (#620)', () => {
    test('ends a session the API has already ended without asking /logout again, and leaves an admin page for home', async () => {
      const { auth, cwaFetch, cookie, authStore } = createAuth()
      cwaFetch.fetch = vi.fn()
      cookie.value = '1'
      nuxtMockState.enabled = true
      nuxtMockState.nuxtApp = { _processingMiddleware: false }
      nuxtMockState.route = { meta: { cwa: { admin: true } } }

      await auth.endSession()

      expect(cwaFetch.fetch).not.toHaveBeenCalled()
      expect(cookie.value).toBe('0')
      expect(authStore.useStore().data.user).toBeUndefined()
      expect(nuxtMockState.routerReplace).toHaveBeenCalledWith('/')
    })
  })

  describe('refreshUser', () => {
    test('should return error AND clear session IF request fails', async () => {
      const {
        auth,
        cwaFetch,
        mercure,
        resourcesStore,
        fetcherStore,
        fetcher,
      } = createAuth()
      const mockError = new FetchError('oops')

      cwaFetch.fetch.raw = vi.fn().mockRejectedValue(mockError)

      const result = await auth.refreshUser()

      expect(result).toEqual(mockError)
      expect(cwaFetch.fetch.raw).toHaveBeenCalledWith('/me', { signal: undefined })
      expect(mercure.init).toHaveBeenCalledWith(true)
      expect(fetcherStore.useStore().clearFetches).toHaveBeenCalled()
      expect(resourcesStore.useStore().clearResources).toHaveBeenCalled()
      expect(fetcher.fetchRoute).toHaveBeenCalledWith(useRoute())
    })

    test('should throw error IF request fails AND error is not instance of FetchError', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new Error('oops')

      cwaFetch.fetch.raw = vi.fn().mockRejectedValue(mockError)

      await expect(auth.refreshUser()).rejects.toThrow(mockError)
      expect(cwaFetch.fetch.raw).toHaveBeenCalledWith('/me', { signal: undefined })
    })

    test('should return result AND assign it to user store IF request succeeds', async () => {
      const {
        auth,
        cwaFetch,
        authStore,
        apiDocumentation,
        mercure,
      } = createAuth()
      const mockResult = { _data: { name: 'test', age: 23 }, headers: { get: vi.fn(() => 'link_header') } }

      cwaFetch.fetch = { raw: vi.fn().mockResolvedValue(mockResult) }

      const result = await auth.refreshUser()

      expect(result).toEqual(mockResult._data)
      expect(cwaFetch.fetch.raw).toHaveBeenCalledWith('/me', { signal: undefined })
      expect(mockResult.headers.get).toHaveBeenCalledWith('link')
      expect(mercure.setMercureHubFromLinkHeader).toHaveBeenCalledWith('link_header')
      expect(apiDocumentation.setDocsPathFromLinkHeader).toHaveBeenCalledWith('link_header')
      expect(authStore.useStore().data.user).toEqual(mockResult._data)
    })
  })

  describe('init', () => {
    const found = { _data: { name: 'test', roles: [] }, headers: new Headers() }

    function heldCheck(cookieValue: string) {
      const created = createAuth()
      created.cookie.value = cookieValue
      // @ts-expect-error
      created.authStore.useStore().data.user = undefined
      const answers: { resolve: (value: unknown) => void, reject: (error: unknown) => void, signal?: AbortSignal }[] = []
      created.cwaFetch.fetch = vi.fn().mockResolvedValue({})
      created.cwaFetch.fetch.raw = vi.fn((_: string, { signal }: { signal?: AbortSignal }) => new Promise((resolve, reject) => {
        answers.push({ resolve, reject, signal })
        signal?.addEventListener('abort', () => reject(new FetchError('aborted')))
      }))
      return { ...created, answers, raw: created.cwaFetch.fetch.raw }
    }

    test.each([
      ['nobody is signed in', '0', undefined, 0],
      ['the user is known', '1', { name: 'test' }, 0],
      ['someone is signed in and the user is not known', '1', undefined, 1],
    ])('after the first check, when %s', async (_, cookieValue, user, requests) => {
      const { auth, cookie, authStore, cwaFetch } = createAuth()
      cookie.value = cookieValue
      authStore.useStore().data.user = user as never
      cwaFetch.fetch.raw = vi.fn().mockResolvedValue(found)
      auth.hasCheckedMeEndpointForInit = true

      await auth.init()

      expect(cwaFetch.fetch.raw).toHaveBeenCalledTimes(requests)
    })

    test.each(['0', '1'])('two calls at once share one request, cookie %s', async (cookieValue) => {
      const { auth, answers, raw } = heldCheck(cookieValue)
      const calls = Promise.all([auth.init(), auth.init()])
      answers[0]!.resolve(found)
      await calls
      await auth.init()
      expect(raw).toHaveBeenCalledTimes(1)
      expect(auth.user).toEqual(found._data)
    })

    test.each([
      ['0', CwaAuthStatus.SIGNED_OUT],
      ['1', CwaAuthStatus.SIGNED_IN],
    ])('keeps the status the server rendered while /me is held, cookie %s', async (cookieValue, status) => {
      const { auth, answers } = heldCheck(cookieValue)
      const check = auth.init()
      expect(auth.status.value).toBe(status)
      answers[0]!.resolve(found)
      await check
      expect(auth.status.value).toBe(CwaAuthStatus.SIGNED_IN)
    })

    test.each(['0', '1'])('a refusal after hydration, outside any middleware, keeps the page on screen, cookie %s', async (cookieValue) => {
      const { auth, answers, cookie, resourcesStore, fetcherStore, fetcher, mercure } = heldCheck(cookieValue)
      const check = auth.init()
      answers[0]!.reject(new FetchError('401'))
      await check
      expect(cookie.value).toBe('0')
      expect(resourcesStore.useStore().clearResources).not.toHaveBeenCalled()
      expect(fetcherStore.useStore().clearFetches).not.toHaveBeenCalled()
      expect(fetcher.fetchRoute).not.toHaveBeenCalled()
      expect(mercure.init).toHaveBeenCalledTimes(cookieValue === '1' ? 1 : 0)
    })

    test('signing in cancels a held check, which can then not sign the user out, and a guard waiting for it gets the new user', async () => {
      const { auth, answers, cookie, raw } = heldCheck('0')
      const check = auth.init()
      const signIn = auth.signIn({ username: 'a', password: 'b' })
      expect(answers[0]!.signal!.aborted).toBe(true)
      await vi.waitFor(() => expect(answers).toHaveLength(2))
      const guard = check.then(() => auth.user)
      answers[1]!.resolve(found)
      await signIn
      expect(await guard).toEqual(found._data)
      await auth.init()
      expect(raw).toHaveBeenCalledTimes(2)
      expect(cookie.value).toBe('1')
      expect(auth.user).toEqual(found._data)
    })

    test.each([
      ['already waiting when the user is refreshed', true],
      ['that starts while the user is refreshed', false],
    ])('a guard %s gets the refreshed user, not a signed-out answer', async (_, waiting) => {
      const { auth, answers } = heldCheck('1')
      auth.init()
      const refresh = waiting ? undefined : auth.refreshUser()
      const guard = auth.init().then(() => auth.user)
      const done = refresh ?? auth.refreshUser()
      await new Promise(resolve => setTimeout(resolve))
      answers[1]!.resolve(found)
      await done
      expect(await guard).toEqual(found._data)
    })

    test('a guard waiting for a refresh that fails goes on signed out, without waiting for the page to be fetched again', async () => {
      const { auth, answers, cookie, fetcher } = heldCheck('1')
      fetcher.fetchRoute.mockReturnValue(new Promise(() => undefined))
      auth.refreshUser()
      const guard = auth.init()
      answers[0]!.reject(new FetchError('401'))
      await guard
      expect(cookie.value).toBe('0')
      expect(auth.user).toBeUndefined()
    })

    test('a failed sign-in leaves the session to be checked again', async () => {
      const { auth, raw, cwaFetch } = heldCheck('0')
      const check = auth.init()
      cwaFetch.fetch.mockRejectedValue(new FetchError('401'))
      await auth.signIn({ username: 'a', password: 'wrong' })
      await check
      auth.init()
      expect(raw).toHaveBeenCalledTimes(2)
    })

    test('signing out cancels a held check, whose answer would sign them back in', async () => {
      const { auth, answers, cookie } = heldCheck('1')
      const check = auth.init()
      await Promise.all([auth.signOut(), check])
      expect(answers[0]!.signal!.aborted).toBe(true)
      expect(cookie.value).toBe('0')
      expect(auth.user).toBeUndefined()
    })
  })

  describe('user getter', () => {
    test('should return user data from store', () => {
      const { auth, authStore } = createAuth()
      const mockUser = { name: 'test' }

      authStore.useStore().data.user = mockUser

      expect(auth.user).toEqual(mockUser)
    })
  })

  describe('roles getter', () => {
    test('should return nothing IF user is NOT defined', () => {
      const { auth, authStore } = createAuth()

      // @ts-expect-error
      authStore.useStore().data.user = undefined

      expect(auth.roles).toBeUndefined()
    })

    test('should return roles BASED on user roles IF user is defined', () => {
      const { auth, authStore } = createAuth()
      const mockRoles = [CwaUserRoles.ADMIN, CwaUserRoles.SUPER_ADMIN]
      authStore.useStore().data.user = {
        roles: mockRoles,
      }

      expect(auth.roles).toEqual(mockRoles)
    })
  })

  describe('signedIn getter', () => {
    test('should return true IF status is signed in', () => {
      const { auth, cookie } = createAuth()

      cookie.value = '1'

      expect(auth.signedIn.value).toEqual(true)
    })

    test('should return true IF status is signed out', () => {
      const { auth, cookie } = createAuth()

      cookie.value = '0'

      expect(auth.signedIn.value).toEqual(false)
    })
  })

  describe('hasRole', () => {
    test('should return false IF user has no roles', () => {
      const { auth, authStore } = createAuth()

      authStore.useStore().data.user = {
        roles: null,
      }

      expect(auth.hasRole(CwaUserRoles.ADMIN)).toEqual(false)
    })

    test('should return false IF user does not have passed role', () => {
      const { auth, authStore } = createAuth()

      authStore.useStore().data.user = {
        roles: [CwaUserRoles.USER],
      }

      expect(auth.hasRole(CwaUserRoles.ADMIN)).toEqual(false)
    })

    test('should return false IF user has passed role', () => {
      const { auth, authStore } = createAuth()

      authStore.useStore().data.user = {
        roles: [CwaUserRoles.ADMIN],
      }

      expect(auth.hasRole(CwaUserRoles.ADMIN)).toEqual(true)
    })
  })

  describe('isAdmin getter: content admins, the roles /me reaches (bundle #611)', () => {
    test.each([
      ['an admin', ['ROLE_ADMIN', 'ROLE_CMS_ADMIN', 'ROLE_USER']],
      ['a content admin who is not an admin', ['ROLE_CMS_ADMIN', 'ROLE_USER']],
    ])('is true for %s', (_name, roles) => {
      const { auth, authStore } = createAuth()
      authStore.useStore().data.user = { roles }
      expect(auth.isAdmin.value).toBe(true)
    })

    test('is false for a user admin who cannot edit content', () => {
      const { auth, authStore } = createAuth()
      authStore.useStore().data.user = { roles: ['ROLE_USER_ADMIN', 'ROLE_USER'] }
      expect(auth.isAdmin.value).toBe(false)
    })

    test('should return false IF user does NOT have the admin role', () => {
      const { auth, authStore } = createAuth()

      authStore.useStore().data.user = {
        roles: [CwaUserRoles.USER],
      }

      expect(auth.isAdmin.value).toBe(false)
    })
  })

  describe('canEdit: content admins and content editors (#634)', () => {
    test.each([
      ['a content admin', ['ROLE_CMS_ADMIN', 'ROLE_CMS_EDITOR', 'ROLE_USER']],
      ['a content editor', ['ROLE_CMS_EDITOR', 'ROLE_USER']],
    ])('is true for %s', (_name, roles) => {
      const { auth, authStore } = createAuth()
      authStore.useStore().data.user = { roles }
      expect(auth.canEdit.value).toBe(true)
    })

    test.each([
      ['a user admin', ['ROLE_USER_ADMIN', 'ROLE_USER']],
      ['a user', ['ROLE_USER']],
    ])('is false for %s', (_name, roles) => {
      const { auth, authStore } = createAuth()
      authStore.useStore().data.user = { roles }
      expect(auth.canEdit.value).toBe(false)
    })

    test('a content editor is not a content admin', () => {
      const { auth, authStore } = createAuth()
      authStore.useStore().data.user = { roles: ['ROLE_CMS_EDITOR', 'ROLE_USER'] }
      expect(auth.isAdmin.value).toBe(false)
    })
  })

  describe('canPublish: /me says so, never the roles (#634)', () => {
    test('is false only when /me says canPublish is false', () => {
      const { auth, authStore } = createAuth()
      authStore.useStore().data.user = { roles: ['ROLE_CMS_ADMIN', 'ROLE_CMS_EDITOR', 'ROLE_USER'], canPublish: false }
      expect(auth.canPublish.value).toBe(false)
    })

    test.each([
      ['canPublish true', { roles: ['ROLE_CMS_EDITOR', 'ROLE_USER'], canPublish: true }],
      ['no canPublish key', { roles: ['ROLE_CMS_ADMIN', 'ROLE_USER'] }],
    ])('is true with %s', (_name, user) => {
      const { auth, authStore } = createAuth()
      authStore.useStore().data.user = user
      expect(auth.canPublish.value).toBe(true)
    })

    test('follows the user as it changes', () => {
      const { auth, authStore } = createAuth()
      const store = authStore.useStore()
      store.data = reactive({ user: undefined })
      const canPublish = auth.canPublish
      authStore.useStore().data.user = { roles: ['ROLE_CMS_EDITOR'], canPublish: true }
      expect(canPublish.value).toBe(true)
      authStore.useStore().data.user = { roles: ['ROLE_CMS_EDITOR'], canPublish: false }
      expect(canPublish.value).toBe(false)
    })
  })

  describe('loginRequest', () => {
    const credentials = { username: 'mock-user', password: 'sEcrEt' }

    test('If login successful return the result and keep loading value as true', async () => {
      const { auth, cwaFetch } = createAuth()
      const fetchResult = { success: true }
      cwaFetch.fetch = vi.fn().mockResolvedValue(fetchResult)
      const result = await auth.loginRequest(credentials)
      expect(cwaFetch.fetch).toHaveBeenCalledWith('/login', { method: 'POST', body: credentials })
      expect(auth.loading.value).toBe(true)
      expect(result).toEqual(fetchResult)
    })

    test('If fetch throws a fetch error - reset loading and return the error', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new FetchError('oops')
      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)
      const result = await auth.loginRequest(credentials)
      expect(cwaFetch.fetch).toHaveBeenCalledWith('/login', { method: 'POST', body: credentials })
      expect(auth.loading.value).toBe(false)
      expect(result).toEqual(mockError)
    })

    test('If fetch throws any other error - reset loading and throw error', async () => {
      const { auth, cwaFetch } = createAuth()
      const mockError = new Error('oops')
      cwaFetch.fetch = vi.fn().mockRejectedValue(mockError)
      await expect(auth.loginRequest(credentials)).rejects.toThrow(mockError)
      expect(cwaFetch.fetch).toHaveBeenCalledWith('/login', { method: 'POST', body: credentials })
      expect(auth.loading.value).toBe(false)
    })
  })

  describe('status getter', () => {
    test.each([
      { loading: true, authCookieValue: undefined, result: CwaAuthStatus.LOADING },
      { loading: false, authCookieValue: '1', result: CwaAuthStatus.SIGNED_IN },
      { loading: false, authCookieValue: undefined, result: CwaAuthStatus.SIGNED_OUT },
    ])('If loading is %loading', ({ loading, authCookieValue, result }) => {
      const { auth } = createAuth()
      auth.loading.value = loading
      auth.authCookie.value = authCookieValue
      expect(auth.status.value).toBe(result)
    })
  })

  describe('clearSession', () => {
    test('Clear session requirements are met', async () => {
      const {
        auth,
        authStore,
        mercure,
        fetcherStore,
        resourcesStore,
        fetcher,
        admin,
      } = createAuth()

      await auth.clearSession()

      expect(authStore.useStore().data.user).toEqual(undefined)
      expect(admin.toggleEdit).toHaveBeenCalledWith(false)
      expect(mercure.init).toHaveBeenCalledWith(true)
      expect(fetcherStore.useStore().clearFetches).toHaveBeenCalled()
      expect(resourcesStore.useStore().clearResources).toHaveBeenCalled()
      expect(fetcher.fetchRoute).toHaveBeenCalledWith(useRoute())
    })

    test('should return early WITHOUT clearing resources IF processing middleware', async () => {
      const {
        auth,
        authStore,
        mercure,
        fetcherStore,
        resourcesStore,
        fetcher,
        admin,
        cookie,
      } = createAuth()

      cookie.value = '0'
      nuxtMockState.enabled = true
      nuxtMockState.nuxtApp = { _processingMiddleware: true }

      await auth.clearSession()

      expect(authStore.useStore().data.user).toEqual(undefined)
      expect(cookie.value).toBe('0')
      expect(admin.toggleEdit).toHaveBeenCalledWith(false)

      expect(mercure.init).not.toHaveBeenCalled()
      expect(fetcherStore.useStore().clearFetches).not.toHaveBeenCalled()
      expect(resourcesStore.useStore().clearResources).not.toHaveBeenCalled()
      expect(fetcher.fetchRoute).not.toHaveBeenCalled()
    })

    test('reconnects Mercure while processing middleware when a session ended, so a signed-out browser never keeps a connection authorised with the old grants', async () => {
      const {
        auth,
        mercure,
        fetcherStore,
        resourcesStore,
        fetcher,
        cookie,
      } = createAuth()

      cookie.value = '1'
      nuxtMockState.enabled = true
      nuxtMockState.nuxtApp = { _processingMiddleware: true }

      await auth.clearSession()

      expect(mercure.init).toHaveBeenCalledWith(true)
      expect(fetcherStore.useStore().clearFetches).not.toHaveBeenCalled()
      expect(resourcesStore.useStore().clearResources).not.toHaveBeenCalled()
      expect(fetcher.fetchRoute).not.toHaveBeenCalled()
    })

    test('does not reconnect Mercure while processing middleware when no session ended, so an anonymous visitor\'s first /me does not restart the connection', async () => {
      const { auth, mercure, cookie } = createAuth()

      cookie.value = '0'
      nuxtMockState.enabled = true
      nuxtMockState.nuxtApp = { _processingMiddleware: true }

      await auth.clearSession()

      expect(mercure.init).not.toHaveBeenCalled()
    })

    test('should treat throwing useNuxtApp as processing middleware AND return early', async () => {
      const {
        auth,
        mercure,
        fetcherStore,
        resourcesStore,
        fetcher,
        cookie,
      } = createAuth()

      cookie.value = '0'
      nuxtMockState.enabled = true
      nuxtMockState.nuxtAppThrows = true

      await auth.clearSession()

      expect(mercure.init).not.toHaveBeenCalled()
      expect(fetcherStore.useStore().clearFetches).not.toHaveBeenCalled()
      expect(resourcesStore.useStore().clearResources).not.toHaveBeenCalled()
      expect(fetcher.fetchRoute).not.toHaveBeenCalled()
    })

    test('should redirect to root WITHOUT fetching route IF current route is an admin route', async () => {
      const {
        auth,
        mercure,
        fetcherStore,
        resourcesStore,
        fetcher,
      } = createAuth()

      nuxtMockState.enabled = true
      nuxtMockState.nuxtApp = { _processingMiddleware: false }
      nuxtMockState.route = { meta: { cwa: { admin: true } } }
      const replaceSpy = nuxtMockState.routerReplace

      await auth.clearSession()

      expect(mercure.init).toHaveBeenCalledWith(true)
      expect(fetcherStore.useStore().clearFetches).toHaveBeenCalled()
      expect(resourcesStore.useStore().clearResources).toHaveBeenCalled()
      expect(replaceSpy).toHaveBeenCalledWith('/')
      expect(fetcher.fetchRoute).not.toHaveBeenCalled()
    })

    test('resolves useNuxtApp, useRoute and useRouter through the captured app', async () => {
      const capturedApp = createCapturedApp(false)
      const { auth, fetcher } = createAuthWithCapturedApp(capturedApp, { _processingMiddleware: false })
      nuxtMockState.route = { meta: { cwa: { admin: true } } }
      nuxtMockState.calls = []

      await auth.clearSession()

      expect(capturedApp.runWithContext).toHaveBeenCalled()
      expect(nuxtMockState.calls.map(call => call.name)).toEqual(['useNuxtApp', 'useRoute', 'useRouter'])
      expect(nuxtMockState.calls.every(call => call.inContext)).toBe(true)
      expect(nuxtMockState.routerReplace).toHaveBeenCalledWith('/')
      expect(fetcher.fetchRoute).not.toHaveBeenCalled()
    })

    test('resolves the route to re-fetch through the captured app', async () => {
      const capturedApp = createCapturedApp(false)
      const { auth, fetcher } = createAuthWithCapturedApp(capturedApp, { _processingMiddleware: false })
      nuxtMockState.calls = []

      await auth.clearSession()

      expect(capturedApp.runWithContext).toHaveBeenCalled()
      expect(nuxtMockState.calls.map(call => call.name)).toEqual(['useNuxtApp', 'useRoute'])
      expect(nuxtMockState.calls.every(call => call.inContext)).toBe(true)
      expect(fetcher.fetchRoute).toHaveBeenCalledWith(nuxtMockState.route)
    })

    test('returns early when the captured app is processing middleware and another app is not', async () => {
      const capturedApp = createCapturedApp(true)
      const { auth, mercure, fetcher, cookie } = createAuthWithCapturedApp(capturedApp, { _processingMiddleware: false })
      cookie.value = '0'

      await auth.clearSession()

      expect(mercure.init).not.toHaveBeenCalled()
      expect(fetcher.fetchRoute).not.toHaveBeenCalled()
      expect(capturedApp.runWithContext).toHaveBeenCalled()
    })

    test('carries on when another app is processing middleware and the captured app is not', async () => {
      const capturedApp = createCapturedApp(false)
      const { auth, mercure, fetcher } = createAuthWithCapturedApp(capturedApp, { _processingMiddleware: true })

      await auth.clearSession()

      expect(mercure.init).toHaveBeenCalledWith(true)
      expect(fetcher.fetchRoute).toHaveBeenCalledWith(nuxtMockState.route)
      expect(capturedApp.runWithContext).toHaveBeenCalled()
    })
  })
})

describe('Auth session end handler', () => {
  function createAuthWithHandler(handler: () => unknown = vi.fn()) {
    const created = createAuth()
    const onUnauthorised = vi.fn(() => vi.fn())
    Object.assign(created.cwaFetch, { onUnauthorised })
    created.auth.onSessionEnd(handler)
    return { ...created, handler, onUnauthorised }
  }

  test('signing out while signed in calls the handler', async () => {
    const { auth, cwaFetch, cookie, handler } = createAuthWithHandler()
    cookie.value = '1'
    cwaFetch.fetch = vi.fn().mockResolvedValue({ success: true })

    await auth.signOut()

    expect(handler).toHaveBeenCalledTimes(1)
    expect(cookie.value).toBe('0')
  })

  test('a /me 401 while the cookie is 1 calls the handler', async () => {
    const { auth, cwaFetch, cookie, handler } = createAuthWithHandler()
    cookie.value = '1'
    cwaFetch.fetch.raw = vi.fn().mockRejectedValue(new FetchError('401'))

    await auth.refreshUser()

    expect(handler).toHaveBeenCalledTimes(1)
  })

  test('a session refused for want of its second factor (#657) ends once, signed out, and is not checked again', async () => {
    const { auth, cwaFetch, cookie, handler } = createAuthWithHandler()
    cookie.value = '1'
    const refused = Object.assign(new FetchError('401'), { statusCode: 401, data: { title: 'An error occurred', status: 401, detail: 'Sign in again with your second factor.' } })
    cwaFetch.fetch.raw = vi.fn().mockRejectedValue(refused)

    await auth.init()
    await auth.init()

    expect(cwaFetch.fetch.raw).toHaveBeenCalledOnce()
    expect(handler).toHaveBeenCalledOnce()
    expect(cookie.value).toBe('0')
    expect(auth.user).toBeUndefined()
  })

  test('an anonymous /me 401 does not call the handler', async () => {
    const { auth, cwaFetch, cookie, handler } = createAuthWithHandler()
    cookie.value = '0'
    cwaFetch.fetch.raw = vi.fn().mockRejectedValue(new FetchError('401'))

    await auth.refreshUser()

    expect(handler).not.toHaveBeenCalled()
  })

  test('the handler is called while middleware is processing, before the early return', async () => {
    const { auth, cookie, handler, fetcher } = createAuthWithHandler()
    cookie.value = '1'
    nuxtMockState.enabled = true
    nuxtMockState.nuxtApp = { _processingMiddleware: true }

    await auth.clearSession()

    expect(handler).toHaveBeenCalledTimes(1)
    expect(fetcher.fetchRoute).not.toHaveBeenCalled()
  })

  test('a handler that throws never fails sign-out', async () => {
    const { auth, cwaFetch, cookie } = createAuthWithHandler(() => {
      throw new Error('boom')
    })
    cookie.value = '1'
    const mockResult = { success: true }
    cwaFetch.fetch = vi.fn().mockResolvedValue(mockResult)

    await expect(auth.signOut()).resolves.toEqual(mockResult)
    expect(cookie.value).toBe('0')
  })

  test('a handler that rejects or never settles does not block sign-out', async () => {
    const rejecting = createAuthWithHandler(() => Promise.reject(new Error('boom')))
    rejecting.cookie.value = '1'
    rejecting.cwaFetch.fetch = vi.fn().mockResolvedValue({ success: true })
    await expect(rejecting.auth.signOut()).resolves.toEqual({ success: true })

    const pending = createAuthWithHandler(() => new Promise(() => undefined))
    pending.cookie.value = '1'
    pending.cwaFetch.fetch = vi.fn().mockResolvedValue({ success: true })
    await expect(pending.auth.signOut()).resolves.toEqual({ success: true })
    expect(pending.cookie.value).toBe('0')
  })

  test('a browser 401 calls the handler only while signed in, without signing out', async () => {
    const { auth, cookie, handler, onUnauthorised } = createAuthWithHandler()
    const clearSessionSpy = vi.spyOn(auth, 'clearSession')
    expect(onUnauthorised).toHaveBeenCalledTimes(1)
    const unauthorised = onUnauthorised.mock.calls[0][0]

    cookie.value = '0'
    unauthorised()
    expect(handler).not.toHaveBeenCalled()

    cookie.value = '1'
    unauthorised()
    expect(handler).toHaveBeenCalledTimes(1)
    expect(clearSessionSpy).not.toHaveBeenCalled()
    expect(cookie.value).toBe('1')
  })

  test('every handler hears a session end until it is removed, through one 401 listener', async () => {
    const { auth, cookie, handler, onUnauthorised } = createAuthWithHandler()
    const second = vi.fn()
    const removeSecond = auth.onSessionEnd(second)
    expect(onUnauthorised).toHaveBeenCalledTimes(1)
    const unauthorised = onUnauthorised.mock.calls[0][0]
    cookie.value = '1'

    unauthorised()
    removeSecond()
    unauthorised()

    expect(handler).toHaveBeenCalledTimes(2)
    expect(second).toHaveBeenCalledOnce()
  })

  test('removing the last session end handler stops listening for 401s', () => {
    const created = createAuth()
    const stopWatching = vi.fn()
    const onUnauthorised = vi.fn(() => stopWatching)
    Object.assign(created.cwaFetch, { onUnauthorised })
    const removeFirst = created.auth.onSessionEnd(vi.fn())
    const removeSecond = created.auth.onSessionEnd(vi.fn())
    expect(onUnauthorised).toHaveBeenCalledOnce()

    removeFirst()
    expect(stopWatching).not.toHaveBeenCalled()
    removeSecond()
    expect(stopWatching).toHaveBeenCalledOnce()
  })

  test('a signed-in session ending during the server render records sessionEnded', async () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })
    const { auth, cwaFetch, cookie, authStore } = createAuth()
    cookie.value = '1'
    nuxtMockState.enabled = true
    nuxtMockState.nuxtApp = { _processingMiddleware: true }
    cwaFetch.fetch.raw = vi.fn().mockRejectedValue(new FetchError('401'))

    await auth.refreshUser()

    expect(authStore.useStore().data.sessionEnded).toBe(true)
  })

  test('an anonymous server render does not record sessionEnded', async () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })
    const { auth, cwaFetch, cookie, authStore } = createAuth()
    cookie.value = '0'
    nuxtMockState.enabled = true
    nuxtMockState.nuxtApp = { _processingMiddleware: true }
    cwaFetch.fetch.raw = vi.fn().mockRejectedValue(new FetchError('401'))

    await auth.refreshUser()

    expect(authStore.useStore().data.sessionEnded).not.toBe(true)
  })

  test('a session ending in the browser does not record sessionEnded', async () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: true, isServer: false })
    const { auth, cookie, authStore, handler } = createAuthWithHandler()
    cookie.value = '1'
    nuxtMockState.enabled = true
    nuxtMockState.nuxtApp = { _processingMiddleware: true }

    await auth.clearSession()

    expect(handler).toHaveBeenCalledTimes(1)
    expect(authStore.useStore().data.sessionEnded).not.toBe(true)
  })

  test('registering a handler after the server recorded sessionEnded calls it once and resets the flag', () => {
    const created = createAuth()
    Object.assign(created.cwaFetch, { onUnauthorised: vi.fn() })
    const data = created.authStore.useStore().data as { sessionEnded?: boolean }
    data.sessionEnded = true
    const handler = vi.fn()

    created.auth.onSessionEnd(handler)

    expect(handler).toHaveBeenCalledTimes(1)
    expect(data.sessionEnded).toBe(false)

    created.auth.onSessionEnd(handler)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  test('registering a handler without a server-recorded session end calls nothing', () => {
    const created = createAuth()
    Object.assign(created.cwaFetch, { onUnauthorised: vi.fn() })
    const data = created.authStore.useStore().data as { sessionEnded?: boolean }
    data.sessionEnded = false
    const handler = vi.fn()

    created.auth.onSessionEnd(handler)

    expect(handler).not.toHaveBeenCalled()
  })
})

describe('sign-in and sign-out events for apps and extensions (#487)', () => {
  function appWithHooks() {
    const app = createCapturedApp(true)
    app.callHook = vi.fn().mockResolvedValue(undefined)
    return app
  }

  test('a successful sign-in calls cwa:auth:signed-in with the signed-in user, on the app captured when Auth was built', async () => {
    const app = appWithHooks()
    const { auth } = createAuthWithCapturedApp(app, appWithHooks())
    const user = { '@id': '/users/1' }
    vi.spyOn(auth as any, 'loginRequest').mockResolvedValue(undefined)
    vi.spyOn(auth, 'refreshUser').mockResolvedValue(user as never)

    await auth.signIn({ username: 'a', password: 'b' })

    expect(app.callHook).toHaveBeenCalledWith('cwa:auth:signed-in', { user, method: 'password' })
  })

  describe('a provider sign-in, remembered in sessionStorage when its button was pressed', () => {
    const user = { '@id': '/users/1' }
    const github = { provider: 'github', name: 'GitHub' }

    function remember(at = Date.now()) {
      sessionStorage.setItem(SSO_SIGN_IN_KEY, JSON.stringify({ ...github, at }))
    }

    function browserAuth() {
      vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: true, isServer: false })
      const app = appWithHooks()
      const created = createAuthWithCapturedApp(app, appWithHooks())
      created.cwaFetch.fetch.raw = vi.fn().mockResolvedValue({ _data: user, headers: new Headers() })
      return { app, ...created }
    }

    afterEach(() => {
      sessionStorage.clear()
    })

    test('that lands on its redirect already signed in calls cwa:auth:signed-in once, naming the provider, when the session check finds the user', async () => {
      remember()
      const { auth, app } = browserAuth()

      await auth.init()

      expect(app.callHook.mock.calls).toEqual([['cwa:auth:signed-in', { user, method: github }]])
      expect(sessionStorage.getItem(SSO_SIGN_IN_KEY)).toBeNull()
    })

    test('is heard once: a reload of the same tab finds the session with nothing remembered and calls nothing', async () => {
      remember()
      await browserAuth().auth.init()

      const { auth, app } = browserAuth()
      await auth.init()

      expect(app.callHook).not.toHaveBeenCalled()
    })

    test('an ordinary load of an existing session calls nothing', async () => {
      const { auth, app } = browserAuth()

      await auth.init()

      expect(app.callHook).not.toHaveBeenCalled()
    })

    test('is heard when the user is loaded by refreshUser rather than the first check', async () => {
      remember()
      const { auth, app } = browserAuth()

      await auth.refreshUser()

      expect(app.callHook.mock.calls).toEqual([['cwa:auth:signed-in', { user, method: github }]])
    })

    test('that stops at the code step keeps the provider until the code signs in, and then names it', async () => {
      remember()
      const { auth, app, cwaFetch } = browserAuth()
      cwaFetch.fetch.raw = vi.fn().mockRejectedValueOnce(new FetchError('401')).mockResolvedValue({ _data: user, headers: new Headers() })

      await auth.init()
      expect(app.callHook).not.toHaveBeenCalled()

      await auth.completeSignIn()

      expect(app.callHook.mock.calls).toEqual([['cwa:auth:signed-in', { user, method: github }]])
      expect(sessionStorage.getItem(SSO_SIGN_IN_KEY)).toBeNull()
    })

    test('a password sign-in after an abandoned provider sign-in is a password sign-in', async () => {
      remember()
      const { auth, app } = browserAuth()
      vi.spyOn(auth as any, 'loginRequest').mockResolvedValue(undefined)

      await auth.signIn({ username: 'a', password: 'b' })

      expect(app.callHook.mock.calls).toEqual([['cwa:auth:signed-in', { user, method: 'password' }]])
    })

    test('a password sign-in that stops at the code step is still a password sign-in once the code signs in', async () => {
      remember()
      const { auth, app } = browserAuth()
      vi.spyOn(auth as any, 'loginRequest').mockResolvedValue({ twoFactor: { methods: ['totp'] } })

      await auth.signIn({ username: 'a', password: 'b' })
      await auth.completeSignIn()

      expect(app.callHook.mock.calls).toEqual([['cwa:auth:signed-in', { user, method: 'password' }]])
    })

    test('one remembered more than 10 minutes ago was abandoned, so a session found later calls nothing', async () => {
      remember(Date.now() - 10 * 60 * 1000 - 1)
      const { auth, app } = browserAuth()

      await auth.init()

      expect(app.callHook).not.toHaveBeenCalled()
      expect(sessionStorage.getItem(SSO_SIGN_IN_KEY)).toBeNull()
    })

    test('the server render never reads or clears it, so the browser still hears the landing', async () => {
      remember()
      vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })
      const app = appWithHooks()
      const { auth, cwaFetch } = createAuthWithCapturedApp(app, appWithHooks())
      cwaFetch.fetch.raw = vi.fn().mockResolvedValue({ _data: user, headers: new Headers() })

      await auth.init()

      expect(app.callHook).not.toHaveBeenCalled()
      expect(sessionStorage.getItem(SSO_SIGN_IN_KEY)).not.toBeNull()
    })
  })

  test('a sign-in whose user cannot be loaded calls no event', async () => {
    const app = appWithHooks()
    const { auth } = createAuthWithCapturedApp(app, appWithHooks())
    vi.spyOn(auth as any, 'loginRequest').mockResolvedValue(undefined)
    vi.spyOn(auth, 'refreshUser').mockResolvedValue(new FetchError('401') as never)

    await auth.signIn({ username: 'a', password: 'b' })

    expect(app.callHook).not.toHaveBeenCalled()
  })

  test('a sign-in that loads no user calls no event', async () => {
    const app = appWithHooks()
    const { auth } = createAuthWithCapturedApp(app, appWithHooks())
    vi.spyOn(auth as any, 'loginRequest').mockResolvedValue(undefined)
    vi.spyOn(auth, 'refreshUser').mockResolvedValue(undefined)

    await auth.signIn({ username: 'a', password: 'b' })

    expect(app.callHook).not.toHaveBeenCalled()
  })

  test('a session ending in the browser calls cwa:auth:signed-out once, and only for a session that was signed in', async () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: true, isServer: false })
    const app = appWithHooks()
    const { auth, cookie } = createAuthWithCapturedApp(app, appWithHooks())
    cookie.value = '1'

    await (auth as any).clearSession()
    await (auth as any).clearSession()

    expect(app.callHook.mock.calls).toEqual([['cwa:auth:signed-out']])
  })

  test('a session ending during the server render calls no event, since the page then loads signed out', async () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })
    const app = appWithHooks()
    const { auth, cookie } = createAuthWithCapturedApp(app, appWithHooks())
    cookie.value = '1'

    await (auth as any).clearSession()

    expect(app.callHook).not.toHaveBeenCalled()
  })

  describe.each([
    ['rejects', () => Promise.reject(new Error('shop broke')), true],
    ['throws at once, as a synchronous handler does with asyncCallHook off', () => {
      throw new Error('shop broke')
    }, true],
    ['returns nothing, as with asyncCallHook off and no asynchronous handler', () => undefined, false],
    ['never finishes', () => new Promise(() => {}), false],
  ])('when the hook call %s', (_, callHook, logged) => {
    test('signing in still returns the user, and a failure is logged', async () => {
      const app = appWithHooks()
      app.callHook = vi.fn(callHook)
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
      const { auth } = createAuthWithCapturedApp(app, appWithHooks())
      const user = { '@id': '/users/1' }
      vi.spyOn(auth as any, 'loginRequest').mockResolvedValue(undefined)
      vi.spyOn(auth, 'refreshUser').mockResolvedValue(user as never)

      await expect(auth.signIn({ username: 'a', password: 'b' })).resolves.toBe(user)
      await flushPromises()

      expect(app.callHook).toHaveBeenCalledTimes(1)
      expect(error.mock.calls).toEqual(logged ? [[new Error('shop broke')]] : [])
    })

    test('a session ending still runs to its end, and a failure is logged', async () => {
      vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: true, isServer: false })
      const app = appWithHooks()
      app.callHook = vi.fn(callHook)
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
      const { auth, cookie, mercure } = createAuthWithCapturedApp(app, appWithHooks())
      cookie.value = '1'

      await (auth as any).clearSession()
      await flushPromises()

      expect(app.callHook).toHaveBeenCalledTimes(1)
      expect(mercure.init).toHaveBeenCalledWith(true)
      expect(error.mock.calls).toEqual(logged ? [[new Error('shop broke')]] : [])
    })
  })
})

describe('a signed-in session that must set up two-factor sign-in (#657)', () => {
  const refused = (statusCode: number, data: unknown) => Object.assign(new FetchError(String(statusCode)), { statusCode, data })
  const enrolment = () => refused(403, { reason: 'two_factor_enrolment_required' })
  const known = { '@id': '/users/1', 'username': 'admin', 'roles': ['ROLE_CMS_ADMIN'] }

  function signedIn(user: unknown) {
    const created = createAuth()
    created.cookie.value = '1'
    created.authStore.useStore().data.user = user as never
    return created
  }

  test.each([
    ['refreshing the user', (auth: Auth) => auth.refreshUser({ hold: false })],
    ['the first check after the page loads', (auth: Auth) => auth.init()],
  ])('%s keeps the known user, the edit mode and the page, so the setup can cover it', async (_, request) => {
    const { auth, cwaFetch, cookie, resourcesStore, fetcherStore, fetcher, admin } = signedIn(known)
    cwaFetch.fetch.raw = vi.fn().mockRejectedValue(enrolment())

    await request(auth)

    expect(cwaFetch.fetch.raw).toHaveBeenCalledOnce()
    expect(cookie.value).toBe('1')
    expect(auth.user).toBe(known)
    expect(admin.toggleEdit).not.toHaveBeenCalled()
    expect(resourcesStore.useStore().clearResources).not.toHaveBeenCalled()
    expect(fetcherStore.useStore().clearFetches).not.toHaveBeenCalled()
    expect(fetcher.fetchRoute).not.toHaveBeenCalled()
  })

  test.each([
    ['a 403 for another reason', refused(403, { reason: 'use_disable' })],
    ['a 401 with the same reason', refused(401, { reason: 'two_factor_enrolment_required' })],
  ])('%s still ends the session', async (_, error) => {
    const { auth, cwaFetch, cookie } = signedIn(known)
    cwaFetch.fetch.raw = vi.fn().mockRejectedValue(error)

    await auth.refreshUser({ hold: false })

    expect(cookie.value).toBe('0')
    expect(auth.user).toBeUndefined()
  })

  test('with no user known there is nothing to keep, so the session is ended and the setup leads to the sign-in page', async () => {
    const { auth, cwaFetch, cookie } = signedIn(undefined)
    cwaFetch.fetch.raw = vi.fn().mockRejectedValue(enrolment())

    await auth.init()

    expect(cookie.value).toBe('0')
    expect(auth.user).toBeUndefined()
  })

  test('the server render that is answered with it finishes signed out, for the browser to show the setup', async () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })
    const { auth, cwaFetch, cookie, authStore } = signedIn(undefined)
    nuxtMockState.enabled = true
    nuxtMockState.nuxtApp = { _processingMiddleware: true }
    cwaFetch.fetch.raw = vi.fn().mockRejectedValue(enrolment())

    await expect(auth.init()).resolves.toBeUndefined()

    expect(cookie.value).toBe('0')
    expect(authStore.useStore().data.user).toBeUndefined()
  })

  test('nothing asks for the setup until a request is refused for it, and the setup clears it', () => {
    const { auth } = createAuth()
    expect(auth.twoFactorEnrolmentRequired).toBe(false)
    auth.twoFactorEnrolmentRequired = true
    expect(auth.twoFactorEnrolmentRequired).toBe(true)
    auth.twoFactorEnrolmentRequired = false
    expect(auth.twoFactorEnrolmentRequired).toBe(false)
  })
})
