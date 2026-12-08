// @vitest-environment nuxt
import { describe, expect, test, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import type { FetchError } from 'ofetch'
import { createFetchError } from 'ofetch'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import * as cwaComposable from '#cwa/composables/cwa'
import { useCwaLogin } from '#cwa/composables/login'

// `vi.mock('#imports')` does NOT intercept — see #265. Use mockNuxtImport.
const mockNavigateTo = vi.hoisted(() => vi.fn())
mockNuxtImport('navigateTo', () => mockNavigateTo)

const mockRoute = vi.hoisted(() => ({ path: '/sign-in', query: {} as Record<string, unknown> }))
mockNuxtImport('useRoute', () => () => mockRoute)

vi.mock('#build/cwa-login-path', () => ({ loginPath: '/sign-in' }))

function makeFetchError(opts: { status?: number, message?: string, statusMessage?: string, request?: string } = {}): FetchError {
  return createFetchError({
    request: opts.request ?? 'https://api.example.com/login',
    options: { method: 'POST' },
    response: {
      status: opts.status ?? 401,
      statusText: opts.statusMessage ?? '',
      _data: opts.message ? { message: opts.message } : {},
    },
  })
}

describe('useCwaLogin', () => {
  const mockAuth = {
    signIn: vi.fn(),
  }
  const mockCwa = { auth: mockAuth }

  beforeEach(() => {
    vi.spyOn(cwaComposable, 'useCwa').mockReturnValue(mockCwa)
    mockNavigateTo.mockReset()
    mockAuth.signIn.mockReset()
    mockRoute.path = '/sign-in'
    mockRoute.query = {}
  })

  test('initial state', () => {
    const { credentials, error, submitting } = useCwaLogin()
    expect(credentials.username).toBe('')
    expect(credentials.password).toBe('')
    expect(error.value).toBeUndefined()
    expect(submitting.value).toBe(false)
  })

  test('signIn sets submitting during call and clears after', async () => {
    let capturedSubmitting: boolean | undefined
    mockAuth.signIn.mockImplementation(async () => {
      capturedSubmitting = true
      return { '@id': '/users/1' }
    })

    const { signIn, submitting } = useCwaLogin()
    await signIn()

    expect(capturedSubmitting).toBe(true)
    expect(submitting.value).toBe(false)
  })

  test('signing in goes home in place of the login page, so Back never returns to it (#539)', async () => {
    mockAuth.signIn.mockResolvedValue({ '@id': '/user/1' })
    const { signIn } = useCwaLogin()
    await signIn()
    expect(mockNavigateTo).toHaveBeenCalledWith('/', { replace: true })
  })

  test.each([
    ['replaces the login page in the history', '/sign-in', true],
    ['replaces the login page opened with a trailing slash', '/sign-in/', true],
    ['keeps the page a header or modal form is on in the history', '/products', false],
    ['keeps a /login page that is not the login page in the history', '/login', false],
  ])('signing in %s (#539)', async (_, path, replace) => {
    mockRoute.path = path
    mockAuth.signIn.mockResolvedValue({ '@id': '/users/1' })
    await useCwaLogin({ redirect: '/members' }).signIn()
    expect(mockNavigateTo).toHaveBeenCalledExactlyOnceWith('/members', { replace })
  })

  describe('sign-in failures are explained in plain words, never in the server\'s', () => {
    test('a 401 from the login request is wrong credentials, whatever the server says', async () => {
      mockAuth.signIn.mockResolvedValue(makeFetchError({ status: 401, message: 'Bad credentials, please verify that your username/password are correctly set.' }))
      const { signIn, error } = useCwaLogin()
      await signIn()
      expect(error.value).toBe('Invalid credentials.')
    })

    test.each([
      ['https://api.example.com/me'],
      ['https://api.example.com/_api/me'],
    ])('a 401 once signed in (%s) is the sign-in cookie not being kept', async (request) => {
      mockAuth.signIn.mockResolvedValue(makeFetchError({ status: 401, message: 'JWT Token not found', request }))
      const { signIn, error } = useCwaLogin()
      await signIn()
      expect(error.value).toBe('We couldn\'t keep you signed in. Your browser didn\'t store the sign-in cookie; check the site\'s cookie settings or try again.')
    })

    test.each([
      [makeFetchError({ status: 500, message: 'SQLSTATE[HY000] [2002] Connection refused' })],
      [makeFetchError({ status: 400, message: 'The key "username" must be provided.' })],
      [makeFetchError({ status: 503, statusMessage: 'Service Unavailable' })],
      [createFetchError({ request: 'https://api.example.com/login', options: {}, error: new TypeError('Failed to fetch') })],
    ])('any other failure is a generic line (%#)', async (failure) => {
      mockAuth.signIn.mockResolvedValue(failure)
      const { signIn, error } = useCwaLogin()
      await signIn()
      expect(error.value).toBe('We couldn\'t sign you in. Please try again.')
    })
  })

  describe('redirect target (#271)', () => {
    beforeEach(() => {
      mockAuth.signIn.mockResolvedValue({ '@id': '/user/1' })
    })

    test('follows the `redirect` query parameter when there is one', async () => {
      mockRoute.query = { redirect: '/conference/programme' }
      const { signIn } = useCwaLogin()
      await signIn()
      expect(mockNavigateTo).toHaveBeenCalledWith('/conference/programme', { replace: true })
    })

    test('an explicit redirect option beats the query parameter', async () => {
      mockRoute.query = { redirect: '/from-query' }
      const { signIn } = useCwaLogin({ redirect: '/from-option' })
      await signIn()
      expect(mockNavigateTo).toHaveBeenCalledWith('/from-option', { replace: true })
    })

    test('the redirect option can be a getter, resolved at sign-in time', async () => {
      let target = '/first'
      const { signIn } = useCwaLogin({ redirect: () => target })
      target = '/second'
      await signIn()
      expect(mockNavigateTo).toHaveBeenCalledWith('/second', { replace: true })
    })

    test('the redirect option can be a ref, resolved at sign-in time', async () => {
      const target = ref('/first')
      const { signIn } = useCwaLogin({ redirect: target })
      target.value = '/second'
      await signIn()
      expect(mockNavigateTo).toHaveBeenCalledWith('/second', { replace: true })
    })

    test('an undefined redirect option falls back to the query parameter', async () => {
      mockRoute.query = { redirect: '/from-query' }
      const { signIn } = useCwaLogin({ redirect: undefined })
      await signIn()
      expect(mockNavigateTo).toHaveBeenCalledWith('/from-query', { replace: true })
    })

    test.each([
      ['an absolute external url', 'https://evil.example.com/steal'],
      ['a protocol-relative url', '//evil.example.com/steal'],
      ['a backslash-escaped url', '/\\evil.example.com'],
      ['a relative path', 'dashboard'],
      ['an empty string', ''],
    ])('ignores %s and falls back to "/"', async (_label, target) => {
      mockRoute.query = { redirect: target }
      const { signIn } = useCwaLogin()
      await signIn()
      expect(mockNavigateTo).toHaveBeenCalledWith('/', { replace: true })
    })

    test('ignores a repeated query parameter (array) and falls back to "/"', async () => {
      mockRoute.query = { redirect: ['/one', '/two'] }
      const { signIn } = useCwaLogin()
      await signIn()
      expect(mockNavigateTo).toHaveBeenCalledWith('/', { replace: true })
    })

    test('does not redirect at all when sign-in fails', async () => {
      mockRoute.query = { redirect: '/conference' }
      mockAuth.signIn.mockResolvedValue(makeFetchError({ message: 'Invalid credentials' }))
      const { signIn } = useCwaLogin()
      await signIn()
      expect(mockNavigateTo).not.toHaveBeenCalled()
    })
  })

  test('signIn clears previous error before each attempt', async () => {
    mockAuth.signIn.mockResolvedValueOnce(makeFetchError({ message: 'First error' }))
    mockAuth.signIn.mockResolvedValueOnce({ '@id': '/users/1' })
    const { signIn, error } = useCwaLogin()
    await signIn()
    expect(error.value).toBe('Invalid credentials.')
    await signIn()
    expect(error.value).toBeUndefined()
  })
})
