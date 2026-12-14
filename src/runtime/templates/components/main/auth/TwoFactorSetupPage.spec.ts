// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import { createFetchError } from 'ofetch'
import { axe } from '../../../../../../test/utils/axe'
import { withRaw } from '../../../../../../test/utils/fetch-raw'
import { attestationCredential, installWebAuthn, removeWebAuthn } from '../../../../../../test/utils/webauthn'
import TwoFactorSetupPage from './TwoFactorSetupPage.vue'

const fetch = vi.hoisted(() => vi.fn())
const site = vi.hoisted(() => ({ name: 'Example Site' as string | undefined }))
const statusHeaders = vi.hoisted(() => ({ value: {} as Record<string, string> }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => ({ cwaFetch: { fetch: withRaw(fetch, path => path === '/2fa' ? statusHeaders.value : {}) }, siteConfig: { config: { siteName: site.name } } }) }))

const URI = 'otpauth://totp/Example:admin?secret=JBSWY3DPEHPK3PXP&issuer=Example'
const TOTP_ONLY = { enabled: false, methods: [], enrolMethods: ['totp'], required: true, recoveryCodesRemaining: 0, passkeysAvailable: false, passkeys: [], trustedDeviceDays: 30 }
const BOTH = { ...TOTP_ONLY, enrolMethods: ['totp', 'passkey'], passkeysAvailable: true }
const OPTIONS = { challenge: 'Y2g', rp: { name: 'Example' }, user: { id: 'dXNlcg', name: 'admin', displayName: 'admin' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }] }

function refused(status: number, data: unknown, headers: Record<string, string> = {}) {
  return createFetchError({ request: '/2fa/totp/confirm', options: {}, response: Object.assign(new Response(null, { status, headers }), { _data: data }) } as any)
}

afterEach(() => {
  site.name = 'Example Site'
  statusHeaders.value = {}
  fetch.mockReset()
  document.body.innerHTML = ''
})

