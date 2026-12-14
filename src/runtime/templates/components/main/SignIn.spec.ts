// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { h } from 'vue'
import { createFetchError } from 'ofetch'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { axe } from '../../../../../test/utils/axe'
import { withRaw } from '../../../../../test/utils/fetch-raw'
import { installWebAuthn, assertionCredential } from '../../../../../test/utils/webauthn'
import type { FakeWebAuthn } from '../../../../../test/utils/webauthn'
import SignIn from './SignIn.vue'

const { navigateTo, route, auth, fetch } = vi.hoisted(() => ({
  navigateTo: vi.fn(),
  route: { path: '/sign-in', query: {} as Record<string, unknown>, hash: '' },
  auth: { signIn: vi.fn(), completeSignIn: vi.fn() },
  fetch: vi.fn(),
}))
mockNuxtImport('navigateTo', () => navigateTo)
mockNuxtImport('useRoute', () => () => route)
vi.mock('#build/cwa-login-path', () => ({ loginPath: '/sign-in' }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => ({ auth, cwaFetch: { fetch: withRaw(fetch) } }) }))

const PROVIDERS = [
  { id: 'google', name: 'Google', preset: 'google', startUrl: 'https://api.example.com/sso/google/start' },
]

function refused(request: string, status: number, data: unknown, headers: Record<string, string> = {}) {
  return createFetchError({ request, options: { method: 'POST' }, response: Object.assign(new Response(null, { status, headers }), { _data: data }) } as any)
}

function answer(path: string, value: unknown) {
  return [path, value] as const
}

let answers: Map<string, unknown[]>
let webAuthn: FakeWebAuthn | undefined

function api(...entries: (readonly [string, unknown])[]) {
  for (const [path, value] of entries) {
    answers.set(path, [...(answers.get(path) ?? []), value])
  }
}

beforeEach(() => {
  answers = new Map()
  fetch.mockReset().mockImplementation(async (path: string) => {
    const queue = answers.get(path)
    const next = queue?.length ? queue.shift() : undefined
    if (next instanceof Error) {
      throw next
    }
    return next
  })
  auth.signIn.mockReset()
  auth.completeSignIn.mockReset()
  navigateTo.mockReset()
  route.path = '/sign-in'
  route.query = {}
  sessionStorage.clear()
})

afterEach(() => {
  webAuthn?.restore()
  webAuthn = undefined
  document.body.innerHTML = ''
})

async function settle() {
  await flushPromises()
  await vi.dynamicImportSettled()
  await flushPromises()
  await vi.dynamicImportSettled()
  await flushPromises()
}

