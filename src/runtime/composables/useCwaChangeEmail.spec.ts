// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createFetchError } from 'ofetch'
import * as cwaComposable from '#cwa/composables/cwa'
import { useCwaChangeEmail } from '#cwa/composables/useCwaChangeEmail'

const { showToast, confirm } = vi.hoisted(() => ({ showToast: vi.fn(), confirm: vi.fn() }))

vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))

vi.mock('#cwa/composables/cwa-toast', () => ({
  useCwaToast: () => ({ show: showToast, dismiss: vi.fn() }),
}))

const ME = '/_/users/me-uuid'

function violationError(propertyPath: string, message: string, extra: Record<string, unknown> = {}) {
  return createFetchError({
    options: { method: 'PATCH' },
    response: { status: 422, statusText: '', _data: { violations: [{ propertyPath, message, ...extra }] } },
  })
}

function codeError(message: string, methods: string[]) {
  return violationError('twoFactorCode', message, { code: '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17', hint: methods.join(','), payload: { methods } })
}

function mockCwa(answer: (event: any) => { resource?: any, error?: any }, user: Record<string, any> = {}) {
  const errors: any[] = []
  const removeError = vi.fn()
  const updateResource = vi.fn(async (event: any) => {
    const { resource, error } = answer(event)
    if (error) {
      errors.push({ timestamp: 2, event })
    }
    event.onRequest?.(event.endpoint, Promise.resolve({ resource, error }))
    return resource
  })
  // @ts-expect-error partial mock
  vi.spyOn(cwaComposable, 'useCwa').mockReturnValue({
    auth: { user: { '@id': ME, 'roles': ['ROLE_ADMIN'], ...user } },
    resourcesManager: { updateResource, removeError, get errors() { return errors } },
  })
  return { updateResource, removeError }
}

afterEach(() => {
  vi.restoreAllMocks()
})

beforeEach(() => {
  showToast.mockReset()
  confirm.mockReset()
  sessionStorage.clear()
})

describe('useCwaChangeEmail', () => {
  test('it sends the new address with the current password to the signed-in user\'s IRI', async () => {
    const { updateResource } = mockCwa(() => ({ resource: { '@id': ME, 'newEmailAddress': 'new@example.com' } }))
    const { newEmail, oldPassword, submit } = useCwaChangeEmail()
    newEmail.value = 'new@example.com'
    oldPassword.value = 'secret'
    expect(await submit()).toBe(true)
    expect(updateResource).toHaveBeenCalledTimes(1)
    expect(updateResource.mock.calls[0]![0].endpoint).toBe(ME)
    expect(updateResource.mock.calls[0]![0].data).toStrictEqual({ newEmailAddress: 'new@example.com', oldPassword: 'secret' })
    expect([newEmail.value, oldPassword.value]).toStrictEqual(['', ''])
  })

  test('pending is the loaded user\'s address until a write returns the user, then the returned one', async () => {
    const { updateResource } = mockCwa(() => ({ resource: { '@id': ME, 'newEmailAddress': 'returned@example.com' } }), { newEmailAddress: 'loaded@example.com' })
    const { newEmail, oldPassword, submit, pending } = useCwaChangeEmail()
    expect(pending.value).toBe('loaded@example.com')
    newEmail.value = 'returned@example.com'
    oldPassword.value = 'secret'
    await submit()
    expect(updateResource).toHaveBeenCalledTimes(1)
    expect(pending.value).toBe('returned@example.com')
  })

  test('cancel sends exactly a null new address, with no password, and nothing is pending after it', async () => {
    const { updateResource } = mockCwa(() => ({ resource: { '@id': ME } }), { newEmailAddress: 'loaded@example.com' })
    const { oldPassword, cancel, pending } = useCwaChangeEmail()
    oldPassword.value = 'typed but not for cancelling'
    expect(await cancel()).toBe(true)
    expect(updateResource).toHaveBeenCalledTimes(1)
    expect(updateResource.mock.calls[0]![0].endpoint).toBe(ME)
    expect(updateResource.mock.calls[0]![0].data).toStrictEqual({ newEmailAddress: null })
    expect(pending.value).toBeUndefined()
  })

  test.each(['newEmailAddress', 'oldPassword'])('a 422 on %s lands on that field', async (field) => {
    const { updateResource, removeError } = mockCwa(() => ({ error: violationError(field, 'Not this one.') }))
    const { newEmail, oldPassword, submit, fieldErrors } = useCwaChangeEmail()
    newEmail.value = 'taken@example.com'
    oldPassword.value = 'secret'
    expect(await submit()).toBe(false)
    expect(updateResource).toHaveBeenCalledTimes(1)
    expect(fieldErrors.value).toStrictEqual({ [field]: 'Not this one.' })
    expect(removeError).toHaveBeenCalledWith(2)
    expect(showToast).not.toHaveBeenCalled()
    expect(newEmail.value).toBe('taken@example.com')
  })
})

