import { describe, expect, test, vi } from 'vitest'
import { deleteOwnAccount, erasureRefusal, forgetUser } from './account-erasure'

function fail(statusCode?: number, data?: unknown) {
  return Object.assign(new Error('failed'), { statusCode, data })
}

const lastSuperAdmin = fail(422, { detail: 'This is the last super admin account.', violations: [{ propertyPath: '', message: 'This is the last super admin account.', code: null }] })

function api() {
  const fetch = vi.fn(async () => undefined)
  return { fetch, $cwa: { cwaFetch: { fetch } } as never }
}

describe('the requests (api-components-bundle#671)', () => {
  test('deleting your own account is a JSON POST to /me/delete with the password and code, never retried', async () => {
    const { fetch, $cwa } = api()
    await deleteOwnAccount($cwa, { password: 'secret', twoFactorCode: '123456' })
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/me/delete', expect.objectContaining({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { password: 'secret', twoFactorCode: '123456' }, retry: 0 }))
  })

  test('forgetting a user posts the admin\'s proof to /users/{id}/forget, leaving out an empty password and a missing code', async () => {
    const { fetch, $cwa } = api()
    await forgetUser($cwa, { password: '' }, '/_api/users/0b6f')
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/users/0b6f/forget', expect.objectContaining({ method: 'POST', headers: { 'content-type': 'application/json' }, body: {}, retry: 0 }))
  })
})

describe('your own account\'s refusals, in words', () => {
  test.each([
    ['the last super admin', lastSuperAdmin, 'You\'re the last super admin. Make someone else a super admin first.'],
    ['self-deletion turned off', fail(404, { detail: 'Not Found' }), 'Deleting your own account is turned off on this site. Ask a user admin.'],
    ['a cross-site request', fail(403, { reason: 'cross_site', detail: 'A cross-site request to this endpoint must send a JSON content type.' }), 'A cross-site request to this endpoint must send a JSON content type.'],
    ['an expired sign-in', fail(401, { detail: 'Sign in to delete your account.' }), 'Your sign-in has expired. Sign in again.'],
    ['a server error', fail(500), 'Something went wrong on the server. Nothing changed. Try again.'],
    ['no answer', fail(), 'You\'re offline, or the site didn\'t answer. Check your connection, then try again.'],
  ])('%s', (_name, error, message) => {
    expect(erasureRefusal(error)).toBe(message)
  })
})

describe('forgetting a user\'s refusals, in words', () => {
  test.each([
    ['the last super admin', lastSuperAdmin, 'They\'re the last super admin. Make someone else a super admin first.'],
    ['not a user admin', fail(403, { reason: 'user_admin_required', detail: 'Only a user admin can forget a user.' }), 'Only a user admin can forget a user.'],
    ['a user they can\'t manage', fail(403, { reason: 'cannot_manage_user', detail: 'You cannot manage this user.' }), 'You can\'t manage this user, so you can\'t forget them.'],
    ['themselves', fail(403, { reason: 'use_self_delete', detail: 'Delete your own account instead.' }), 'You can\'t forget yourself. Delete your account in My profile instead.'],
    ['an unknown user', fail(404, { detail: 'Not Found' }), 'This user wasn\'t found.'],
    ['a cross-site request', fail(403, { reason: 'cross_site', detail: 'A cross-site request to this endpoint must send a JSON content type.' }), 'A cross-site request to this endpoint must send a JSON content type.'],
  ])('%s', (_name, error, message) => {
    expect(erasureRefusal(error, true)).toBe(message)
  })
})
