import { afterEach, describe, expect, test, vi } from 'vitest'
import { createFetchError, FetchError } from 'ofetch'
import {
  addTotp,
  setupSkipLabel,
  setupSkipLeftLine,
  skipTwoFactorSetup,
  confirmAddedTotp,
  confirmTotp,
  enrolOptions,
  registerFirstPasskey,
  startPasskeyEnrolment,
  stepUpPassword,
  stepUpRefusal,
  deletePasskey,
  disableTwoFactor,
  passkeyCreationOptions,
  passkeyRequestOptions,
  readTwoFactorStatus,
  recoveryCodesFile,
  regenerateRecoveryCodes,
  registerPasskey,
  resetTwoFactor,
  startTotp,
  twoFactorChallenge,
  twoFactorMethods,
  twoFactorRefusal,
  verifyTwoFactor,
} from './two-factor'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { withRaw } from '../../../test/utils/fetch-raw'

function refused(status: number, data: unknown, headers: Record<string, string> = {}) {
  return createFetchError({
    request: 'https://api.example/2fa/verify',
    options: {},
    response: Object.assign(new Response(null, { status, headers }), { _data: data }),
  } as any)
}

const CODE_REQUIRED = '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17'

function fakeCwa(answer?: unknown, headers: Record<string, string> = {}) {
  const fetch = withRaw(vi.fn(async (_path: string, _options?: unknown) => answer), () => headers)
  return { $cwa: { cwaFetch: { fetch } } as any, fetch }
}