describe('useCwaChangeEmail with two-factor sign-in (#657)', () => {
  const asked = () => codeError('Confirm with a code from your authenticator app, a passkey or a recovery code.', ['totp', 'passkey', 'recovery'])

  test('a code the API asks for opens the step-up with the code alone, offering the methods the API lists, keeps the typed password, and sends both again', async () => {
    let calls = 0
    const { updateResource } = mockCwa(() => (++calls === 1 ? { error: asked() } : { resource: { '@id': ME, 'newEmailAddress': 'new@example.com' } }), { twoFactorEnabled: true, twoFactorMethods: ['totp'] })
    confirm.mockImplementation(async ({ password }) => (await password.submit(password.given, '123456')) === undefined)
    const { newEmail, oldPassword, submit, fieldErrors } = useCwaChangeEmail()
    newEmail.value = 'new@example.com'
    oldPassword.value = 'secret'
    expect(await submit()).toBe(true)
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Confirm it\'s you',
      go: 'Change email',
      password: expect.objectContaining({ given: 'secret', error: { twoFactor: { methods: ['totp', 'passkey', 'recovery'], message: 'Confirm with a code from your authenticator app, a passkey or a recovery code.' } } }),
    }))
    expect(updateResource.mock.calls[1]![0].data).toStrictEqual({ newEmailAddress: 'new@example.com', oldPassword: 'secret', twoFactorCode: '123456' })
    expect(showToast).not.toHaveBeenCalled()
    expect(fieldErrors.value).toStrictEqual({})
    expect([newEmail.value, oldPassword.value]).toStrictEqual(['', ''])
  })

  test('a wrong code keeps the step-up open on the code; closing it keeps the form as typed', async () => {
    const { updateResource } = mockCwa(() => ({ error: codeError('That code is not valid. Confirm with a code from your authenticator app.', ['totp']) }), { twoFactorEnabled: true, twoFactorMethods: ['totp', 'recovery'] })
    const refusals: unknown[] = []
    confirm.mockImplementation(async ({ password }) => {
      refusals.push(await password.submit('secret', '000000'))
      return false
    })
    const { newEmail, oldPassword, submit, fieldErrors } = useCwaChangeEmail()
    newEmail.value = 'new@example.com'
    oldPassword.value = 'secret'
    expect(await submit()).toBe(false)
    expect(refusals).toEqual([{ twoFactor: { methods: ['totp'], message: 'That code is not valid. Confirm with a code from your authenticator app.' } }])
    expect(updateResource).toHaveBeenCalledTimes(2)
    expect(fieldErrors.value).toStrictEqual({})
    expect([newEmail.value, oldPassword.value]).toStrictEqual(['new@example.com', 'secret'])
    expect(showToast).not.toHaveBeenCalled()
  })

  test('too many wrong codes is said on the code in the step-up, never as a failed save', async () => {
    let calls = 0
    mockCwa(() => (++calls === 1
      ? { error: asked() }
      : { error: createFetchError({ options: { method: 'PATCH' }, response: { status: 429, statusText: '', headers: new Headers({ 'Retry-After': '900' }), _data: { title: 'An error occurred', status: 429, detail: 'Too many two-factor attempts. Try again later.', reason: 'too_many_attempts' } } }) }), { twoFactorEnabled: true })
    const refusals: unknown[] = []
    confirm.mockImplementation(async ({ password }) => {
      refusals.push(await password.submit('secret', '000000'))
      return false
    })
    const { newEmail, oldPassword, submit } = useCwaChangeEmail()
    newEmail.value = 'new@example.com'
    oldPassword.value = 'secret'
    expect(await submit()).toBe(false)
    expect(refusals).toEqual([{ twoFactor: { methods: [], message: 'Too many wrong codes. Try again in 15 minutes.' } }])
    expect(showToast).not.toHaveBeenCalled()
  })

  test('without a code refusal no step-up is asked', async () => {
    mockCwa(() => ({ error: violationError('oldPassword', 'The password is not correct.') }))
    const { newEmail, oldPassword, submit, fieldErrors } = useCwaChangeEmail()
    newEmail.value = 'new@example.com'
    oldPassword.value = 'wrong'
    expect(await submit()).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
    expect(fieldErrors.value).toStrictEqual({ oldPassword: 'The password is not correct.' })
  })

  describe('for someone who signs in only with linked accounts (#658, unconfirmed: the bundle\'s security review)', () => {
    test('no password is needed, and none is sent once they have signed in again', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
      const { updateResource } = mockCwa(() => ({ resource: { '@id': ME, 'newEmailAddress': 'new@example.com' } }), { ssoOnly: true })
      const { newEmail, passwordNeeded, submit } = useCwaChangeEmail()
      expect(passwordNeeded.value).toBe(false)
      newEmail.value = 'new@example.com'
      expect(await submit()).toBe(true)
      expect(updateResource.mock.calls[0]![0].data).toEqual({ newEmailAddress: 'new@example.com' })
    })

    test('without a recent sign-in again they are asked to sign in again first, and nothing is sent', async () => {
      const { updateResource } = mockCwa(() => ({}), { ssoOnly: true })
      const fetch = vi.fn(async () => ({ identities: [] }))
      Object.assign(vi.mocked(cwaComposable.useCwa)(), { cwaFetch: { fetch } })
      const { newEmail, submit } = useCwaChangeEmail()
      newEmail.value = 'new@example.com'
      expect(await submit()).toBe(false)
      expect(fetch).toHaveBeenCalledWith('/sso/identities', expect.anything())
      expect(updateResource).not.toHaveBeenCalled()
    })

    test('the address they typed is kept for when they come back from signing in again', async () => {
      mockCwa(() => ({}), { ssoOnly: true })
      const fetch = vi.fn()
        .mockResolvedValueOnce({ identities: [{ provider: 'google', name: 'Google', email: null, linkedAt: '2026-12-01T00:00:00+00:00' }] })
        .mockResolvedValueOnce({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' })
      Object.assign(vi.mocked(cwaComposable.useCwa)(), { cwaFetch: { fetch } })
      const { ssoNavigation } = await import('#cwa/api/sso')
      const assign = vi.spyOn(ssoNavigation, 'assign').mockImplementation(() => {})
      confirm.mockResolvedValue(true)
      const { newEmail, submit } = useCwaChangeEmail()
      newEmail.value = 'new@example.com'
      expect(await submit()).toBe(false)
      expect(assign).toHaveBeenCalledOnce()
      expect(JSON.parse(sessionStorage.getItem('cwa_sso_reauthenticating')!)).toMatchObject({ button: 'Change email', hash: '#account', keep: 'new@example.com' })
    })

    test('a sign-in again that ran out before the save asks them to sign in again, keeping the address, with no error on a password they never see', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
      const { updateResource } = mockCwa(() => ({ error: violationError('oldPassword', 'Confirm it is you with the provider you sign in with.', { code: '7d2f4c1e-8b6a-4e3d-9f50-1a2b3c4d5e6f' }) }), { ssoOnly: true })
      const fetch = vi.fn()
        .mockResolvedValueOnce({ identities: [{ provider: 'google', name: 'Google', email: null, linkedAt: '2026-12-01T00:00:00+00:00' }] })
        .mockResolvedValueOnce({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' })
      Object.assign(vi.mocked(cwaComposable.useCwa)(), { cwaFetch: { fetch } })
      const { ssoNavigation } = await import('#cwa/api/sso')
      const assign = vi.spyOn(ssoNavigation, 'assign').mockImplementation(() => {})
      confirm.mockResolvedValue(true)
      const { newEmail, submit, fieldErrors } = useCwaChangeEmail()
      newEmail.value = 'new@example.com'
      expect(await submit()).toBe(false)
      expect(updateResource).toHaveBeenCalledOnce()
      expect(fieldErrors.value).toStrictEqual({})
      expect(showToast).not.toHaveBeenCalled()
      expect(assign).toHaveBeenCalledOnce()
      expect(JSON.parse(sessionStorage.getItem('cwa_sso_reauthenticating')!)).toMatchObject({ keep: 'new@example.com' })
    })

    test('someone with a password still needs it', () => {
      mockCwa(() => ({}))
      expect(useCwaChangeEmail().passwordNeeded.value).toBe(true)
    })
  })
})
