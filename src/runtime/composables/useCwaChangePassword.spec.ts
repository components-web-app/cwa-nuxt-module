// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createFetchError } from 'ofetch'
import * as cwaComposable from '#cwa/composables/cwa'
import { useCwaChangePassword } from '#cwa/composables/useCwaChangePassword'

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
      errors.push({ timestamp: 1, event })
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

describe('useCwaChangePassword', () => {
  test('it sends only the current and new password to the signed-in user\'s IRI', async () => {
    const { updateResource } = mockCwa(() => ({ resource: { '@id': ME } }))
    const { oldPassword, password, repeatPassword, submit } = useCwaChangePassword()
    oldPassword.value = 'old-secret'
    password.value = 'new-secret'
    repeatPassword.value = 'new-secret'
    await submit()
    expect(updateResource).toHaveBeenCalledTimes(1)
    expect(updateResource.mock.calls[0]![0].endpoint).toBe(ME)
    expect(updateResource.mock.calls[0]![0].data).toStrictEqual({ oldPassword: 'old-secret', plainPassword: 'new-secret' })
  })

  test('a repeat that does not match is a repeatPassword error and sends nothing', async () => {
    const { updateResource } = mockCwa(() => ({ resource: { '@id': ME } }))
    const { oldPassword, password, repeatPassword, submit, fieldErrors, saved } = useCwaChangePassword()
    oldPassword.value = 'old-secret'
    password.value = 'new-secret'
    repeatPassword.value = 'other'
    expect(await submit()).toBe(false)
    expect(fieldErrors.value).toStrictEqual({ repeatPassword: 'The passwords don\'t match.' })
    expect(saved.value).toBe(false)
    expect(updateResource).not.toHaveBeenCalled()
  })

  test('a 422 on oldPassword lands in fieldErrors.oldPassword, and its stored error is dismissed without a toast', async () => {
    const message = 'You have not entered your current password correctly. Please try again.'
    const { updateResource, removeError } = mockCwa(() => ({ error: violationError('oldPassword', message) }))
    const { oldPassword, password, repeatPassword, submit, fieldErrors, saved } = useCwaChangePassword()
    oldPassword.value = 'wrong'
    password.value = 'new-secret'
    repeatPassword.value = 'new-secret'
    expect(await submit()).toBe(false)
    expect(updateResource).toHaveBeenCalledTimes(1)
    expect(fieldErrors.value).toStrictEqual({ oldPassword: message })
    expect(removeError).toHaveBeenCalledWith(1)
    expect(showToast).not.toHaveBeenCalled()
    expect(saved.value).toBe(false)
    expect(oldPassword.value).toBe('wrong')
  })

  test('a new password found in a data breach says so on the new password, known by its code (#616)', async () => {
    mockCwa(() => ({ error: violationError('plainPassword', 'This password has been leaked in a data breach, it must not be used. Please use another password.', { code: 'd9bcdbfe-a9d6-4bfa-a8ff-da5fd93e0f6d' }) }))
    const { oldPassword, password, repeatPassword, submit, fieldErrors } = useCwaChangePassword()
    oldPassword.value = 'old-secret'
    password.value = 'correct horse battery staple'
    repeatPassword.value = 'correct horse battery staple'
    expect(await submit()).toBe(false)
    expect(fieldErrors.value).toStrictEqual({ password: 'This password has appeared in a data breach. Choose a different one.' })
    expect(showToast).not.toHaveBeenCalled()
  })

  test('a new password too short shows the API\'s words on the new password (#616)', async () => {
    mockCwa(() => ({ error: violationError('plainPassword', 'Use at least 12 characters.', { code: '9ff3fdc4-b214-49db-8718-39c315e33d45' }) }))
    const { oldPassword, password, repeatPassword, submit, fieldErrors } = useCwaChangePassword()
    oldPassword.value = 'old-secret'
    password.value = 'short'
    repeatPassword.value = 'short'
    await submit()
    expect(fieldErrors.value).toStrictEqual({ password: 'Use at least 12 characters.' })
  })

  test('a failure no field can show is toasted', async () => {
    mockCwa(() => ({ error: createFetchError({ options: { method: 'PATCH' }, response: { status: 500, statusText: '', _data: {} } }) }))
    const { password, repeatPassword, submit, fieldErrors } = useCwaChangePassword()
    password.value = 'new-secret'
    repeatPassword.value = 'new-secret'
    await submit()
    expect(fieldErrors.value).toStrictEqual({})
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error' }))
  })

  test('success clears all three fields and sets saved', async () => {
    const { updateResource } = mockCwa(() => ({ resource: { '@id': ME } }))
    const { oldPassword, password, repeatPassword, submit, saved, fieldErrors } = useCwaChangePassword()
    fieldErrors.value = { oldPassword: 'earlier' }
    oldPassword.value = 'old-secret'
    password.value = 'new-secret'
    repeatPassword.value = 'new-secret'
    expect(await submit()).toBe(true)
    expect(updateResource).toHaveBeenCalledTimes(1)
    expect([oldPassword.value, password.value, repeatPassword.value]).toStrictEqual(['', '', ''])
    expect(saved.value).toBe(true)
    expect(fieldErrors.value).toStrictEqual({})
  })

  describe('with two-factor sign-in (#657)', () => {
    test('a code the API asks for opens the step-up with the current password given and the methods the API lists, then sends all three', async () => {
      let calls = 0
      const { updateResource } = mockCwa(() => (++calls === 1 ? { error: codeError('Confirm with a code from your authenticator app or a passkey.', ['totp', 'passkey']) } : { resource: { '@id': ME } }))
      confirm.mockImplementation(async ({ password }) => (await password.submit(password.given, '123456')) === undefined)
      const { oldPassword, password, repeatPassword, submit, saved, fieldErrors } = useCwaChangePassword()
      oldPassword.value = 'old-secret'
      password.value = 'new-secret'
      repeatPassword.value = 'new-secret'
      expect(await submit()).toBe(true)
      expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
        title: 'Confirm it\'s you',
        go: 'Change password',
        password: expect.objectContaining({ given: 'old-secret', error: { twoFactor: { methods: ['totp', 'passkey'], message: 'Confirm with a code from your authenticator app or a passkey.' } } }),
      }))
      expect(updateResource.mock.calls[1]![0].data).toStrictEqual({ oldPassword: 'old-secret', plainPassword: 'new-secret', twoFactorCode: '123456' })
      expect(saved.value).toBe(true)
      expect(fieldErrors.value).toStrictEqual({})
      expect(showToast).not.toHaveBeenCalled()
    })

    test('a wrong code keeps the step-up open on the code; closing it keeps what was typed and shows no failure', async () => {
      mockCwa(() => ({ error: codeError('That code is not valid. Confirm with a code from your authenticator app.', ['totp']) }))
      const refusals: unknown[] = []
      confirm.mockImplementation(async ({ password }) => {
        refusals.push(await password.submit(password.given, '000000'))
        return false
      })
      const { oldPassword, password, repeatPassword, submit, fieldErrors } = useCwaChangePassword()
      oldPassword.value = 'old-secret'
      password.value = 'new-secret'
      repeatPassword.value = 'new-secret'
      expect(await submit()).toBe(false)
      expect(refusals).toEqual([{ twoFactor: { methods: ['totp'], message: 'That code is not valid. Confirm with a code from your authenticator app.' } }])
      expect(fieldErrors.value).toStrictEqual({})
      expect([oldPassword.value, password.value]).toStrictEqual(['old-secret', 'new-secret'])
      expect(showToast).not.toHaveBeenCalled()
    })

    test('a wrong current password asks for no code', async () => {
      mockCwa(() => ({ error: violationError('oldPassword', 'The password is not correct.') }))
      const { oldPassword, password, repeatPassword, submit, fieldErrors } = useCwaChangePassword()
      oldPassword.value = 'wrong'
      password.value = 'new-secret'
      repeatPassword.value = 'new-secret'
      expect(await submit()).toBe(false)
      expect(confirm).not.toHaveBeenCalled()
      expect(fieldErrors.value).toStrictEqual({ oldPassword: 'The password is not correct.' })
    })
  })

  describe('for someone who signs in only with linked accounts (#658)', () => {
    function signInAgain() {
      const fetch = vi.fn()
        .mockResolvedValueOnce({ identities: [{ provider: 'google', name: 'Google', email: null, linkedAt: '2026-12-01T00:00:00+00:00' }] })
        .mockResolvedValueOnce({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' })
      Object.assign(vi.mocked(cwaComposable.useCwa)(), { cwaFetch: { fetch } })
      confirm.mockResolvedValue(true)
      return import('#cwa/api/sso').then(({ ssoNavigation }) => vi.spyOn(ssoNavigation, 'assign').mockImplementation(() => {}))
    }

    test('no current password is needed, and none is sent once they have signed in again', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
      const { updateResource } = mockCwa(() => ({ resource: { '@id': ME } }), { ssoOnly: true })
      const { passwordNeeded, password, repeatPassword, submit } = useCwaChangePassword()
      expect(passwordNeeded.value).toBe(false)
      password.value = 'new-password'
      repeatPassword.value = 'new-password'
      expect(await submit()).toBe(true)
      expect(updateResource.mock.calls[0]![0].data).toEqual({ plainPassword: 'new-password' })
    })

    test('without a recent sign-in again they are sent to sign in again first, and nothing is saved', async () => {
      const { updateResource } = mockCwa(() => ({}), { ssoOnly: true })
      const assign = await signInAgain()
      const { password, repeatPassword, submit } = useCwaChangePassword()
      password.value = 'new-password'
      repeatPassword.value = 'new-password'
      expect(await submit()).toBe(false)
      expect(updateResource).not.toHaveBeenCalled()
      expect(assign).toHaveBeenCalledOnce()
      expect(JSON.parse(sessionStorage.getItem('cwa_sso_reauthenticating')!)).toEqual({ provider: 'Google', button: 'Change password', hash: '#account' })
    })

    test('a sign-in again that ran out before the save sends them to sign in again, with no error on a password they never see', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
      mockCwa(() => ({ error: violationError('oldPassword', 'Confirm it is you with the provider you sign in with.', { code: '7d2f4c1e-8b6a-4e3d-9f50-1a2b3c4d5e6f' }) }), { ssoOnly: true })
      const assign = await signInAgain()
      const { password, repeatPassword, submit, fieldErrors } = useCwaChangePassword()
      password.value = 'new-password'
      repeatPassword.value = 'new-password'
      expect(await submit()).toBe(false)
      expect(fieldErrors.value).toStrictEqual({})
      expect(showToast).not.toHaveBeenCalled()
      expect(assign).toHaveBeenCalledOnce()
    })

    test('someone with a password still needs it', () => {
      mockCwa(() => ({}))
      expect(useCwaChangePassword().passwordNeeded.value).toBe(true)
    })
  })
})