async function mountSignIn(props: Record<string, unknown> = {}, attrs: Record<string, unknown> = {}) {
  const wrapper = mount(SignIn, {
    props,
    attrs,
    slots: { header: () => h('p', { 'data-testid': 'site-header' }, 'Acme') },
    global: { stubs: { NuxtLink: RouterLinkStub } },
    attachTo: document.body,
  })
  await settle()
  return wrapper
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const card = () => byTestId('auth-card')!

async function signInWith(wrapper: Awaited<ReturnType<typeof mountSignIn>>, username = 'admin', password = 'secret') {
  await wrapper.get('input[name="username"]').setValue(username)
  await wrapper.get('input[name="password"]').setValue(password)
  await wrapper.get('form').trigger('submit')
  await settle()
}

async function atCodeStep(props: Record<string, unknown> = {}, challenge: Record<string, unknown> = { methods: ['totp', 'recovery'] }) {
  auth.signIn.mockResolvedValue({ twoFactor: challenge })
  const wrapper = await mountSignIn(props)
  await signInWith(wrapper)
  return wrapper
}

describe('<CwaSignIn />, the whole sign-in in one component for a site\'s own login page', () => {
  test('is only the card, with the site\'s header at its top and no page around it, so it sits in the site\'s own layout', async () => {
    await mountSignIn({}, { class: 'acme-sign-in' })
    expect(card().classList.contains('acme-sign-in')).toBe(true)
    expect(card().firstElementChild).toBe(byTestId('site-header'))
    expect(card().querySelector('h1')!.textContent?.trim()).toBe('Sign in')
    expect(byTestId('site-header')!.compareDocumentPosition(card().querySelector('h1')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.querySelector('main')).toBeNull()
    expect(card().parentElement!.hasAttribute('data-v-app')).toBe(true)
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('the password step offers Back to home and Forgot your password at the module\'s pages, and the providers below the form', async () => {
    api(answer('/sso/providers', { providers: PROVIDERS }))
    const wrapper = await mountSignIn({ redirect: '/members' })
    expect(wrapper.findAllComponents(RouterLinkStub).map(link => [link.text(), link.props('to')])).toEqual([
      ['< Back to home', '/'],
      ['Forgot your password?', '/forgot-password'],
    ])
    const provider = document.querySelector<HTMLAnchorElement>('[data-testid="sso-sign-in"] a')!
    expect(provider.href).toBe('https://api.example.com/sso/google/start?redirect=%2Fmembers')
    expect(document.querySelector('form')!.compareDocumentPosition(provider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a site points the links at its own pages, or leaves either out', async () => {
    const own = await mountSignIn({ homePath: '/shop', forgotPasswordPath: '/account/reset' })
    expect(own.findAllComponents(RouterLinkStub).map(link => link.props('to'))).toEqual(['/shop', '/account/reset'])
    const rowsWithLinks = document.querySelector('form')!.children.length
    own.unmount()
    const noHome = await mountSignIn({ homePath: false })
    expect(noHome.findAllComponents(RouterLinkStub).map(link => link.text())).toEqual(['Forgot your password?'])
    noHome.unmount()
    const noForgot = await mountSignIn({ forgotPasswordPath: false })
    expect(noForgot.findAllComponents(RouterLinkStub).map(link => link.text())).toEqual(['< Back to home'])
    noForgot.unmount()
    const none = await mountSignIn({ homePath: false, forgotPasswordPath: false })
    expect(none.findAllComponents(RouterLinkStub)).toHaveLength(0)
    expect(document.querySelector('form')!.children).toHaveLength(rowsWithLinks - 1)
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('with the providers off it never asks the API for them', async () => {
    api(answer('/sso/providers', { providers: PROVIDERS }))
    await mountSignIn({ sso: false })
    expect(fetch).not.toHaveBeenCalled()
    expect(byTestId('sso-sign-in')).toBeNull()
  })

  test('the right password signs in, says so once and goes to the redirect', async () => {
    auth.signIn.mockResolvedValue({ '@id': '/users/1' })
    const wrapper = await mountSignIn({ redirect: '/members' })
    await signInWith(wrapper)
    expect(auth.signIn).toHaveBeenCalledExactlyOnceWith({ username: 'admin', password: 'secret' })
    expect(wrapper.emitted('signedIn')).toEqual([[]])
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith('/members', { replace: true })
  })

  test('a wrong password and too many of them are said on the card, and nobody is signed in', async () => {
    auth.signIn.mockResolvedValueOnce(refused('https://api.example.com/login', 401, {}))
    const wrapper = await mountSignIn()
    await signInWith(wrapper)
    expect(byTestId('auth-error')!.textContent).toContain('Invalid credentials.')
    expect(await axe(document.body)).toHaveNoViolations()
    auth.signIn.mockResolvedValueOnce(refused('https://api.example.com/login', 429, { reason: 'too_many_attempts' }, { 'Retry-After': '900' }))
    await signInWith(wrapper)
    expect(byTestId('auth-error')!.textContent).toContain('15 minutes')
    expect(wrapper.emitted('signedIn')).toBeUndefined()
    expect(navigateTo).not.toHaveBeenCalled()
  })

  test('a password that needs a code moves to the code step in the same card, with the header, and the right code with Trust this browser signs in', async () => {
    const wrapper = await atCodeStep({ redirect: '/members' }, { methods: ['totp', 'recovery'], trustedDeviceDays: 30 })
    expect(card().querySelector('h1')!.textContent?.trim()).toBe('Confirm it\'s you')
    expect(card().firstElementChild).toBe(byTestId('site-header'))
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="two-factor-trust"] [role="switch"]').trigger('click')
    await wrapper.get('input[name="code"]').setValue('123456')
    auth.completeSignIn.mockResolvedValue({ '@id': '/users/1' })
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(fetch).toHaveBeenCalledWith('/2fa/verify', expect.objectContaining({ body: { code: '123456', trustDevice: true } }))
    expect(wrapper.emitted('signedIn')).toEqual([[]])
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith('/members', { replace: true })
  })

  test('a wrong code stays on the step and says so; Use a recovery code switches the field; Back starts again', async () => {
    const wrapper = await atCodeStep()
    api(answer('/2fa/verify', refused('https://api.example.com/2fa/verify', 422, { violations: [{ propertyPath: 'code', message: 'That code is not valid.' }] })))
    await wrapper.get('input[name="code"]').setValue('000000')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(byTestId('auth-error')!.textContent).toContain('That code is not valid.')
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="two-factor-switch"]').trigger('click')
    expect(wrapper.get('input[name="code"]').attributes('autocomplete')).toBe('off')
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="two-factor-restart"]').trigger('click')
    await settle()
    expect(card().querySelector('h1')!.textContent?.trim()).toBe('Sign in')
    expect(wrapper.emitted('signedIn')).toBeUndefined()
  })

  test('the daily cap locks the code step, offering no code, recovery code or passkey', async () => {
    webAuthn = installWebAuthn()
    const wrapper = await atCodeStep({}, { methods: ['totp', 'passkey', 'recovery'] })
    api(answer('/2fa/verify', refused('https://api.example.com/2fa/verify', 429, { reason: 'two_factor_locked', until: '2026-12-10T09:30:00+00:00' }, { 'Retry-After': '86400' })))
    await wrapper.get('input[name="code"]').setValue('000000')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(byTestId('auth-error')!.textContent).toMatch(/blocked until/)
    expect(wrapper.find('input[name="code"]').exists()).toBe(false)
    expect(byTestId('two-factor-passkey')).toBeNull()
    expect(byTestId('two-factor-switch')).toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('Use a passkey signs in with the browser\'s passkey', async () => {
    webAuthn = installWebAuthn()
    webAuthn.get.mockResolvedValue(assertionCredential())
    const wrapper = await atCodeStep({}, { methods: ['totp', 'passkey'] })
    api(answer('/2fa/passkey_options', { challenge: 'Y2g', rpId: 'example.com' }))
    auth.completeSignIn.mockResolvedValue({ '@id': '/users/1' })
    await wrapper.get('[data-testid="two-factor-passkey"]').trigger('click')
    await settle()
    expect(fetch).toHaveBeenCalledWith('/2fa/verify', expect.objectContaining({ body: { code: expect.objectContaining({ type: 'public-key' }) } }))
    expect(wrapper.emitted('signedIn')).toEqual([[]])
  })

  test('an account that must set up two-factor sign-in sets it up in the card, keeps its recovery codes, then signs in', async () => {
    auth.signIn.mockResolvedValue(refused('https://api.example.com/login', 403, { reason: 'two_factor_enrolment_required' }))
    api(
      answer('/2fa/totp', { otpauthUri: 'otpauth://totp/Example:admin?secret=JBSWY3DPEHPK3PXP&issuer=Example' }),
      answer('/2fa/totp/confirm', { recoveryCodes: ['AAAA-BBBB', 'CCCC-DDDD'] }),
    )
    const wrapper = await mountSignIn({ redirect: '/members' })
    await signInWith(wrapper)
    expect(card().querySelector('h1')!.textContent?.trim()).toBe('Protect your account')
    expect(card().firstElementChild).toBe(byTestId('site-header'))
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('input[name="code"]').setValue('123456')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(card().querySelector('h1')!.textContent?.trim()).toBe('Save your recovery codes')
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="two-factor-codes-saved"] [role="switch"]').trigger('click')
    auth.completeSignIn.mockResolvedValue({ '@id': '/users/1' })
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(auth.completeSignIn).toHaveBeenCalledOnce()
    expect(wrapper.emitted('signedIn')).toEqual([[]])
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith('/members', { replace: true })
  })

  test('an account allowed to skip setup can skip it, which signs in as a finished setup does', async () => {
    auth.signIn.mockResolvedValue(refused('https://api.example.com/login', 403, { reason: 'two_factor_enrolment_required' }))
    api(
      answer('/2fa', { enabled: false, methods: [], enrolMethods: ['totp'], required: true, recoveryCodesRemaining: 0, passkeysAvailable: false, passkeys: [], trustedDeviceDays: null, canSkipSetup: true, setupSkipDays: 30, setupSkip: null }),
      answer('/2fa/totp', { otpauthUri: 'otpauth://totp/Example:admin?secret=JBSWY3DPEHPK3PXP&issuer=Example' }),
    )
    const wrapper = await mountSignIn({ redirect: '/members' })
    await signInWith(wrapper)
    auth.completeSignIn.mockResolvedValue({ '@id': '/users/1' })
    await wrapper.get('[data-testid="two-factor-skip"]').trigger('click')
    await settle()
    expect(fetch).toHaveBeenCalledWith('/2fa/skip', expect.objectContaining({ method: 'POST' }))
    expect(auth.completeSignIn).toHaveBeenCalledOnce()
    expect(wrapper.emitted('signedIn')).toEqual([[]])
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith('/members', { replace: true })
  })

  describe('focus follows each step (#715)', () => {
    test('the code step, which replaces the password form, takes focus on its code field', async () => {
      await atCodeStep()
      expect(document.activeElement).toBe(document.querySelector('input[name="code"]'))
    })

    test('a code step that locks after the daily cap moves focus from the code field to the message that replaces it (#746)', async () => {
      const wrapper = await atCodeStep()
      api(answer('/2fa/verify', refused('https://api.example.com/2fa/verify', 429, { reason: 'two_factor_locked', until: '2026-12-10T09:30:00+00:00' }, { 'Retry-After': '86400' })))
      await wrapper.get('input[name="code"]').setValue('000000')
      ;(document.querySelector('input[name="code"]') as HTMLElement).focus()
      await wrapper.get('form').trigger('submit')
      await settle()
      expect(wrapper.find('input[name="code"]').exists()).toBe(false)
      expect(document.activeElement).toBe(byTestId('auth-error'))
    })

    test('the setup step, which replaces the password form, takes focus on its Protect your account heading', async () => {
      auth.signIn.mockResolvedValue(refused('https://api.example.com/login', 403, { reason: 'two_factor_enrolment_required' }))
      api(answer('/2fa/totp', { otpauthUri: 'otpauth://totp/Example:admin?secret=JBSWY3DPEHPK3PXP&issuer=Example' }))
      const wrapper = await mountSignIn()
      await signInWith(wrapper)
      const heading = card().querySelector('h1')!
      expect(heading.textContent?.trim()).toBe('Protect your account')
      expect(document.activeElement).toBe(heading)
    })

    test('a provider landing that opens on the code step leaves focus where the page load put it', async () => {
      route.query = { two_factor: '1' }
      await mountSignIn()
      expect(card().querySelector('h1')!.textContent?.trim()).toBe('Confirm it\'s you')
      expect(document.activeElement).toBe(document.body)
    })

    test('a provider landing that opens on the setup step leaves focus where the page load put it', async () => {
      route.query = { two_factor_enrolment: '1' }
      api(answer('/2fa/totp', { otpauthUri: 'otpauth://totp/Example:admin?secret=JBSWY3DPEHPK3PXP&issuer=Example' }))
      await mountSignIn()
      expect(card().querySelector('h1')!.textContent?.trim()).toBe('Protect your account')
      expect(document.activeElement).toBe(document.body)
    })

    test('Back to sign in, which replaces the step with the password form, takes focus on the username field', async () => {
      const wrapper = await atCodeStep()
      await wrapper.get('[data-testid="two-factor-restart"]').trigger('click')
      await settle()
      expect(card().querySelector('h1')!.textContent?.trim()).toBe('Sign in')
      expect(document.activeElement).toBe(document.querySelector('input[name="username"]'))
    })

    test('Back to sign in from a provider landing also takes focus on the username field', async () => {
      route.query = { two_factor: '1' }
      const wrapper = await mountSignIn()
      await wrapper.get('[data-testid="two-factor-restart"]').trigger('click')
      await settle()
      expect(document.activeElement).toBe(document.querySelector('input[name="username"]'))
    })
  })

  describe('coming back from a provider', () => {
    test('a landing that needs the code opens on the code step with what it names', async () => {
      route.query = { two_factor: '1', two_factor_methods: 'totp', trusted_device_days: '14' }
      await mountSignIn()
      expect(card().querySelector('h1')!.textContent?.trim()).toBe('Confirm it\'s you')
      expect(byTestId('two-factor-trust')!.textContent).toContain('14 days')
      expect(byTestId('two-factor-switch')).toBeNull()
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('a landing that needs setup opens on the setup step', async () => {
      route.query = { two_factor_enrolment: '1' }
      api(answer('/2fa/totp', { otpauthUri: 'otpauth://totp/Example:admin?secret=JBSWY3DPEHPK3PXP&issuer=Example' }))
      await mountSignIn()
      expect(card().querySelector('h1')!.textContent?.trim()).toBe('Protect your account')
    })

    test('a refusal is said on the password step, naming the provider', async () => {
      sessionStorage.setItem('cwa_sso_provider', 'Google')
      route.query = { sso_error: 'cancelled' }
      await mountSignIn()
      expect(card().querySelector('h1')!.textContent?.trim()).toBe('Sign in')
      expect(byTestId('auth-error')!.textContent).toContain('Signing in with Google was cancelled.')
      expect(await axe(document.body)).toHaveNoViolations()
    })
  })
})
