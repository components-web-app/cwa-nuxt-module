// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { axe } from '../../../../../../test/utils/axe'
import { withRaw } from '../../../../../../test/utils/fetch-raw'
import { attestationCredential, installWebAuthn, removeWebAuthn } from '../../../../../../test/utils/webauthn'
import TwoFactorSettings from './TwoFactorSettings.vue'
import { ssoNavigation } from '#cwa/api/sso'

const { fetch, confirm, show, refreshUser, user } = vi.hoisted(() => ({ fetch: vi.fn(), confirm: vi.fn(), show: vi.fn(), refreshUser: vi.fn(), user: { current: {} as Record<string, unknown> } }))
vi.mock('#cwa/composables/cwa', () => ({
  useCwa: () => ({
    cwaFetch: { fetch: withRaw(fetch) },
    auth: {
      get user() {
        return user.current
      },
      refreshUser,
    },
  }),
}))
vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))

const URI = 'otpauth://totp/Example:admin?secret=JBSWY3DPEHPK3PXP&issuer=Example'
const OFF = { enabled: false, methods: [], required: false, recoveryCodesRemaining: 0, passkeysAvailable: true, passkeys: [], trustedDeviceDays: 30 }
const ON = { enabled: true, methods: ['totp', 'passkey', 'recovery'], required: false, recoveryCodesRemaining: 8, passkeysAvailable: true, passkeys: [{ id: 'pk-1', name: 'Work laptop', createdAt: '2026-12-01T10:00:00+00:00', lastUsedAt: null }], trustedDeviceDays: 30 }
const CODE_REQUIRED = '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17'

function fail(statusCode: number, data?: unknown, headers: Record<string, string> = {}) {
  return Object.assign(new Error(`${statusCode}`), { statusCode, data, response: { headers: new Headers(headers) } })
}

type Routes = Record<string, unknown[]>

function answer(routes: Routes) {
  fetch.mockImplementation(async (path: string) => {
    const left = routes[path]
    if (!left?.length) {
      throw new Error(`Unexpected ${path}`)
    }
    const value = left.length > 1 ? left.shift() : left[0]
    if (value instanceof Error) {
      throw value
    }
    return value
  })
}

const posted = (path: string) => fetch.mock.calls.filter(([called]) => called === path).map(([, options]) => options.body)

