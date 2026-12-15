// @vitest-environment nuxt
import { describe, expect, test, vi, beforeEach } from 'vitest'
import { ref, defineComponent, h } from 'vue'
import type { FetchError } from 'ofetch'
import { createFetchError } from 'ofetch'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises, mount } from '@vue/test-utils'
import * as cwaComposable from '#cwa/composables/public/cwa'
import { useCwaLogin } from '#cwa/composables/public/cwa-login'
import { SSO_SIGN_IN_KEY } from '#cwa/api/auth/auth'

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
    completeSignIn: vi.fn(),
  }
  const mockFetch = vi.fn()
  const mockCwa = { auth: mockAuth, cwaFetch: { fetch: mockFetch } }

  beforeEach(() => {
    vi.spyOn(cwaComposable, 'useCwa').mockReturnValue(mockCwa)
    mockNavigateTo.mockReset()
    mockAuth.signIn.mockReset()
    mockAuth.completeSignIn.mockReset()
    mockFetch.mockReset()
    mockRoute.path = '/sign-in'
    mockRoute.query = {}
    sessionStorage.clear()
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

  test('a sign-in that must keep the page it is on, stayOnPage, tells onSignedIn and goes nowhere, after the password or a code', async () => {
    const onSignedIn = vi.fn()
    mockAuth.signIn.mockResolvedValue({ '@id': '/user/1' })
    await useCwaLogin({ onSignedIn, stayOnPage: true }).signIn()
    mockAuth.completeSignIn.mockResolvedValue({ '@id': '/user/1' })
    await useCwaLogin({ onSignedIn, stayOnPage: true }).finishSignIn()
    expect(onSignedIn).toHaveBeenCalledTimes(2)
    expect(mockNavigateTo).not.toHaveBeenCalled()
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

  test('onSignedIn hears a finished sign-in once, before it leaves, and never a refused one', async () => {
    const order: string[] = []
    const onSignedIn = vi.fn(() => order.push('signedIn'))
    mockNavigateTo.mockImplementation(() => order.push('navigate'))
    mockAuth.signIn.mockResolvedValueOnce(makeFetchError({ status: 401 }))
    const login = useCwaLogin({ onSignedIn })
    await login.signIn()
    expect(onSignedIn).not.toHaveBeenCalled()
    mockAuth.signIn.mockResolvedValueOnce({ twoFactor: { methods: ['totp'] } })
    await login.signIn()
    expect(onSignedIn).not.toHaveBeenCalled()
    mockAuth.completeSignIn.mockResolvedValue({ '@id': '/users/1' })
    login.code.value = '123456'
    await login.verify()
    expect(order).toEqual(['signedIn', 'navigate'])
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

    test('too many wrong passwords says so, and how long to wait', async () => {
      mockAuth.signIn.mockResolvedValue(createFetchError({
        request: 'https://api.example.com/login',
        options: { method: 'POST' },
        response: Object.assign(new Response(null, { status: 429, headers: { 'Retry-After': '600' } }), { _data: { title: 'An error occurred', status: 429, detail: 'Too many password attempts. Try again later.', reason: 'too_many_attempts' } }),
      } as any))
      const { signIn, error } = useCwaLogin()
      await signIn()
      expect(error.value).toBe('Too many wrong passwords. Try again in 10 minutes.')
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

  describe('the second factor (#657)', () => {
    function refusedWith(status: number, data: unknown, headers: Record<string, string> = {}) {
      return createFetchError({
        request: 'https://api.example.com/2fa/verify',
        options: { method: 'POST' },
        response: Object.assign(new Response(null, { status, headers }), { _data: data }),
      } as any)
    }

    async function atCodeStep(methods = ['totp', 'recovery'], trustedDeviceDays?: number) {
      mockAuth.signIn.mockResolvedValue({ twoFactor: { methods, ...(trustedDeviceDays === undefined ? {} : { trustedDeviceDays }) } })
      const login = useCwaLogin({ redirect: '/members' })
      login.credentials.username = 'admin'
      login.credentials.password = 'secret'
      await login.signIn()
      return login
    }

    test('a password that needs a second factor moves to the code step, forgets the password and goes nowhere yet', async () => {
      const { step, challenge, credentials, error, submitting } = await atCodeStep(['totp', 'passkey', 'recovery'])
      expect(step.value).toBe('code')
      expect(challenge.value).toEqual({ methods: ['totp', 'passkey', 'recovery'] })
      expect(credentials.password).toBe('')
      expect(credentials.username).toBe('admin')
      expect(error.value).toBeUndefined()
      expect(submitting.value).toBe(false)
      expect(mockNavigateTo).not.toHaveBeenCalled()
      expect(mockAuth.completeSignIn).not.toHaveBeenCalled()
    })

    test('the code step knows how long the browser may be trusted only when the API says', async () => {
      expect((await atCodeStep(['totp'], 14)).challenge.value).toEqual({ methods: ['totp'], trustedDeviceDays: 14 })
    })

    test('a right code signs in only then, and goes to the redirect it was asked for', async () => {
      const { verify, code } = await atCodeStep()
      code.value = ' 123456 '
      mockFetch.mockResolvedValue(undefined)
      mockAuth.completeSignIn.mockResolvedValue({ '@id': '/users/1' })
      await verify()
      expect(mockFetch).toHaveBeenCalledWith('/2fa/verify', expect.objectContaining({ method: 'POST', body: { code: '123456' } }))
      expect(mockAuth.completeSignIn).toHaveBeenCalledOnce()
      expect(mockNavigateTo).toHaveBeenCalledExactlyOnceWith('/members', { replace: true })
    })

    test('trusting the browser is sent with the code', async () => {
      const { verify, code, trustDevice } = await atCodeStep()
      code.value = '123456'
      trustDevice.value = true
      mockAuth.completeSignIn.mockResolvedValue({ '@id': '/users/1' })
      await verify()
      expect(mockFetch).toHaveBeenCalledWith('/2fa/verify', expect.objectContaining({ body: { code: '123456', trustDevice: true } }))
    })

    test('a wrong code stays on the step with the API\'s words, empties the field and signs nobody in', async () => {
      const { verify, code, step, twoFactorError, locked } = await atCodeStep()
      code.value = '000000'
      mockFetch.mockRejectedValue(refusedWith(422, { violations: [{ propertyPath: 'code', code: '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17', hint: 'totp,recovery', message: 'That code is not valid. Confirm with a code from your authenticator app or a recovery code.' }] }))
      await verify()
      expect(step.value).toBe('code')
      expect(code.value).toBe('')
      expect(locked.value).toBe(false)
      expect(twoFactorError.value).toBe('That code is not valid. Confirm with a code from your authenticator app or a recovery code.')
      expect(mockAuth.completeSignIn).not.toHaveBeenCalled()
      expect(mockNavigateTo).not.toHaveBeenCalled()
    })

    test('the daily cap locks the step, and a locked step sends nothing more', async () => {
      const { verify, code, locked, twoFactorError } = await atCodeStep()
      code.value = '000000'
      mockFetch.mockRejectedValue(refusedWith(429, { reason: 'two_factor_locked', until: '2026-12-10T09:30:00+00:00' }, { 'Retry-After': '86400' }))
      await verify()
      expect(locked.value).toBe(true)
      expect(twoFactorError.value).toMatch(/^Two-factor sign-in is blocked until .+\. An administrator can reset it sooner\.$/)
      code.value = '123456'
      await verify()
      expect(mockFetch).toHaveBeenCalledOnce()
    })

    test('too many wrong codes stays on the step and says how long to wait, without locking it', async () => {
      const { verify, code, locked, twoFactorError } = await atCodeStep()
      code.value = '000000'
      mockFetch.mockRejectedValue(refusedWith(429, { reason: 'too_many_attempts' }, { 'Retry-After': '900' }))
      await verify()
      expect(locked.value).toBe(false)
      expect(twoFactorError.value).toBe('Too many wrong codes. Try again in 15 minutes.')
    })

    test('an expired challenge goes back to the password with the reason', async () => {
      const { verify, code, step, error, challenge } = await atCodeStep()
      code.value = '123456'
      mockFetch.mockRejectedValue(refusedWith(401, { detail: 'The sign-in has expired. Sign in again.' }))
      await verify()
      expect(step.value).toBe('password')
      expect(challenge.value).toBeUndefined()
      expect(error.value).toBe('Your sign-in has expired. Sign in again.')
    })

    test('a passkey asks the API for options with the challenge and sends the browser\'s answer', async () => {
      const { installWebAuthn, assertionCredential } = await import('../../../../test/utils/webauthn')
      const webAuthn = installWebAuthn()
      try {
        webAuthn.get.mockResolvedValue(assertionCredential())
        const { verify } = await atCodeStep(['totp', 'passkey'])
        mockFetch.mockResolvedValueOnce({ challenge: 'Y2g', rpId: 'example.com' }).mockResolvedValueOnce(undefined)
        mockAuth.completeSignIn.mockResolvedValue({ '@id': '/users/1' })
        await verify('passkey')
        expect(mockFetch).toHaveBeenNthCalledWith(1, '/2fa/passkey_options', expect.objectContaining({ method: 'POST' }))
        expect(mockFetch).toHaveBeenNthCalledWith(2, '/2fa/verify', expect.objectContaining({ body: { code: expect.objectContaining({ id: 'Y3JlZA', type: 'public-key' }) } }))
        expect(mockNavigateTo).toHaveBeenCalledOnce()
      }
      finally {
        webAuthn.restore()
      }
    })

    test('a cancelled passkey says so in words and stays on the step', async () => {
      const { installWebAuthn } = await import('../../../../test/utils/webauthn')
      const webAuthn = installWebAuthn()
      try {
        webAuthn.get.mockRejectedValue(Object.assign(new Error('x'), { name: 'NotAllowedError' }))
        const { verify, step, twoFactorError } = await atCodeStep(['totp', 'passkey'])
        mockFetch.mockResolvedValueOnce({ challenge: 'Y2g' })
        await verify('passkey')
        expect(step.value).toBe('code')
        expect(twoFactorError.value).toBe('The passkey wasn\'t used. Try again, or use a code instead.')
        expect(mockFetch).toHaveBeenCalledOnce()
      }
      finally {
        webAuthn.restore()
      }
    })

    test('a session the browser does not keep after the code goes back to the password with the cookie message', async () => {
      const { verify, code, step, error } = await atCodeStep()
      code.value = '123456'
      mockAuth.completeSignIn.mockResolvedValue(makeFetchError({ status: 401, request: 'https://api.example.com/me' }))
      await verify()
      expect(step.value).toBe('password')
      expect(error.value).toBe('We couldn\'t keep you signed in. Your browser didn\'t store the sign-in cookie; check the site\'s cookie settings or try again.')
      expect(mockNavigateTo).not.toHaveBeenCalled()
    })

    test('a role that needs two-factor sign-in but has none set up goes to setup and nothing else', async () => {
      const forbidden = createFetchError({ request: 'https://api.example.com/login', options: {}, response: Object.assign(new Response(null, { status: 403 }), { _data: { reason: 'two_factor_enrolment_required' } }) } as any)
      mockAuth.signIn.mockResolvedValue(forbidden)
      const { signIn, step, error, credentials } = useCwaLogin()
      credentials.password = 'secret'
      await signIn()
      expect(step.value).toBe('setup')
      expect(error.value).toBeUndefined()
      expect(credentials.password).toBe('')
      expect(mockNavigateTo).not.toHaveBeenCalled()
    })

    test('finishing setup signs in and follows the redirect, through resolveRedirectTarget', async () => {
      mockRoute.query = { redirect: 'https://evil.example' }
      mockAuth.completeSignIn.mockResolvedValue({ '@id': '/users/1' })
      const { finishSignIn } = useCwaLogin()
      expect(await finishSignIn()).toBe(true)
      expect(mockNavigateTo).toHaveBeenCalledWith('/', { replace: true })
    })

    test('restart goes back to the password and forgets the step', async () => {
      const login = await atCodeStep()
      login.code.value = '12'
      login.trustDevice.value = true
      login.restart()
      expect(login.step.value).toBe('password')
      expect(login.code.value).toBe('')
      expect(login.trustDevice.value).toBe(false)
      expect(login.challenge.value).toBeUndefined()
    })
  })

  describe('landing back from a sign-in provider (#658)', () => {
    let login: ReturnType<typeof useCwaLogin>

    async function land(query: Record<string, unknown>) {
      mockRoute.query = query
      const wrapper = mount(defineComponent({
        setup() {
          login = useCwaLogin()
          return () => h('div')
        },
      }))
      await flushPromises()
      await vi.dynamicImportSettled()
      await flushPromises()
      return wrapper
    }

    test('a form that stays on its page, such as the idle lock, leaves a landing to the page it is on: no code step, no error and the address untouched', async () => {
      mockRoute.query = { two_factor: '1', sso_linked: 'microsoft', sso_error: 'cancelled' }
      mount(defineComponent({
        setup() {
          login = useCwaLogin({ stayOnPage: true })
          return () => h('div')
        },
      }))
      await flushPromises()
      await vi.dynamicImportSettled()
      await flushPromises()
      expect(login.step.value).toBe('password')
      expect(login.challenge.value).toBeUndefined()
      expect(login.error.value).toBeUndefined()
      expect(mockNavigateTo).not.toHaveBeenCalled()
    })

    test('a provider that needs the second factor lands on the code step at once with the methods and trusted browser days it names, sends nothing, and drops the landing from the address, keeping the redirect', async () => {
      const query = { two_factor: '1', two_factor_methods: 'totp,passkey,recovery', trusted_device_days: '30', redirect: '/_cwa/pages' }
      mockRoute.query = query
      expect(useCwaLogin().step.value).toBe('code')
      await land(query)
      expect(login.step.value).toBe('code')
      expect(login.challenge.value).toEqual({ methods: ['totp', 'passkey', 'recovery'], trustedDeviceDays: 30 })
      expect(mockFetch).not.toHaveBeenCalled()
      expect(login.error.value).toBeUndefined()
      expect(mockNavigateTo).toHaveBeenCalledExactlyOnceWith({ path: '/sign-in', query: { redirect: '/_cwa/pages' }, hash: undefined }, { replace: true })
    })

    test('with no trusted browser offered the landing has no days, and the challenge offers none', async () => {
      await land({ two_factor: '1', two_factor_methods: 'totp,recovery' })
      expect(login.challenge.value).toEqual({ methods: ['totp', 'recovery'] })
    })

    test('a landing naming no method it knows still asks for an authenticator code', async () => {
      await land({ two_factor: '1', two_factor_methods: 'sms' })
      expect(login.challenge.value?.methods).toEqual(['totp'])
    })

    test('the right code after a provider signs in and goes where the provider was asked to send them', async () => {
      mockFetch.mockResolvedValue(undefined)
      mockAuth.completeSignIn.mockResolvedValue({ '@id': '/users/1' })
      await land({ two_factor: '1', two_factor_methods: 'totp,recovery', redirect: '/_cwa/pages' })
      login.code.value = '123456'
      await login.verify()
      expect(mockFetch).toHaveBeenCalledExactlyOnceWith('/2fa/verify', expect.objectContaining({ body: { code: '123456' } }))
      expect(mockNavigateTo).toHaveBeenCalledWith('/_cwa/pages', { replace: true })
    })

    test('a challenge that expired before the code was sent goes back to the password with the reason', async () => {
      mockFetch.mockRejectedValue(createFetchError({ request: 'https://api.example.com/2fa/verify', options: {}, response: Object.assign(new Response(null, { status: 401 }), { _data: {} }) } as any))
      await land({ two_factor: '1', two_factor_methods: 'totp' })
      login.code.value = '123456'
      await login.verify()
      expect(login.step.value).toBe('password')
      expect(login.error.value).toBe('Your sign-in has expired. Sign in again.')
    })

    test('an account that must set up two-factor sign-in lands on the setup step and sends nothing', async () => {
      await land({ two_factor_enrolment: '1', redirect: '/members' })
      expect(login.step.value).toBe('setup')
      expect(mockFetch).not.toHaveBeenCalled()
      expect(mockNavigateTo).toHaveBeenCalledExactlyOnceWith({ path: '/sign-in', query: { redirect: '/members' }, hash: undefined }, { replace: true })
    })

    test.each([
      ['unknown_account', 'No account here is linked to that Google account. Sign in with your password, then link it in My profile.'],
      ['link_required', 'An administrator must link a Google account themselves, while signed in, before signing in with it. Sign in with your password, then link Google in My profile.'],
      ['cancelled', 'Signing in with Google was cancelled.'],
      ['invalid_state', 'Signing in with Google took too long, or was started in another browser. Try again.'],
      ['provider_error', 'Google couldn\'t sign you in just now. Try again, or sign in with your password.'],
      ['account_disabled', 'Your account is disabled, so you can\'t sign in. Contact the site\'s administrator.'],
      ['email_not_verified', 'Your email address isn\'t verified yet. Open the link in the email we sent you, then try again.'],
      ['too_many_requests', 'Too many sign-in attempts from this network. Wait a few minutes, then try again.'],
      ['something_new', 'Signing in with Google didn\'t work. Try again, or sign in with your password.'],
    ])('%s is explained in plain words, naming the provider the button was for, on the password step', async (code, message) => {
      sessionStorage.setItem('cwa_sso_provider', 'Google')
      await land({ sso_error: code })
      expect(login.step.value).toBe('password')
      expect(login.error.value).toBe(message)
      expect(mockNavigateTo).toHaveBeenCalledExactlyOnceWith({ path: '/sign-in', query: {}, hash: undefined }, { replace: true })
    })

    test('a refusal forgets the provider sign-in in progress, so a session found later in this tab is never taken for it', async () => {
      sessionStorage.setItem(SSO_SIGN_IN_KEY, JSON.stringify({ provider: 'google', name: 'Google', at: Date.now() }))
      await land({ sso_error: 'cancelled' })
      expect(sessionStorage.getItem(SSO_SIGN_IN_KEY)).toBeNull()
    })

    test('a landing at the code step keeps it, so the code can say which provider signed in', async () => {
      sessionStorage.setItem(SSO_SIGN_IN_KEY, JSON.stringify({ provider: 'google', name: 'Google', at: Date.now() }))
      await land({ two_factor: '1', two_factor_methods: 'totp' })
      expect(sessionStorage.getItem(SSO_SIGN_IN_KEY)).not.toBeNull()
    })

    test('with no provider remembered, the words still make sense', async () => {
      await land({ sso_error: 'unknown_account' })
      expect(login.error.value).toBe('No account here is linked to that account. Sign in with your password, then link it in My profile.')
    })

    test('an ordinary visit to the login page sends nothing and leaves the address alone', async () => {
      await land({ redirect: '/members' })
      expect(login.step.value).toBe('password')
      expect(login.error.value).toBeUndefined()
      expect(mockFetch).not.toHaveBeenCalled()
      expect(mockNavigateTo).not.toHaveBeenCalled()
    })
  })
})