describe('two-factor refusals (#657)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  const LIMIT = { 'title': 'An error occurred', 'status': 429, 'Content-Type': 'application/problem+json' }

  test('the daily lock says until when, in the admin\'s date format, and that an administrator can reset it sooner', () => {
    vi.useFakeTimers({ now: new Date('2030-01-01T00:00:00Z') })
    const until = '2026-12-10T09:30:00+00:00'
    const refusal = twoFactorRefusal(refused(429, { ...LIMIT, detail: 'Too many wrong two-factor codes.', reason: 'two_factor_locked', until }, { 'Retry-After': '86400' }), 'code')
    expect(refusal).toEqual({ kind: 'locked', until, message: `Two-factor sign-in is blocked until ${formatDateTime(until)}. An administrator can reset it sooner.` })
  })

  test('a lock with no until it can read still says an administrator can reset it', () => {
    expect(twoFactorRefusal(refused(429, { reason: 'two_factor_locked' })).message).toBe('Two-factor sign-in is blocked for now. An administrator can reset it sooner.')
    expect(twoFactorRefusal(refused(429, { reason: 'two_factor_locked', until: 'soon' })).message).toBe('Two-factor sign-in is blocked for now. An administrator can reset it sooner.')
  })

  test('the 15-minute limit counts whole minutes, rounded up, from Retry-After measured against the response\'s own Date', () => {
    vi.useFakeTimers({ now: new Date('2030-01-01T00:00:00Z') })
    const dated = refused(429, { reason: 'too_many_attempts' }, { 'Date': 'Wed, 09 Dec 2026 12:00:00 GMT', 'Retry-After': 'Wed, 09 Dec 2026 12:14:01 GMT' })
    expect(twoFactorRefusal(dated, 'code')).toEqual({ kind: 'too_many_attempts', of: 'code', message: 'Too many wrong codes. Try again in 15 minutes.' })
    expect(twoFactorRefusal(refused(429, { reason: 'too_many_attempts' }, { 'Retry-After': '61' }), 'code').message).toBe('Too many wrong codes. Try again in 2 minutes.')
    expect(twoFactorRefusal(refused(429, { reason: 'too_many_attempts' }, { 'Retry-After': '1' }), 'code').message).toBe('Too many wrong codes. Try again in 1 minute.')
    expect(twoFactorRefusal(refused(429, { reason: 'too_many_attempts' }), 'code').message).toBe('Too many wrong codes. Try again later.')
  })

  test('the same limit after a password, the only thing the request had checked, says wrong passwords', () => {
    expect(twoFactorRefusal(refused(429, { reason: 'too_many_attempts', detail: 'Too many password attempts. Try again later.' }, { 'Retry-After': '900' }), 'password')).toEqual({ kind: 'too_many_attempts', of: 'password', message: 'Too many wrong passwords. Try again in 15 minutes.' })
  })

  test('the limit is never guessed from its detail: without knowing what was checked it says attempts', () => {
    expect(twoFactorRefusal(refused(429, { reason: 'too_many_attempts', detail: 'Too many password attempts. Try again later.' }, { 'Retry-After': '120' }))).toEqual({ kind: 'too_many_attempts', message: 'Too many attempts. Try again in 2 minutes.' })
    expect(twoFactorRefusal(refused(429, { detail: 'Too many password attempts. Try again later.' }), 'password')).toEqual({ kind: 'too_many_attempts', message: 'Too many attempts. Try again later.' })
  })

  test('the per-network limit names the network, in whole minutes', () => {
    expect(twoFactorRefusal(refused(429, { reason: 'too_many_requests' }, { 'Retry-After': '30' }))).toEqual({ kind: 'too_many_requests', message: 'Too many attempts from this network. Try again in 1 minute.' })
    expect(twoFactorRefusal(refused(429, { reason: 'too_many_requests' })).message).toBe('Too many attempts from this network. Try again later.')
  })

  test.each([
    ['verify', 'code'],
    ['step-up', 'twoFactorCode'],
  ])('a %s code violation keeps the API\'s words and lists the methods from its payload, never its hint', (_, field) => {
    const refusal = twoFactorRefusal(refused(422, { violations: [{ propertyPath: field, code: CODE_REQUIRED, hint: 'totp', payload: { methods: ['totp', 'passkey', 'recovery'] }, message: 'That code is not valid. Confirm with a code from your authenticator app, a passkey or a recovery code.' }] }))
    expect(refusal).toEqual({ kind: 'code', field, methods: ['totp', 'passkey', 'recovery'], sent: true, message: 'That code is not valid. Confirm with a code from your authenticator app, a passkey or a recovery code.' })
  })

  test('a step-up violation without a payload is still a code refusal, offering no method of its own', () => {
    expect(twoFactorRefusal(refused(422, { violations: [{ propertyPath: 'twoFactorCode', message: 'Confirm with a passkey.' }] }))).toMatchObject({ kind: 'code', field: 'twoFactorCode', methods: [], sent: false })
  })

  test.each([
    ['password', 'The password is not correct.'],
    ['oldPassword', 'The password is not correct.'],
  ])('a %s violation is a password refusal', (propertyPath, message) => {
    expect(twoFactorRefusal(refused(422, { violations: [{ propertyPath, message }] }))).toEqual({ kind: 'password', message })
  })

  test('another violation names its field', () => {
    expect(twoFactorRefusal(refused(422, { violations: [{ propertyPath: 'name', message: 'Name the passkey in 1 to 100 characters.' }] }))).toEqual({ kind: 'field', field: 'name', message: 'Name the passkey in 1 to 100 characters.' })
  })

  test.each([
    [401, {}, 'expired'],
    [403, { reason: 'two_factor_enrolment_required' }, 'enrolment_required'],
    [403, { reason: 'two_factor_required' }, 'required'],
    [403, { reason: 'user_admin_required', detail: 'Only a user admin can reset two-factor sign-in.' }, 'forbidden'],
    [404, { detail: 'Passkeys are not set up for this site.' }, 'no_passkeys'],
    [404, { detail: 'Not Found' }, 'failed'],
    [409, { detail: 'Two-factor sign-in is already on.' }, 'conflict'],
    [500, {}, 'failed'],
  ])('a %i %o is %s', (status, data, kind) => {
    expect(twoFactorRefusal(refused(status, data)).kind).toBe(kind)
  })

  test('a skip the site no longer allows says to set it up', () => {
    expect(twoFactorRefusal(refused(403, { reason: 'setup_skip_not_allowed', detail: 'Skipping is not allowed.' }))).toEqual({ kind: 'skip_not_allowed', message: 'You can\'t skip this any more. Set up two-factor sign-in to continue.' })
  })

  test('removing the last way to confirm it\'s you says what to add first', () => {
    expect(twoFactorRefusal(refused(409, { reason: 'last_factor', detail: 'This is the last second factor.' }))).toEqual({ kind: 'last_factor', message: 'This is your only way to confirm it\'s you. Add an authenticator app or another passkey first.' })
  })

  test('a forbidden answer keeps its reason', () => {
    expect(twoFactorRefusal(refused(403, { reason: 'cannot_manage_user', detail: 'You cannot manage this user.' }))).toEqual({ kind: 'forbidden', reason: 'cannot_manage_user', message: 'You cannot manage this user.' })
    expect(twoFactorRefusal(refused(403, { reason: 'use_disable', detail: 'Turn off your own two-factor sign-in with your password and a second factor instead.' })).message).toBe('You can\'t reset your own two-factor sign-in. Turn it off in My profile instead.')
  })

  test('no answer at all is offline', () => {
    expect(twoFactorRefusal(new FetchError('fetch failed')).kind).toBe('offline')
    expect(twoFactorRefusal(new Error('boom')).kind).toBe('offline')
  })
})