async function setup(routes: Routes) {
  answer(routes)
  const wrapper = mount(TwoFactorSettings, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

function confirmWith(password: string, code?: string) {
  const refusals: unknown[] = []
  confirm.mockImplementation(async (options) => {
    const refused = await options.password.submit(password, code)
    refusals.push(refused)
    return refused === undefined
  })
  return refusals
}

async function settle() {
  await flushPromises()
  await vi.dynamicImportSettled()
  await flushPromises()
}

beforeEach(() => {
  fetch.mockReset()
  confirm.mockReset()
  show.mockReset()
  refreshUser.mockReset()
  user.current = { '@id': '/_/users/1' }
  sessionStorage.clear()
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('sign-in security in My profile (#657)', () => {
  test('turning on asks for the password alone, shows the key, and the first code turns it on and shows the recovery codes', async () => {
    const wrapper = await setup({ '/2fa': [OFF, { ...ON, passkeys: [] }], '/2fa/totp': [{ otpauthUri: URI }], '/2fa/totp/confirm': [{ recoveryCodes: ['AAAA-BBBB', 'CCCC-DDDD'] }] })
    expect(wrapper.get('[data-testid="two-factor-state"]').text()).toContain('Off')
    expect(await axe(document.body)).toHaveNoViolations()
    confirmWith('typed-password')
    await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
    await settle()
    expect(confirm.mock.calls[0]![0].password.twoFactor).toBeUndefined()
    expect(confirm.mock.calls[0]![0].description).toContain('Any connected assistants will be disconnected.')
    expect(posted('/2fa/totp')).toEqual([{ password: 'typed-password' }])
    expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
    expect(await axe(document.body)).toHaveNoViolations()

    await wrapper.get('[data-testid="two-factor-setup-form"] input').setValue('123456')
    await wrapper.get('[data-testid="two-factor-setup-form"]').trigger('submit')
    await flushPromises()
    expect(posted('/2fa/totp/confirm')).toEqual([{ code: '123456' }])
    expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="recovery-code"]').map(code => code.text())).toEqual(['AAAA-BBBB', 'CCCC-DDDD'])
    expect(wrapper.get('[data-testid="two-factor-state"]').text()).toContain('On')
    expect(refreshUser).toHaveBeenCalledTimes(1)
    expect(show).toHaveBeenCalledWith({ tone: 'success', title: 'Two-factor sign-in is on' })
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a wrong password keeps the dialog open with the reason; a wrong first code stays on the key with the reason', async () => {
    const wrapper = await setup({
      '/2fa': [OFF],
      '/2fa/totp': [fail(422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] }), { otpauthUri: URI }],
      '/2fa/totp/confirm': [fail(422, { violations: [{ propertyPath: 'code', message: 'That code is not valid.' }] })],
    })
    const refusals: unknown[] = []
    confirm.mockImplementation(async ({ password }) => {
      refusals.push(await password.submit('mistyped-password'), await password.submit('typed-password'))
      return true
    })
    await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
    await settle()
    expect(refusals).toEqual(['The password is not correct.', undefined])
    await wrapper.get('[data-testid="two-factor-setup-form"] input').setValue('000000')
    await wrapper.get('[data-testid="two-factor-setup-form"]').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('That code is not valid.')
    expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
    expect(show).not.toHaveBeenCalled()
  })

  test('making new recovery codes asks for the password and a code, sends both, and shows the new codes', async () => {
    const wrapper = await setup({ '/2fa': [ON], '/2fa/recovery_codes': [{ recoveryCodes: ['NEW1-NEW1'] }] })
    expect(wrapper.text()).toContain('8 of your recovery codes are left.')
    expect(wrapper.find('[data-testid="recovery-codes-low"]').exists()).toBe(false)
    confirmWith('typed-password', '123456')
    await wrapper.get('[data-testid="recovery-codes-regenerate"]').trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Make new recovery codes?', tone: 'danger', password: expect.objectContaining({ twoFactor: { methods: ['totp', 'passkey', 'recovery'] }, passkey: expect.any(Function) }) }))
    expect(posted('/2fa/recovery_codes')).toEqual([{ password: 'typed-password', code: '123456' }])
    expect(wrapper.findAll('[data-testid="recovery-code"]').map(code => code.text())).toEqual(['NEW1-NEW1'])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a code the API refuses goes back to the dialog on the code, and nothing is shown as failed', async () => {
    const wrapper = await setup({ '/2fa': [ON], '/2fa/recovery_codes': [fail(422, { violations: [{ propertyPath: 'code', code: CODE_REQUIRED, hint: 'totp', payload: { methods: ['totp', 'recovery'] }, message: 'That code is not valid.' }] })] })
    const refusals = confirmWith('typed-password', '000000')
    await wrapper.get('[data-testid="recovery-codes-regenerate"]').trigger('click')
    await flushPromises()
    expect(refusals).toEqual([{ twoFactor: { methods: ['totp', 'recovery'], message: 'That code is not valid.' } }])
    expect(wrapper.find('[data-testid="recovery-code"]').exists()).toBe(false)
    expect(show).not.toHaveBeenCalled()
  })

  test('too many wrong passwords is said on the password when turning on, never as a failure', async () => {
    const wrapper = await setup({ '/2fa': [OFF], '/2fa/totp': [fail(429, { title: 'An error occurred', status: 429, detail: 'Too many password attempts. Try again later.', reason: 'too_many_attempts' }, { 'Retry-After': '600' })] })
    const refusals: unknown[] = []
    confirm.mockImplementation(async ({ password }) => {
      refusals.push(await password.submit('mistyped-password'))
      return false
    })
    await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
    await settle()
    expect(refusals).toEqual(['Too many wrong passwords. Try again in 10 minutes.'])
    expect(show).not.toHaveBeenCalled()
  })

  test('too many wrong first codes is said on the code, never as a failure', async () => {
    const wrapper = await setup({ '/2fa': [OFF], '/2fa/totp': [{ otpauthUri: URI }], '/2fa/totp/confirm': [fail(429, { title: 'An error occurred', status: 429, detail: 'Too many two-factor attempts. Try again later.', reason: 'too_many_attempts' }, { 'Retry-After': '900' })] })
    confirmWith('typed-password')
    await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
    await settle()
    await wrapper.get('[data-testid="two-factor-setup-form"] input').setValue('000000')
    await wrapper.get('[data-testid="two-factor-setup-form"]').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('Too many wrong codes. Try again in 15 minutes.')
    expect(show).not.toHaveBeenCalled()
  })

  test('the limit after a code is said on the code, and before a code on the password', async () => {
    const wrapper = await setup({ '/2fa': [ON], '/2fa/recovery_codes': [fail(429, { title: 'An error occurred', status: 429, detail: 'Too many two-factor attempts. Try again later.', reason: 'too_many_attempts' }, { 'Retry-After': '900' }), fail(429, { title: 'An error occurred', status: 429, detail: 'Too many password attempts. Try again later.', reason: 'too_many_attempts' }, { 'Retry-After': '600' })] })
    const refusals: unknown[] = []
    confirm.mockImplementation(async ({ password }) => {
      refusals.push(await password.submit('typed-password', '000000'), await password.submit('typed-password'))
      return false
    })
    await wrapper.get('[data-testid="recovery-codes-regenerate"]').trigger('click')
    await flushPromises()
    expect(refusals).toEqual([{ twoFactor: { methods: [], message: 'Too many wrong codes. Try again in 15 minutes.' } }, { password: 'Too many wrong passwords. Try again in 10 minutes.' }])
    expect(show).not.toHaveBeenCalled()
  })

  test('warns when two or fewer recovery codes are left', async () => {
    const wrapper = await setup({ '/2fa': [{ ...ON, recoveryCodesRemaining: 1 }] })
    expect(wrapper.text()).toContain('1 of your recovery codes is left.')
    expect(wrapper.get('[data-testid="recovery-codes-low"]').text()).toContain('You\'re running out of recovery codes.')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('turning off sends the password and code; where it is required it can\'t be turned off', async () => {
    const wrapper = await setup({ '/2fa': [ON, OFF], '/2fa/disable': [undefined] })
    confirmWith('typed-password', '123456')
    await wrapper.get('[data-testid="two-factor-turn-off"]').trigger('click')
    await flushPromises()
    expect(posted('/2fa/disable')).toEqual([{ password: 'typed-password', code: '123456' }])
    expect(confirm.mock.calls[0]![0].lines.map(({ text }: { text: string }) => text)).toContain('Any connected assistants will be disconnected.')
    expect(wrapper.get('[data-testid="two-factor-state"]').text()).toContain('Off')
    expect(show).toHaveBeenCalledWith({ tone: 'success', title: 'Two-factor sign-in is off' })

    wrapper.unmount()
    const required = await setup({ '/2fa': [{ ...ON, required: true }] })
    expect(required.get('[data-testid="two-factor-state"]').text()).toContain('Required for your account')
    expect(required.get('[data-testid="two-factor-turn-off"]').attributes('aria-disabled') ?? required.get('[data-testid="two-factor-turn-off"]').attributes('disabled')).toBeDefined()
  })

  test('lists passkeys and removes one after the password and code', async () => {
    const wrapper = await setup({ '/2fa': [ON, { ...ON, passkeys: [] }], '/2fa/passkeys/pk-1/delete': [undefined] })
    expect(wrapper.findAll('[data-testid="passkey-row"]').map(row => row.text())).toEqual([expect.stringContaining('Work laptop')])
    expect(wrapper.get('[data-testid="passkey-row"]').text()).toContain('Never used')
    expect(await axe(document.body)).toHaveNoViolations()
    confirmWith('typed-password', '123456')
    await wrapper.get('button[aria-label="Remove the passkey Work laptop"]').trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Remove the passkey “Work laptop”?', tone: 'danger' }))
    expect(posted('/2fa/passkeys/pk-1/delete')).toEqual([{ password: 'typed-password', code: '123456' }])
    expect(wrapper.get('[data-testid="passkeys-empty"]').text()).toBe('You have no passkeys.')
  })

  test('adds a passkey: password and code, then the browser makes it, then it is saved with its name', async () => {
    const webauthn = installWebAuthn()
    try {
      webauthn.create.mockResolvedValue(attestationCredential())
      const options = { challenge: 'Y2g', rp: { name: 'Example' }, user: { id: 'dXNlcg', name: 'admin', displayName: 'admin' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }] }
      const wrapper = await setup({ '/2fa': [ON], '/2fa/passkeys/options': [options], '/2fa/passkeys': [{ id: 'pk-2', name: 'Phone', createdAt: '2026-12-09T10:00:00+00:00', lastUsedAt: null }] })
      confirmWith('typed-password', '123456')
      await wrapper.get('[data-testid="passkey-add-form"] input').setValue('Phone')
      await wrapper.get('[data-testid="passkey-add-form"]').trigger('submit')
      await flushPromises()
      expect(posted('/2fa/passkeys/options')).toEqual([{ password: 'typed-password', code: '123456' }])
      expect(webauthn.create).toHaveBeenCalledTimes(1)
      expect(posted('/2fa/passkeys')).toEqual([{ name: 'Phone', credential: expect.objectContaining({ id: 'bmV3', type: 'public-key' }) }])
      expect(show).toHaveBeenCalledWith({ tone: 'success', title: 'Passkey “Phone” added' })
    }
    finally {
      webauthn.restore()
    }
  })

  test('a passkey the browser was not allowed to make is not an error', async () => {
    const webauthn = installWebAuthn()
    try {
      webauthn.create.mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
      const wrapper = await setup({ '/2fa': [ON], '/2fa/passkeys/options': [{ challenge: 'Y2g', rp: {}, user: { id: 'dXNlcg' }, pubKeyCredParams: [] }] })
      confirmWith('typed-password', '123456')
      await wrapper.get('[data-testid="passkey-add-form"]').trigger('submit')
      await flushPromises()
      expect(posted('/2fa/passkeys')).toEqual([])
      expect(show).not.toHaveBeenCalled()
    }
    finally {
      webauthn.restore()
    }
  })

  test('a status that failed to load offers Try again', async () => {
    const wrapper = await setup({ '/2fa': [fail(500), ON] })
    expect(wrapper.emitted('update:available')).toEqual([[true]])
    expect(wrapper.get('[data-testid="two-factor-load-error"]').text()).toContain('Your sign-in security couldn\'t be loaded.')
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="two-factor-load-error"] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="two-factor-load-error"]').exists()).toBe(false)
  })

  describe('a setup skipped at sign-in', () => {
    test.each([
      [{ until: '2027-01-12T10:00:00+00:00' }, 'You skipped setup until 12 January 2027'],
      [{ until: null }, 'You chose not to set it up'],
    ])('is said on the two-factor row while it is off (%o)', async (setupSkip, line) => {
      const wrapper = await setup({ '/2fa': [{ ...OFF, setupSkip }] })
      expect(wrapper.get('[data-testid="two-factor-skipped"]').text()).toBe(line)
      expect(wrapper.get('[data-testid="two-factor-state"]').element.contains(wrapper.get('[data-testid="two-factor-skipped"]').element)).toBe(true)
    })

    test('says nothing with no skip, or once it is on', async () => {
      const none = await setup({ '/2fa': [{ ...OFF, setupSkip: null }] })
      expect(none.find('[data-testid="two-factor-skipped"]').exists()).toBe(false)
      none.unmount()
      const on = await setup({ '/2fa': [{ ...ON, setupSkip: { until: null } }] })
      expect(on.find('[data-testid="two-factor-skipped"]').exists()).toBe(false)
    })

    test('turning it on in My profile never offers a skip', async () => {
      const wrapper = await setup({ '/2fa': [{ ...OFF, canSkipSetup: true, setupSkipDays: 30, setupSkip: { until: null } }], '/2fa/totp': [{ otpauthUri: URI }] })
      confirmWith('typed-password')
      await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
      await settle()
      expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="two-factor-skip"]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('Skip for now')
    })
  })

  describe('choosing how to turn it on, and adding the other method later', () => {
    const OFF_BOTH = { ...OFF, enrolMethods: ['totp', 'passkey'] }
    const OPTIONS = { challenge: 'Y2g', rp: { name: 'Example' }, user: { id: 'dXNlcg', name: 'admin', displayName: 'admin' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }] }
    const PASSKEY_ONLY = { ...ON, methods: ['passkey', 'recovery'], enrolMethods: ['totp', 'passkey'] }
    const TOTP_ONLY = { ...ON, methods: ['totp', 'recovery'], enrolMethods: ['totp', 'passkey'], passkeys: [] }
    const cards = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('[data-testid="two-factor-method"] [role="radio"]')
    const options = (wrapper: ReturnType<typeof mount>) => cards(wrapper).map(card => card.get('[data-testid="enrol-method-title"]').text())
    const card = (wrapper: ReturnType<typeof mount>, title: string) => cards(wrapper).find(option => option.get('[data-testid="enrol-method-title"]').text() === title)!

    test('Turn on first offers an authenticator app or a passkey, and a passkey chosen turns it on with the password alone and shows the recovery codes', async () => {
      const webauthn = installWebAuthn()
      try {
        webauthn.create.mockResolvedValue(attestationCredential())
        const wrapper = await setup({ '/2fa': [OFF_BOTH, { ...ON, methods: ['passkey', 'recovery'] }], '/2fa/passkeys/options': [OPTIONS], '/2fa/passkeys': [{ recoveryCodes: ['AAAA-BBBB', 'CCCC-DDDD'] }] })
        confirmWith('typed-password')
        await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
        await settle()
        expect(confirm).not.toHaveBeenCalled()
        expect(options(wrapper)).toEqual(['Passkey', 'Authenticator app'])
        expect(card(wrapper, 'Passkey').attributes('aria-checked')).toBe('true')
        expect(wrapper.get('[data-testid="two-factor-method"] [role="radiogroup"]').attributes('aria-label')).toBe('Add a way to confirm it\'s you')
        expect(await axe(document.body)).toHaveNoViolations()

        await wrapper.get('[data-testid="two-factor-method-form"]').trigger('submit')
        await settle()
        expect(confirm.mock.calls[0]![0].password.twoFactor).toBeUndefined()
        expect(posted('/2fa/passkeys/options')).toEqual([{ password: 'typed-password' }])
        expect(webauthn.create).toHaveBeenCalledTimes(1)
        expect(posted('/2fa/passkeys')).toEqual([{ credential: expect.objectContaining({ id: 'bmV3', type: 'public-key' }) }])
        expect(wrapper.findAll('[data-testid="recovery-code"]').map(code => code.text())).toEqual(['AAAA-BBBB', 'CCCC-DDDD'])
        expect(wrapper.get('[data-testid="two-factor-state"]').text()).toContain('On')
        expect(show).toHaveBeenCalledWith({ tone: 'success', title: 'Two-factor sign-in is on' })
        expect(await axe(document.body)).toHaveNoViolations()
      }
      finally {
        webauthn.restore()
      }
    })

    test('the authenticator app chosen goes on to its QR code', async () => {
      const webauthn = installWebAuthn()
      try {
        const wrapper = await setup({ '/2fa': [OFF_BOTH], '/2fa/totp': [{ otpauthUri: URI }] })
        confirmWith('typed-password')
        await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
        await settle()
        await card(wrapper, 'Authenticator app').trigger('click')
        await wrapper.get('[data-testid="two-factor-method-form"]').trigger('submit')
        await settle()
        expect(posted('/2fa/totp')).toEqual([{ password: 'typed-password' }])
        expect(wrapper.find('[data-testid="two-factor-method"]').exists()).toBe(false)
        expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
      }
      finally {
        webauthn.restore()
      }
    })

    test.each([
      ['the API offers only the authenticator app', { ...OFF, enrolMethods: ['totp'] }, true],
      ['the browser can\'t make passkeys', OFF_BOTH, false],
    ])('Turn on goes straight to the password and the QR code when %s', async (_, status, passkeys) => {
      const webauthn = passkeys ? installWebAuthn() : { restore: removeWebAuthn() }
      try {
        const wrapper = await setup({ '/2fa': [status], '/2fa/totp': [{ otpauthUri: URI }] })
        confirmWith('typed-password')
        await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
        await settle()
        expect(wrapper.find('[data-testid="two-factor-method"]').exists()).toBe(false)
        expect(posted('/2fa/totp')).toEqual([{ password: 'typed-password' }])
        expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
      }
      finally {
        webauthn.restore()
      }
    })

    test('someone with only a passkey is offered an authenticator app, which keeps their recovery codes', async () => {
      const wrapper = await setup({ '/2fa': [PASSKEY_ONLY, { ...PASSKEY_ONLY, methods: ['totp', 'passkey', 'recovery'], enrolMethods: [] }], '/2fa/totp': [{ otpauthUri: URI }], '/2fa/totp/confirm': [undefined] })
      expect(wrapper.find('[data-testid="passkey-add"]').exists()).toBe(true)
      confirmWith('typed-password', '123456')
      await wrapper.get('[data-testid="two-factor-add-totp"]').trigger('click')
      await settle()
      expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Add an authenticator app', password: expect.objectContaining({ twoFactor: { methods: ['passkey', 'recovery'] } }) }))
      expect(posted('/2fa/totp')).toEqual([{ password: 'typed-password', code: '123456' }])
      expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
      expect(await axe(document.body)).toHaveNoViolations()

      await wrapper.get('[data-testid="two-factor-setup-form"] input').setValue('654321')
      await wrapper.get('[data-testid="two-factor-setup-form"]').trigger('submit')
      await settle()
      expect(posted('/2fa/totp/confirm')).toEqual([{ code: '654321' }])
      expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="recovery-code"]').exists()).toBe(false)
      expect(show).toHaveBeenCalledWith({ tone: 'success', title: 'Authenticator app added' })
      expect(wrapper.find('[data-testid="two-factor-add-totp"]').exists()).toBe(false)
    })

    test('the only passkey of someone with no authenticator app can\'t be removed, and says why; with another passkey or an app it can', async () => {
      const ONE = { id: 'pk-1', name: 'Work laptop', createdAt: '2026-12-01T10:00:00+00:00', lastUsedAt: null }
      const TWO = { ...ONE, id: 'pk-2', name: 'Phone' }
      const removable = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('[data-testid="passkey-row"] button').map(button => button.attributes('aria-disabled') ?? button.attributes('disabled') ?? 'enabled')
      const last = await setup({ '/2fa': [{ ...PASSKEY_ONLY, passkeys: [ONE] }] })
      expect(removable(last)).not.toContain('enabled')
      await last.get('button[aria-label="Remove the passkey Work laptop"]').trigger('click')
      await settle()
      expect(confirm).not.toHaveBeenCalled()
      expect(last.text()).toContain('This is your only way to confirm it\'s you. Add an authenticator app or another passkey first.')
      expect(await axe(document.body)).toHaveNoViolations()
      last.unmount()

      const two = await setup({ '/2fa': [{ ...PASSKEY_ONLY, passkeys: [ONE, TWO] }] })
      expect(removable(two)).toEqual(['enabled', 'enabled'])
      two.unmount()
      const withApp = await setup({ '/2fa': [{ ...ON, passkeys: [ONE] }] })
      expect(removable(withApp)).toEqual(['enabled'])
    })

    test('a remove the API refuses as the last factor says what to add first', async () => {
      const wrapper = await setup({ '/2fa': [ON], '/2fa/passkeys/pk-1/delete': [fail(409, { title: 'An error occurred', status: 409, detail: 'This is the last second factor.', reason: 'last_factor' })] })
      confirmWith('typed-password', '123456')
      await wrapper.get('button[aria-label="Remove the passkey Work laptop"]').trigger('click')
      await settle()
      expect(show).toHaveBeenCalledWith({ tone: 'error', title: 'The passkey wasn\'t removed.', description: 'This is your only way to confirm it\'s you. Add an authenticator app or another passkey first.' })
    })

    test('someone with only the authenticator app is offered a passkey, as before, and no second app; an app the API does not offer is not offered', async () => {
      const webauthn = installWebAuthn()
      try {
        const wrapper = await setup({ '/2fa': [TOTP_ONLY] })
        expect(wrapper.find('[data-testid="two-factor-add-totp"]').exists()).toBe(false)
        expect(wrapper.get('[data-testid="passkey-add"]').text()).toBe('Add a passkey')
        wrapper.unmount()
        const notOffered = await setup({ '/2fa': [{ ...PASSKEY_ONLY, enrolMethods: [] }] })
        expect(notOffered.find('[data-testid="two-factor-add-totp"]').exists()).toBe(false)
      }
      finally {
        webauthn.restore()
      }
    })
  })

  describe('for someone who signs in only with linked accounts (#658, unconfirmed: the bundle\'s security review)', () => {
    const GOOGLE = { provider: 'google', name: 'Google', email: null, linkedAt: '2026-12-01T10:00:00+00:00', lastUsedAt: '2026-12-08T09:30:00+00:00' }
    const REAUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth?state=again'

    beforeEach(() => {
      user.current = { '@id': '/_/users/1', 'ssoOnly': true }
    })

    test('turning off first sends them to sign in again with their linked account, and turns nothing off', async () => {
      const assign = vi.spyOn(ssoNavigation, 'assign').mockImplementation(() => undefined)
      const wrapper = await setup({ '/2fa': [ON], '/sso/identities': [{ identities: [GOOGLE] }], '/sso/google/reauthenticate': [{ authorizationUrl: REAUTHORIZE }] })
      confirm.mockResolvedValue(true)
      await wrapper.get('[data-testid="two-factor-turn-off"]').trigger('click')
      await settle()
      expect(confirm.mock.calls[0]![0]).toMatchObject({ title: 'Confirm it\'s you with Google', go: 'Continue with Google' })
      expect(confirm.mock.calls[0]![0].lines[1].text).toBe('Then you come back to this page. Press “Turn off” again within 5 minutes to finish.')
      expect(assign).toHaveBeenCalledExactlyOnceWith(REAUTHORIZE)
      expect(posted('/2fa/disable')).toEqual([])
      assign.mockRestore()
    })

    test('once they have signed in again, turning off asks the code alone and sends no password', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
      const wrapper = await setup({ '/2fa': [ON, OFF], '/2fa/disable': [undefined] })
      confirm.mockImplementation(async options => (await options.password.submit(options.password.given, '123456')) === undefined)
      await wrapper.get('[data-testid="two-factor-turn-off"]').trigger('click')
      await settle()
      expect(confirm.mock.calls[0]![0].password.given).toBe('')
      expect(posted('/2fa/disable')).toEqual([{ code: '123456' }])
    })

    const ranOut = fail(403, { title: 'An error occurred', status: 403, detail: 'Confirm it is you with the provider you sign in with.', reason: 'sso_reauthentication_required' })

    test('a sign-in again that ran out before turning off sends them to sign in again, with no error', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
      const assign = vi.spyOn(ssoNavigation, 'assign').mockImplementation(() => undefined)
      const wrapper = await setup({ '/2fa': [ON], '/2fa/disable': [ranOut], '/sso/identities': [{ identities: [GOOGLE] }], '/sso/google/reauthenticate': [{ authorizationUrl: REAUTHORIZE }] })
      confirm
        .mockImplementationOnce(async options => (await options.password.submit(options.password.given, '123456')) === undefined)
        .mockResolvedValueOnce(true)
      await wrapper.get('[data-testid="two-factor-turn-off"]').trigger('click')
      await settle()
      expect(confirm.mock.calls[1]![0]).toMatchObject({ title: 'Confirm it\'s you with Google' })
      expect(assign).toHaveBeenCalledExactlyOnceWith(REAUTHORIZE)
      expect(show).not.toHaveBeenCalled()
      assign.mockRestore()
    })

    test('a sign-in again that ran out before turning on sends them to sign in again, with no error', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
      const assign = vi.spyOn(ssoNavigation, 'assign').mockImplementation(() => undefined)
      const wrapper = await setup({ '/2fa': [OFF], '/2fa/totp': [ranOut], '/sso/identities': [{ identities: [GOOGLE] }], '/sso/google/reauthenticate': [{ authorizationUrl: REAUTHORIZE }] })
      confirm
        .mockImplementationOnce(async options => (await options.password.submit(options.password.given)) === undefined)
        .mockResolvedValueOnce(true)
      await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
      await settle()
      expect(confirm.mock.calls[1]![0]).toMatchObject({ title: 'Confirm it\'s you with Google' })
      expect(show).not.toHaveBeenCalled()
      assign.mockRestore()
    })

    test('once they have signed in again, turning on asks no password and sends none', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
      const wrapper = await setup({ '/2fa': [OFF], '/2fa/totp': [{ otpauthUri: URI }] })
      confirm.mockImplementation(async options => (await options.password.submit(options.password.given)) === undefined)
      await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
      await settle()
      expect(confirm.mock.calls[0]![0].password.given).toBe('')
      expect(posted('/2fa/totp')).toEqual([{}])
    })
  })

  describe('focus follows each step (#715)', () => {
    const OFF_BOTH = { ...OFF, enrolMethods: ['totp', 'passkey'] }
    const OPTIONS = { challenge: 'Y2g', rp: { name: 'Example' }, user: { id: 'dXNlcg', name: 'admin', displayName: 'admin' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }] }
    const checkedCard = () => document.querySelector('[data-testid="two-factor-method"] [role="radio"][aria-checked="true"]')
    const turnOnButton = () => document.querySelector('[data-testid="two-factor-turn-on"]')
    const codeField = () => document.querySelector('[data-testid="two-factor-setup-form"] input')
    const newCodesHeading = () => [...document.querySelectorAll('h1, h2, h3, h4')].find(heading => heading.textContent?.trim() === 'Your new recovery codes')

    test('Turn on, which the method cards replace, moves focus to the chosen card, and Cancel on the cards moves it back to Turn on', async () => {
      const webauthn = installWebAuthn()
      try {
        const wrapper = await setup({ '/2fa': [OFF_BOTH] })
        ;(turnOnButton() as HTMLElement).focus()
        await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
        await settle()
        expect(checkedCard()).not.toBeNull()
        expect(document.activeElement).toBe(checkedCard())

        await wrapper.get('[data-testid="two-factor-cancel-method"]').trigger('click')
        await settle()
        expect(document.activeElement).toBe(turnOnButton())
      }
      finally {
        webauthn.restore()
      }
    })

    test('once the password is confirmed, focus is on the Code from the app field that replaced Turn on', async () => {
      const wrapper = await setup({ '/2fa': [OFF], '/2fa/totp': [{ otpauthUri: URI }] })
      confirmWith('typed-password')
      await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
      await settle()
      expect(codeField()).not.toBeNull()
      expect(document.activeElement).toBe(codeField())
    })

    test('once the password and code are confirmed for Add authenticator app, focus is on the Code from the app field that replaced it', async () => {
      const PASSKEY_ONLY = { ...ON, methods: ['passkey', 'recovery'], enrolMethods: ['totp', 'passkey'] }
      const wrapper = await setup({ '/2fa': [PASSKEY_ONLY], '/2fa/totp': [{ otpauthUri: URI }] })
      confirmWith('typed-password', '123456')
      await wrapper.get('[data-testid="two-factor-add-totp"]').trigger('click')
      await settle()
      expect(codeField()).not.toBeNull()
      expect(document.activeElement).toBe(codeField())
    })

    test('once the password is confirmed for an authenticator app chosen on the cards, focus is on the Code from the app field; a password dialog cancelled there puts it back on Turn on', async () => {
      const webauthn = installWebAuthn()
      try {
        const wrapper = await setup({ '/2fa': [OFF_BOTH], '/2fa/totp': [{ otpauthUri: URI }] })
        confirm.mockResolvedValue(false)
        await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
        await settle()
        await wrapper.get('[data-testid="two-factor-method-form"]').trigger('submit')
        await settle()
        expect(document.activeElement).toBe(turnOnButton())

        confirmWith('typed-password')
        await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
        await settle()
        await wrapper.findAll('[data-testid="two-factor-method"] [role="radio"]').find(card => card.text().includes('Authenticator app'))!.trigger('click')
        await wrapper.get('[data-testid="two-factor-method-form"]').trigger('submit')
        await settle()
        expect(document.activeElement).toBe(codeField())
      }
      finally {
        webauthn.restore()
      }
    })

    test('once the code is accepted, focus is on the Your new recovery codes heading, and I\'ve saved them moves it to Make new recovery codes, the control now in their place', async () => {
      const wrapper = await setup({ '/2fa': [OFF, { ...ON, passkeys: [] }], '/2fa/totp': [{ otpauthUri: URI }], '/2fa/totp/confirm': [{ recoveryCodes: ['AAAA-BBBB', 'CCCC-DDDD'] }] })
      confirmWith('typed-password')
      await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
      await settle()
      await wrapper.get('[data-testid="two-factor-setup-form"] input').setValue('123456')
      await wrapper.get('[data-testid="two-factor-setup-form"]').trigger('submit')
      await settle()
      const heading = newCodesHeading()!
      expect(heading).toBeDefined()
      expect(document.activeElement).toBe(heading)
      expect(heading.getAttribute('tabindex')).toBe('-1')

      await wrapper.get('[data-testid="recovery-codes-done"]').trigger('click')
      await settle()
      expect(newCodesHeading()).toBeUndefined()
      expect(document.activeElement).toBe(document.querySelector('[data-testid="recovery-codes-regenerate"]'))
    })

    test('Cancel on the QR code form puts focus back on Turn on, the control that opened it (#746)', async () => {
      const wrapper = await setup({ '/2fa': [OFF], '/2fa/totp': [{ otpauthUri: URI }] })
      confirmWith('typed-password')
      await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
      await settle()
      ;(document.querySelector('[data-testid="two-factor-cancel-setup"]') as HTMLElement).focus()
      await wrapper.get('[data-testid="two-factor-cancel-setup"]').trigger('click')
      await settle()
      expect(codeField()).toBeNull()
      expect(turnOnButton()).not.toBeNull()
      expect(document.activeElement).toBe(turnOnButton())
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('Cancel on the QR code form for Add authenticator app puts focus back on Add authenticator app (#746)', async () => {
      const PASSKEY_ONLY = { ...ON, methods: ['passkey', 'recovery'], enrolMethods: ['totp', 'passkey'] }
      const wrapper = await setup({ '/2fa': [PASSKEY_ONLY], '/2fa/totp': [{ otpauthUri: URI }] })
      confirmWith('typed-password', '123456')
      await wrapper.get('[data-testid="two-factor-add-totp"]').trigger('click')
      await settle()
      ;(document.querySelector('[data-testid="two-factor-cancel-setup"]') as HTMLElement).focus()
      await wrapper.get('[data-testid="two-factor-cancel-setup"]').trigger('click')
      await settle()
      expect(codeField()).toBeNull()
      expect(document.activeElement).toBe(document.querySelector('[data-testid="two-factor-add-totp"]'))
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('a passkey that turns it on also moves focus to the Your new recovery codes heading', async () => {
      const webauthn = installWebAuthn()
      try {
        webauthn.create.mockResolvedValue(attestationCredential())
        const wrapper = await setup({ '/2fa': [OFF_BOTH, { ...ON, methods: ['passkey', 'recovery'] }], '/2fa/passkeys/options': [OPTIONS], '/2fa/passkeys': [{ recoveryCodes: ['AAAA-BBBB'] }] })
        confirmWith('typed-password')
        await wrapper.get('[data-testid="two-factor-turn-on"]').trigger('click')
        await settle()
        await wrapper.get('[data-testid="two-factor-method-form"]').trigger('submit')
        await settle()
        expect(newCodesHeading()).toBeDefined()
        expect(document.activeElement).toBe(newCodesHeading())
      }
      finally {
        webauthn.restore()
      }
    })
  })
})