async function mountSetup(props: Record<string, unknown> = {}) {
  const wrapper = mount(TwoFactorSetupPage, { props, global: { stubs: { CwaLogo: { render: () => h('svg') } } }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

describe('setting up two-factor sign-in after the password (#657)', () => {
  test('asks the API for a key with the enrolment cookie alone, shows it, and turns it on with the first code', async () => {
    fetch.mockResolvedValueOnce(TOTP_ONLY).mockResolvedValueOnce({ otpauthUri: URI }).mockResolvedValueOnce({ recoveryCodes: ['AAAA-BBBB', 'CCCC-DDDD'] })
    const wrapper = await mountSetup()
    expect(fetch).toHaveBeenNthCalledWith(1, '/2fa', expect.objectContaining({ cache: 'no-store' }))
    expect(fetch).toHaveBeenNthCalledWith(2, '/2fa/totp', expect.objectContaining({ method: 'POST', body: {} }))
    expect(wrapper.get('h1').text()).toBe('Protect your account')
    expect(wrapper.text()).toContain('Example Site requires two-step sign-in for your account. Set up an authenticator app to continue.')
    expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
    expect(await axe(document.body)).toHaveNoViolations()

    await wrapper.get('input[name="code"]').setValue('123456')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(fetch).toHaveBeenNthCalledWith(3, '/2fa/totp/confirm', expect.objectContaining({ body: { code: '123456' } }))
    expect(wrapper.get('h1').text()).toBe('Save your recovery codes')
    expect(wrapper.findAll('[data-testid="recovery-code"]').map(item => item.text())).toEqual(['AAAA-BBBB', 'CCCC-DDDD'])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('Continue waits until the codes are marked as saved, then finishes', async () => {
    fetch.mockResolvedValueOnce(TOTP_ONLY).mockResolvedValueOnce({ otpauthUri: URI }).mockResolvedValueOnce({ recoveryCodes: ['AAAA-BBBB'] })
    const wrapper = await mountSetup()
    await wrapper.get('input[name="code"]').setValue('123456')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('done')).toBeUndefined()
    expect(wrapper.get('[data-testid="auth-error"]').text()).toContain('Save your recovery codes, then confirm you have.')
    await wrapper.get('[data-testid="two-factor-codes-saved"] [role="switch"]').trigger('click')
    expect(wrapper.find('[data-testid="auth-error"]').exists()).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('done')).toHaveLength(1)
  })

  test('a wrong first code stays on the key with the reason on the field', async () => {
    fetch.mockResolvedValueOnce(TOTP_ONLY).mockResolvedValueOnce({ otpauthUri: URI }).mockRejectedValueOnce(refused(422, { violations: [{ propertyPath: 'code', message: 'That code is not valid. Enter the code your authenticator app shows now.' }] }))
    const wrapper = await mountSetup()
    await wrapper.get('input[name="code"]').setValue('000000')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('input[name="code"]').attributes('aria-invalid')).toBe('true')
    expect(wrapper.text()).toContain('That code is not valid. Enter the code your authenticator app shows now.')
    expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('too many wrong first codes says so, and how long to wait', async () => {
    fetch.mockResolvedValueOnce(TOTP_ONLY).mockResolvedValueOnce({ otpauthUri: URI }).mockRejectedValueOnce(refused(429, { title: 'An error occurred', status: 429, detail: 'Too many two-factor attempts. Try again later.', reason: 'too_many_attempts' }, { 'Retry-After': '900' }))
    const wrapper = await mountSetup()
    await wrapper.get('input[name="code"]').setValue('000000')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-testid="auth-error"]').text()).toContain('Too many wrong codes. Try again in 15 minutes.')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an expired setup says to sign in again and offers the way back', async () => {
    fetch.mockResolvedValueOnce(TOTP_ONLY).mockRejectedValueOnce(refused(401, { detail: 'Sign in to manage two-factor sign-in.' }))
    const wrapper = await mountSetup()
    expect(wrapper.get('[data-testid="auth-error"]').text()).toContain('Your sign-in has expired. Sign in again.')
    expect(wrapper.find('button[type="submit"]').exists()).toBe(false)
    await wrapper.get('[data-testid="two-factor-restart"]').trigger('click')
    expect(wrapper.emitted('restart')).toHaveLength(1)
    expect(await axe(document.body)).toHaveNoViolations()
  })
})

describe('setting up two-factor sign-in for a signed-in session (#657)', () => {
  const SIGN_OUT = 'Sign out instead, losing changes not saved yet'

  test('asks for the current password first and sends it with the request for a key, then turns it on with the first code', async () => {
    fetch.mockResolvedValueOnce(TOTP_ONLY).mockResolvedValueOnce({ otpauthUri: URI }).mockResolvedValueOnce({ recoveryCodes: ['AAAA-BBBB'] })
    const wrapper = await mountSetup({ confirmPassword: true, restartText: SIGN_OUT })
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/2fa'])
    expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="two-factor-setup-loading"]').exists()).toBe(false)
    expect(wrapper.get('h1').text()).toBe('Protect your account')
    expect(wrapper.text()).toContain('Example Site requires two-step sign-in for your account. Enter your password, then set up an authenticator app.')
    expect(wrapper.get('button[type="submit"]').text()).toBe('Continue')
    expect(wrapper.get('[data-testid="two-factor-restart"]').text()).toBe(SIGN_OUT)
    expect(await axe(document.body)).toHaveNoViolations()

    await wrapper.get('input[name="password"]').setValue('typed-password')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(fetch).toHaveBeenNthCalledWith(2, '/2fa/totp', expect.objectContaining({ method: 'POST', body: { password: 'typed-password' } }))
    expect(wrapper.find('input[name="password"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
    expect(wrapper.get('button[type="submit"]').text()).toBe('Turn on')

    await wrapper.get('input[name="code"]').setValue('123456')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(fetch).toHaveBeenNthCalledWith(3, '/2fa/totp/confirm', expect.objectContaining({ body: { code: '123456' } }))
    expect(wrapper.get('h1').text()).toBe('Save your recovery codes')
    expect(wrapper.find('[data-testid="two-factor-restart"]').exists()).toBe(false)
  })

  test('a wrong password says so on the field and asks for it again', async () => {
    fetch.mockResolvedValueOnce(TOTP_ONLY).mockRejectedValueOnce(refused(422, { violations: [{ propertyPath: 'password', message: 'This value should be the user\'s current password.' }] }))
    const wrapper = await mountSetup({ confirmPassword: true })
    await wrapper.get('input[name="password"]').setValue('mistyped-password')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const input = wrapper.get('input[name="password"]')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect((input.element as HTMLInputElement).value).toBe('')
    expect(wrapper.text()).toContain('This value should be the user\'s current password.')
    expect(wrapper.find('[data-testid="auth-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(false)
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('any other refusal of the password step is said above the form', async () => {
    fetch.mockResolvedValueOnce(TOTP_ONLY).mockRejectedValueOnce(refused(429, { reason: 'too_many_attempts' }, { 'Retry-After': '120' }))
    const wrapper = await mountSetup({ confirmPassword: true })
    await wrapper.get('input[name="password"]').setValue('typed-password')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-testid="auth-error"]').text()).toContain('Too many wrong passwords. Try again in 2 minutes.')
    expect(wrapper.get('input[name="password"]').attributes('aria-invalid')).toBeUndefined()
  })

  test('the way out is the sign-in page\'s Back unless it is named', async () => {
    fetch.mockResolvedValueOnce(TOTP_ONLY).mockResolvedValueOnce({ otpauthUri: URI })
    const wrapper = await mountSetup()
    expect(wrapper.get('[data-testid="two-factor-restart"]').text()).toBe('< Back to sign in')
  })
})

describe('choosing how to set up two-factor sign-in', () => {
  const paths = () => fetch.mock.calls.map(([path]) => path)
  const cards = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('[data-testid="two-factor-method"] [role="radio"]')
  const choice = (wrapper: ReturnType<typeof mount>) => cards(wrapper).map(card => card.get('[data-testid="enrol-method-title"]').text())
  const card = (wrapper: ReturnType<typeof mount>, title: string) => cards(wrapper).find(option => option.get('[data-testid="enrol-method-title"]').text() === title)!

  test('offers an authenticator app or a passkey when the API offers both and the browser can make passkeys, and asks for nothing until one is chosen', async () => {
    const webauthn = installWebAuthn()
    try {
      fetch.mockResolvedValueOnce(BOTH)
      const wrapper = await mountSetup()
      expect(paths()).toEqual(['/2fa'])
      expect(choice(wrapper)).toEqual(['Passkey', 'Authenticator app'])
      expect(card(wrapper, 'Passkey').attributes('aria-checked')).toBe('true')
      expect(card(wrapper, 'Passkey').text()).toContain('Recommended')
      expect(wrapper.get('h1').text()).toBe('Protect your account')
      expect(wrapper.text()).toContain('Example Site requires two-step sign-in for your account. Choose how you\'ll confirm it\'s you.')
      expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(false)
      expect(wrapper.get('button[type="submit"]').text()).toBe('Continue')
      expect(await axe(document.body)).toHaveNoViolations()
    }
    finally {
      webauthn.restore()
    }
  })

  test.each([
    ['the API offers only the authenticator app', TOTP_ONLY, true],
    ['the browser can\'t make passkeys', BOTH, false],
    ['the status can\'t be read', undefined, true],
  ])('goes straight to the QR code when %s', async (_, status, passkeys) => {
    const webauthn = passkeys ? installWebAuthn() : { restore: removeWebAuthn() }
    try {
      if (status) {
        fetch.mockResolvedValueOnce(status)
      }
      else {
        fetch.mockRejectedValueOnce(refused(401, {}))
      }
      fetch.mockResolvedValueOnce({ otpauthUri: URI })
      const wrapper = await mountSetup()
      expect(paths()).toEqual(['/2fa', '/2fa/totp'])
      expect(wrapper.find('[data-testid="two-factor-method"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
    }
    finally {
      webauthn.restore()
    }
  })

  test('the authenticator app chosen shows the QR code and turns on with its first code', async () => {
    const webauthn = installWebAuthn()
    try {
      fetch.mockResolvedValueOnce(BOTH).mockResolvedValueOnce({ otpauthUri: URI }).mockResolvedValueOnce({ recoveryCodes: ['AAAA-BBBB'] })
      const wrapper = await mountSetup()
      await card(wrapper, 'Authenticator app').trigger('click')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(fetch).toHaveBeenNthCalledWith(2, '/2fa/totp', expect.objectContaining({ body: {} }))
      expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
      await wrapper.get('input[name="code"]').setValue('123456')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(wrapper.findAll('[data-testid="recovery-code"]').map(item => item.text())).toEqual(['AAAA-BBBB'])
    }
    finally {
      webauthn.restore()
    }
  })

  test('a passkey chosen is made by the browser with the enrolment cookie alone, and its recovery codes are shown as the app\'s are', async () => {
    const webauthn = installWebAuthn()
    try {
      webauthn.create.mockResolvedValue(attestationCredential())
      fetch.mockResolvedValueOnce(BOTH).mockResolvedValueOnce(OPTIONS).mockResolvedValueOnce({ recoveryCodes: ['AAAA-BBBB', 'CCCC-DDDD'] })
      const wrapper = await mountSetup()
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(fetch).toHaveBeenNthCalledWith(2, '/2fa/passkeys/options', expect.objectContaining({ method: 'POST', body: {} }))
      expect(webauthn.create).toHaveBeenCalledTimes(1)
      expect(fetch).toHaveBeenNthCalledWith(3, '/2fa/passkeys', expect.objectContaining({ method: 'POST', body: { credential: expect.objectContaining({ id: 'bmV3', type: 'public-key' }) } }))
      expect(wrapper.get('h1').text()).toBe('Save your recovery codes')
      expect(wrapper.get('[data-testid="recovery-codes"]').exists()).toBe(true)
      expect(wrapper.findAll('[data-testid="recovery-code"]').map(item => item.text())).toEqual(['AAAA-BBBB', 'CCCC-DDDD'])
      await wrapper.get('[data-testid="two-factor-codes-saved"] [role="switch"]').trigger('click')
      await wrapper.get('form').trigger('submit')
      expect(wrapper.emitted('done')).toHaveLength(1)
      expect(await axe(document.body)).toHaveNoViolations()
    }
    finally {
      webauthn.restore()
    }
  })

  test('in a signed-in session the password goes with the passkey\'s request, as it does with the app\'s', async () => {
    const webauthn = installWebAuthn()
    try {
      webauthn.create.mockResolvedValue(attestationCredential())
      fetch.mockResolvedValueOnce(BOTH).mockResolvedValueOnce(OPTIONS).mockResolvedValueOnce({ recoveryCodes: ['AAAA-BBBB'] })
      const wrapper = await mountSetup({ confirmPassword: true })
      expect(choice(wrapper)).toEqual(['Passkey', 'Authenticator app'])
      expect(wrapper.text()).toContain('Example Site requires two-step sign-in for your account. Enter your password, then choose how you\'ll confirm it\'s you.')
      await wrapper.get('input[name="password"]').setValue('typed-password')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(fetch).toHaveBeenNthCalledWith(2, '/2fa/passkeys/options', expect.objectContaining({ body: { password: 'typed-password' } }))
      expect(wrapper.findAll('[data-testid="recovery-code"]').map(item => item.text())).toEqual(['AAAA-BBBB'])
    }
    finally {
      webauthn.restore()
    }
  })

  test('a passkey the browser was not allowed to make stays on the choice with no error', async () => {
    const webauthn = installWebAuthn()
    try {
      webauthn.create.mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
      fetch.mockResolvedValueOnce(BOTH).mockResolvedValueOnce(OPTIONS)
      const wrapper = await mountSetup()
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(paths()).toEqual(['/2fa', '/2fa/passkeys/options'])
      expect(wrapper.find('[data-testid="auth-error"]').exists()).toBe(false)
      expect(choice(wrapper)).toEqual(['Passkey', 'Authenticator app'])
    }
    finally {
      webauthn.restore()
    }
  })
})

describe('the page names the site', () => {
  test('falls back to the address when the site has no name', async () => {
    site.name = undefined
    fetch.mockResolvedValueOnce(TOTP_ONLY).mockResolvedValueOnce({ otpauthUri: URI })
    const wrapper = await mountSetup()
    expect(wrapper.text()).toContain(`${window.location.host} requires two-step sign-in for your account.`)
  })

  test('a passkey alone shows no picker, and Continue makes it', async () => {
    const webauthn = installWebAuthn()
    try {
      webauthn.create.mockResolvedValue(attestationCredential())
      fetch.mockResolvedValueOnce({ ...BOTH, enrolMethods: ['passkey'] }).mockResolvedValueOnce(OPTIONS).mockResolvedValueOnce({ recoveryCodes: ['AAAA-BBBB'] })
      const wrapper = await mountSetup()
      expect(wrapper.find('[data-testid="two-factor-method"]').exists()).toBe(false)
      expect(wrapper.text()).toContain('Example Site requires two-step sign-in for your account. Set up a passkey to continue.')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(webauthn.create).toHaveBeenCalledTimes(1)
      expect(wrapper.findAll('[data-testid="recovery-code"]').map(item => item.text())).toEqual(['AAAA-BBBB'])
    }
    finally {
      webauthn.restore()
    }
  })
})

describe('skipping setup for now', () => {
  const SKIPPABLE = { ...TOTP_ONLY, canSkipSetup: true, setupSkipDays: 30, setupSkip: null }
  const skip = (wrapper: ReturnType<typeof mount>) => wrapper.find('[data-testid="two-factor-skip"]')

  test('offers a quiet skip under Continue, saying when it will ask again, which ends setup with no confirm', async () => {
    fetch.mockResolvedValueOnce(SKIPPABLE).mockResolvedValueOnce({ otpauthUri: URI }).mockResolvedValueOnce(undefined)
    const wrapper = await mountSetup()
    const link = skip(wrapper)
    expect(link.text()).toBe('Skip for now · we\'ll ask again in 30 days')
    expect(link.attributes('type')).toBe('button')
    const submit = wrapper.get('button[type="submit"]').element
    expect(submit.compareDocumentPosition(link.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(await axe(document.body)).toHaveNoViolations()
    await link.trigger('click')
    await flushPromises()
    expect(fetch).toHaveBeenNthCalledWith(3, '/2fa/skip', expect.objectContaining({ method: 'POST' }))
    expect(wrapper.emitted('skipped')).toHaveLength(1)
    expect(wrapper.emitted('done')).toBeUndefined()
  })

  test('a skip that never expires says only Skip for now', async () => {
    fetch.mockResolvedValueOnce({ ...SKIPPABLE, setupSkipDays: null }).mockResolvedValueOnce({ otpauthUri: URI })
    const wrapper = await mountSetup()
    expect(skip(wrapper).text()).toBe('Skip for now')
  })

  test('there is no skip where the site does not allow one', async () => {
    fetch.mockResolvedValueOnce({ ...SKIPPABLE, canSkipSetup: false }).mockResolvedValueOnce({ otpauthUri: URI })
    const wrapper = await mountSetup()
    expect(skip(wrapper).exists()).toBe(false)
  })

  test('a skip the API refuses says so above the form, and the skip goes', async () => {
    fetch.mockResolvedValueOnce(SKIPPABLE).mockResolvedValueOnce({ otpauthUri: URI }).mockRejectedValueOnce(refused(403, { reason: 'setup_skip_not_allowed', detail: 'Skipping is not allowed.' }))
    const wrapper = await mountSetup()
    await skip(wrapper).trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="auth-error"]').text()).toContain('You can\'t skip this any more. Set up two-factor sign-in to continue.')
    expect(skip(wrapper).exists()).toBe(false)
    expect(wrapper.emitted('skipped')).toBeUndefined()
  })

  describe('under an enforced deadline (api-components-bundle#733)', () => {
    const DEADLINE = { ...SKIPPABLE, setupSkipDeadlineEnforced: true, setupSkip: { until: '2026-12-17T09:00:00Z' } }
    const left = (wrapper: ReturnType<typeof mount>) => wrapper.find('[data-testid="two-factor-skip-left"]')

    test('says under Skip for now how many days are left to skip, counted from the API\'s own Date', async () => {
      statusHeaders.value = { Date: 'Mon, 14 Dec 2026 10:00:00 GMT' }
      fetch.mockResolvedValueOnce(DEADLINE).mockResolvedValueOnce({ otpauthUri: URI })
      const wrapper = await mountSetup()
      expect(left(wrapper).text()).toBe('You can skip this for 3 more days')
      expect(skip(wrapper).element.compareDocumentPosition(left(wrapper).element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('a skip the API refuses takes the days left with it', async () => {
      statusHeaders.value = { Date: 'Mon, 14 Dec 2026 10:00:00 GMT' }
      fetch.mockResolvedValueOnce(DEADLINE).mockResolvedValueOnce({ otpauthUri: URI }).mockRejectedValueOnce(refused(403, { reason: 'setup_skip_not_allowed', detail: 'Skipping is not allowed.' }))
      const wrapper = await mountSetup()
      expect(left(wrapper).exists()).toBe(true)
      await skip(wrapper).trigger('click')
      await flushPromises()
      expect(skip(wrapper).exists()).toBe(false)
      expect(left(wrapper).exists()).toBe(false)
      expect(await axe(document.body)).toHaveNoViolations()
    })
  })

  test('there is no skip once the recovery codes show', async () => {
    fetch.mockResolvedValueOnce(SKIPPABLE).mockResolvedValueOnce({ otpauthUri: URI }).mockResolvedValueOnce({ recoveryCodes: ['AAAA-BBBB'] })
    const wrapper = await mountSetup()
    await wrapper.get('input[name="code"]').setValue('123456')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(skip(wrapper).exists()).toBe(false)
  })
})

describe('focus follows each setup step (#715)', () => {
  const title = () => document.querySelector('h1')!

  test('a setup step that replaced the password form takes focus on its Protect your account heading; one the page opened on leaves focus where it was', async () => {
    fetch.mockResolvedValueOnce(TOTP_ONLY).mockResolvedValueOnce({ otpauthUri: URI })
    const taken = await mountSetup({ takeFocus: true })
    expect(title().textContent?.trim()).toBe('Protect your account')
    expect(document.activeElement).toBe(title())
    taken.unmount()

    fetch.mockResolvedValueOnce(TOTP_ONLY).mockResolvedValueOnce({ otpauthUri: URI })
    await mountSetup()
    expect(document.activeElement).toBe(document.body)
  })

  test('the first code accepted, which replaces the key and its field, moves focus to the Save your recovery codes heading', async () => {
    fetch.mockResolvedValueOnce(TOTP_ONLY).mockResolvedValueOnce({ otpauthUri: URI }).mockResolvedValueOnce({ recoveryCodes: ['AAAA-BBBB'] })
    const wrapper = await mountSetup()
    await wrapper.get('input[name="code"]').setValue('123456')
    ;(document.querySelector('input[name="code"]') as HTMLElement).focus()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(title().textContent?.trim()).toBe('Save your recovery codes')
    expect(document.activeElement).toBe(title())
  })

  test('a passkey made moves focus to the Save your recovery codes heading too', async () => {
    const webauthn = installWebAuthn()
    try {
      webauthn.create.mockResolvedValue(attestationCredential())
      fetch.mockResolvedValueOnce(BOTH).mockResolvedValueOnce(OPTIONS).mockResolvedValueOnce({ recoveryCodes: ['AAAA-BBBB'] })
      const wrapper = await mountSetup()
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(title().textContent?.trim()).toBe('Save your recovery codes')
      expect(document.activeElement).toBe(title())
    }
    finally {
      webauthn.restore()
    }
  })
})