describe('the sign-in challenge (#657)', () => {
  test('reads the methods the login answered with, in a fixed order, dropping unknown ones', () => {
    expect(twoFactorChallenge({ twoFactor: { methods: ['recovery', 'sms', 'totp'] } })).toEqual({ methods: ['totp', 'recovery'] })
    expect(twoFactorMethods('passkey,totp')).toEqual(['totp', 'passkey'])
  })

  test('is nothing for a 204 sign-in', () => {
    expect(twoFactorChallenge(undefined)).toBeUndefined()
    expect(twoFactorChallenge('')).toBeUndefined()
  })

  test('keeps how long a browser may be trusted only when the API says, as it does only when this user may trust it', () => {
    expect(twoFactorChallenge({ twoFactor: { methods: ['totp'], trustedDeviceDays: 14 } })).toEqual({ methods: ['totp'], trustedDeviceDays: 14 })
    expect(twoFactorChallenge({ twoFactor: { methods: ['totp'] } })).toEqual({ methods: ['totp'] })
    expect(twoFactorChallenge({ twoFactor: { methods: ['totp'], trustedDeviceDays: 0 } })).toEqual({ methods: ['totp'] })
  })
})

describe('two-factor requests (#657)', () => {
  test.each([
    ['verify with a code', ($cwa: any) => verifyTwoFactor($cwa, '123456', false), '/2fa/verify', { code: '123456' }],
    ['verify and trust the browser', ($cwa: any) => verifyTwoFactor($cwa, '123456', true), '/2fa/verify', { code: '123456', trustDevice: true }],
    ['verify with a passkey', ($cwa: any) => verifyTwoFactor($cwa, { id: 'x' }, false), '/2fa/verify', { code: { id: 'x' } }],
    ['ask for passkey options', ($cwa: any) => passkeyRequestOptions($cwa), '/2fa/passkey_options', {}],
    ['turn it off', ($cwa: any) => disableTwoFactor($cwa, { password: 'p', code: '1' }), '/2fa/disable', { password: 'p', code: '1' }],
    ['ask to add a passkey', ($cwa: any) => passkeyCreationOptions($cwa, { password: 'p', code: '1' }), '/2fa/passkeys/options', { password: 'p', code: '1' }],
    ['add a passkey', ($cwa: any) => registerPasskey($cwa, 'Laptop', { id: 'x' }), '/2fa/passkeys', { name: 'Laptop', credential: { id: 'x' } }],
    ['remove a passkey', ($cwa: any) => deletePasskey($cwa, 'a/b', { password: 'p', code: '1' }), '/2fa/passkeys/a%2Fb/delete', { password: 'p', code: '1' }],
    ['reset a user', ($cwa: any) => resetTwoFactor($cwa, '/_api/users/0f8d'), '/2fa/reset/0f8d', {}],
    ['reset a user with the admin\'s proof', ($cwa: any) => resetTwoFactor($cwa, '/_api/users/0f8d', { password: 'p', twoFactorCode: '1' }), '/2fa/reset/0f8d', { password: 'p', twoFactorCode: '1' }],
    ['start setup with the enrolment cookie', ($cwa: any) => startTotp($cwa).catch(() => undefined), '/2fa/totp', {}],
    ['confirm setup', ($cwa: any) => confirmTotp($cwa, '123456').catch(() => undefined), '/2fa/totp/confirm', { code: '123456' }],
    ['start a first passkey with the enrolment cookie', ($cwa: any) => startPasskeyEnrolment($cwa), '/2fa/passkeys/options', {}],
    ['start a first passkey with the password', ($cwa: any) => startPasskeyEnrolment($cwa, 'p'), '/2fa/passkeys/options', { password: 'p' }],
    ['add the first passkey', ($cwa: any) => registerFirstPasskey($cwa, { id: 'x' }).catch(() => undefined), '/2fa/passkeys', { credential: { id: 'x' } }],
    ['add an authenticator app while it is on', ($cwa: any) => addTotp($cwa, { password: 'p', code: '1' }).catch(() => undefined), '/2fa/totp', { password: 'p', code: '1' }],
    ['confirm an added authenticator app', ($cwa: any) => confirmAddedTotp($cwa, '123456'), '/2fa/totp/confirm', { code: '123456' }],
  ])('%s posts JSON, saying so even with an empty body, once and never retried', async (_, call, path, body) => {
    const { $cwa, fetch } = fakeCwa()
    await call($cwa)
    expect(fetch).toHaveBeenCalledWith(path, expect.objectContaining({ method: 'POST', headers: { 'content-type': 'application/json' }, body, retry: 0 }))
  })

  test('starting the authenticator sends the password only when signed in, and refuses anything but an otpauth address', async () => {
    const { $cwa, fetch } = fakeCwa({ otpauthUri: 'otpauth://totp/Site:admin?secret=ABC' })
    expect(await startTotp($cwa, 'p')).toBe('otpauth://totp/Site:admin?secret=ABC')
    expect(fetch).toHaveBeenLastCalledWith('/2fa/totp', expect.objectContaining({ body: { password: 'p' } }))
    await startTotp($cwa)
    expect(fetch).toHaveBeenLastCalledWith('/2fa/totp', expect.objectContaining({ body: {} }))
    await expect(startTotp(fakeCwa({ otpauthUri: 'https://evil.example' }).$cwa)).rejects.toThrow(TypeError)
  })

  test('confirming and regenerating answer the recovery codes', async () => {
    const { $cwa, fetch } = fakeCwa({ recoveryCodes: ['AAAA-BBBB', 'CCCC-DDDD'] })
    expect(await confirmTotp($cwa, '123456')).toEqual(['AAAA-BBBB', 'CCCC-DDDD'])
    expect(fetch).toHaveBeenLastCalledWith('/2fa/totp/confirm', expect.objectContaining({ body: { code: '123456' } }))
    expect(await regenerateRecoveryCodes($cwa, { password: 'p', code: '1' })).toEqual(['AAAA-BBBB', 'CCCC-DDDD'])
    await expect(confirmTotp(fakeCwa({}).$cwa, '1')).rejects.toThrow(TypeError)
  })

  test('the first passkey answers the recovery codes, as the authenticator app\'s first code does', async () => {
    expect(await registerFirstPasskey(fakeCwa({ recoveryCodes: ['AAAA-BBBB'] }).$cwa, { id: 'x' })).toEqual(['AAAA-BBBB'])
    await expect(registerFirstPasskey(fakeCwa({ id: 'pk-1', name: 'Passkey' }).$cwa, { id: 'x' })).rejects.toThrow(TypeError)
  })

  test('the methods to set up are the API\'s, in its order, never one it did not name, and never a passkey the browser can\'t make', async () => {
    const { $cwa } = fakeCwa({ enabled: false, methods: [], enrolMethods: ['passkey', 'email', 'totp'], required: false, recoveryCodesRemaining: 0, passkeysAvailable: true })
    const status = await readTwoFactorStatus($cwa)
    expect(status.enrolMethods).toEqual(['totp', 'passkey'])
    expect(enrolOptions(status, true)).toEqual(['passkey', 'totp'])
    expect(enrolOptions(status, false)).toEqual(['totp'])
    expect(enrolOptions({ enrolMethods: ['passkey'] }, true)).toEqual(['passkey'])
    expect((await readTwoFactorStatus(fakeCwa({ enabled: false, methods: [] }).$cwa)).enrolMethods).toEqual([])
  })

  test('the status says whether setup can be skipped, for how long, and any skip in force', async () => {
    const status = (answer: Record<string, unknown>) => readTwoFactorStatus(fakeCwa({ enabled: false, methods: [], ...answer }).$cwa)
    expect(await status({ canSkipSetup: true, setupSkipDays: 30, setupSkip: { until: '2027-01-12T10:00:00+00:00' } })).toMatchObject({ canSkipSetup: true, setupSkipDays: 30, setupSkip: { until: '2027-01-12T10:00:00+00:00' } })
    expect(await status({ canSkipSetup: true, setupSkipDays: null, setupSkip: { until: null } })).toMatchObject({ canSkipSetup: true, setupSkipDays: null, setupSkip: { until: null } })
    expect(await status({ canSkipSetup: 'yes', setupSkipDays: '30', setupSkip: 'soon' })).toMatchObject({ canSkipSetup: false, setupSkipDays: null, setupSkip: null })
  })

  describe('days left to skip under an enforced deadline (api-components-bundle#733)', () => {
    const DATE = 'Mon, 14 Dec 2026 10:00:00 GMT'
    const ENFORCED = { enabled: false, methods: [], canSkipSetup: true, setupSkipDays: 30, setupSkipDeadlineEnforced: true }
    afterEach(() => {
      vi.useRealTimers()
    })

    const daysLeft = async (answer: Record<string, unknown>, headers: Record<string, string> = { Date: DATE }) => (await readTwoFactorStatus(fakeCwa({ ...ENFORCED, ...answer }, headers).$cwa)).setupSkipDaysLeft

    test('are counted from the response\'s own Date, never the browser clock, rounded up', async () => {
      vi.useFakeTimers({ now: new Date('2030-01-01T00:00:00Z') })
      expect(await daysLeft({ setupSkip: { until: '2026-12-17T09:00:00Z' } })).toBe(3)
      expect(await daysLeft({ setupSkip: { until: '2026-12-14T11:00:00Z' } })).toBe(1)
    })

    test('read as a line naming the days, one day as a day', () => {
      expect(setupSkipLeftLine(3)).toBe('You can skip this for 3 more days')
      expect(setupSkipLeftLine(1)).toBe('You can skip this for 1 more day')
    })

    test.each([
      ['no enforced deadline', { setupSkipDeadlineEnforced: false, setupSkip: { until: '2026-12-17T09:00:00Z' } }, { Date: DATE }],
      ['no until', { setupSkip: { until: null } }, { Date: DATE }],
      ['no skip yet', { setupSkip: null }, { Date: DATE }],
      ['no Date header', { setupSkip: { until: '2026-12-17T09:00:00Z' } }, {}],
      ['no time left', { setupSkip: { until: '2026-12-14T10:00:00Z' } }, { Date: DATE }],
    ])('are none with %s', async (_case, answer, headers) => {
      vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') })
      expect(await daysLeft(answer, headers)).toBeNull()
    })
  })

  test('skipping setup posts JSON with no body, once and never retried', async () => {
    const { $cwa, fetch } = fakeCwa()
    await skipTwoFactorSetup($cwa)
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/2fa/skip', expect.objectContaining({ method: 'POST', headers: { 'content-type': 'application/json' }, retry: 0 }))
    expect(fetch.mock.calls[0]![1]).not.toHaveProperty('body')
  })

  test.each([
    [30, 'Skip for now · we\'ll ask again in 30 days'],
    [1, 'Skip for now · we\'ll ask again in 1 day'],
    [null, 'Skip for now'],
  ])('the skip for %o days reads %s', (days, label) => {
    expect(setupSkipLabel(days)).toBe(label)
  })

  test('the status is read uncached and its lists are made safe', async () => {
    const { $cwa, fetch } = fakeCwa({ enabled: true, methods: ['totp', 'x'], required: false, recoveryCodesRemaining: 8, passkeysAvailable: true, trustedDeviceDays: 30 })
    expect(await readTwoFactorStatus($cwa)).toEqual({ enabled: true, methods: ['totp'], enrolMethods: [], required: false, recoveryCodesRemaining: 8, passkeysAvailable: true, passkeys: [], trustedDeviceDays: 30, canSkipSetup: false, setupSkipDays: null, setupSkip: null, setupSkipDaysLeft: null })
    expect(fetch).toHaveBeenCalledWith('/2fa', expect.objectContaining({ cache: 'no-store' }))
    await expect(readTwoFactorStatus(fakeCwa({}).$cwa)).rejects.toThrow(TypeError)
  })

  test('the recovery codes file names the site and lists one code a line', () => {
    expect(recoveryCodesFile(['AAAA-BBBB', 'CCCC-DDDD'], 'example.com')).toBe('Recovery codes for example.com\n\nEach code signs you in once, if you can\'t use your authenticator app or passkey.\nKeep them somewhere safe.\n\nAAAA-BBBB\nCCCC-DDDD\n')
  })
})

