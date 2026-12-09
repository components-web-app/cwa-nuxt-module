// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createFetchError } from 'ofetch'
import * as cwaComposable from '#cwa/composables/cwa'
import { useCwaChangePassword } from '#cwa/composables/useCwaChangePassword'

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }))

vi.mock('#cwa/composables/cwa-toast', () => ({
  useCwaToast: () => ({ show: showToast, dismiss: vi.fn() }),
}))

const ME = '/_/users/me-uuid'

function violationError(propertyPath: string, message: string, code?: string) {
  return createFetchError({
    options: { method: 'PATCH' },
    response: { status: 422, statusText: '', _data: { violations: [{ propertyPath, message, code }] } },
  })
}

function mockCwa(answer: (event: any) => { resource?: any, error?: any }) {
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
    auth: { user: { '@id': ME, 'roles': ['ROLE_ADMIN'] } },
    resourcesManager: { updateResource, removeError, get errors() { return errors } },
  })
  return { updateResource, removeError }
}

afterEach(() => {
  vi.restoreAllMocks()
})

beforeEach(() => {
  showToast.mockReset()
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
    mockCwa(() => ({ error: violationError('plainPassword', 'This password has been leaked in a data breach, it must not be used. Please use another password.', 'd9bcdbfe-a9d6-4bfa-a8ff-da5fd93e0f6d') }))
    const { oldPassword, password, repeatPassword, submit, fieldErrors } = useCwaChangePassword()
    oldPassword.value = 'old-secret'
    password.value = 'correct horse battery staple'
    repeatPassword.value = 'correct horse battery staple'
    expect(await submit()).toBe(false)
    expect(fieldErrors.value).toStrictEqual({ password: 'This password has appeared in a data breach. Choose a different one.' })
    expect(showToast).not.toHaveBeenCalled()
  })

  test('a new password too short shows the API\'s words on the new password (#616)', async () => {
    mockCwa(() => ({ error: violationError('plainPassword', 'Use at least 12 characters.', '9ff3fdc4-b214-49db-8718-39c315e33d45') }))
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
})