describe('the shared step-up (#657)', () => {
  test('a code refusal asks for the code, keeping the methods', () => {
    expect(stepUpRefusal(refused(422, { violations: [{ propertyPath: 'twoFactorCode', code: CODE_REQUIRED, payload: { methods: ['totp', 'passkey'] }, message: 'Confirm with a code from your authenticator app or a passkey.' }] }), 'password')).toEqual({ twoFactor: { methods: ['totp', 'passkey'], message: 'Confirm with a code from your authenticator app or a passkey.' } })
  })

  test.each([
    ['the daily cap', refused(429, { reason: 'two_factor_locked' })],
    ['the code limit', refused(429, { reason: 'too_many_attempts' })],
    ['the network limit', refused(429, { reason: 'too_many_requests' })],
  ])('%s, when a code was sent, is said on the code', (_, error) => {
    expect(stepUpRefusal(error, 'code')?.twoFactor?.message).toMatch(/^(Too many|Two-factor sign-in is blocked)/)
  })

  test('the code limit says wrong codes on the code, and the password limit wrong passwords on the password', () => {
    const limited = refused(429, { reason: 'too_many_attempts' }, { 'Retry-After': '600' })
    expect(stepUpRefusal(limited, 'code')).toEqual({ twoFactor: { methods: [], message: 'Too many wrong codes. Try again in 10 minutes.' } })
    expect(stepUpRefusal(limited, 'password')).toEqual({ password: 'Too many wrong passwords. Try again in 10 minutes.' })
  })

  test('only the daily lock blocks every factor in the step-up', () => {
    expect(stepUpRefusal(refused(429, { reason: 'two_factor_locked' }), 'code')?.twoFactor).toMatchObject({ methods: [], blocked: true })
    expect(stepUpRefusal(refused(429, { reason: 'too_many_attempts' }), 'code')?.twoFactor?.blocked).toBeUndefined()
    expect(stepUpRefusal(refused(429, { reason: 'too_many_requests' }), 'code')?.twoFactor?.blocked).toBeUndefined()
  })

  test('a password refusal is said on the password, anything else is not a step-up refusal', () => {
    expect(stepUpRefusal(refused(422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] }), 'password')).toEqual({ password: 'The password is not correct.' })
    expect(stepUpRefusal(refused(500, {}), 'password')).toBeUndefined()
  })

  test('asks for the code from the start only for a user with two-factor sign-in, and gets a passkey from the API\'s options', async () => {
    const { $cwa, fetch } = fakeCwa({ challenge: 'Y2g' })
    const submit = vi.fn()
    expect(stepUpPassword($cwa, { submit }, { twoFactorEnabled: false } as any).twoFactor).toBeUndefined()
    expect(stepUpPassword($cwa, { submit }, undefined).twoFactor).toBeUndefined()
    const password = stepUpPassword($cwa, { submit }, { twoFactorEnabled: true, twoFactorMethods: ['totp', 'passkey'] } as any)
    expect(password.twoFactor).toEqual({ methods: ['totp', 'passkey'] })
    expect(password.submit).toBe(submit)
    await expect(password.passkey!()).rejects.toThrow()
    expect(fetch).toHaveBeenCalledWith('/2fa/passkey_options', expect.objectContaining({ method: 'POST' }))
  })
})
