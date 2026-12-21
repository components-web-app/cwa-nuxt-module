// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import AccountErasure from './AccountErasure.vue'
import { axe } from '../../../../../../test/utils/axe'
import * as cwaComposable from '#cwa/composables/cwa'
import { httpError } from '../../../../../../test/utils/http-error'

const { confirm, choose, show, ready, reauthenticate, download, owners } = vi.hoisted(() => ({
  confirm: vi.fn(),
  choose: vi.fn(),
  show: vi.fn(),
  ready: vi.fn(async () => true),
  reauthenticate: vi.fn(async () => false),
  download: vi.fn(async () => undefined),
  owners: [] as (() => unknown)[],
}))
vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/admin/dialogs/resource-confirm', () => ({ confirmChoice: choose }))
vi.mock('#cwa/composables/internal/sso-step-up', () => ({ useSsoStepUp: () => ({ ready, reauthenticate, showLanding: vi.fn() }) }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))
vi.mock('#cwa/composables/internal/personal-data-download', () => ({
  usePersonalDataDownload: (owner: () => unknown) => {
    owners.push(owner)
    return { download }
  },
}))

enableAutoUnmount(afterEach)

afterEach(() => {
  vi.restoreAllMocks()
  confirm.mockReset()
  choose.mockReset()
  show.mockReset()
  ready.mockClear()
  ready.mockResolvedValue(true)
  reauthenticate.mockClear()
  download.mockClear()
  owners.length = 0
})

const codeRequired = httpError(422, { violations: [{ propertyPath: 'twoFactorCode', message: 'Confirm with a code from your authenticator app.', code: '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17', payload: { methods: ['totp'] } }] })
const wrongPassword = httpError(422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.', code: null }] })
const lastSuperAdmin = httpError(422, { detail: 'This is the last super admin account.', violations: [{ propertyPath: '', message: 'This is the last super admin account.', code: null }] })

async function setup(answers: unknown[], { user, props = {} }: { user?: Record<string, unknown>, props?: Record<string, unknown> } = {}) {
  const left = [...answers]
  const fetch = vi.fn(async () => {
    const value = left.shift()
    if (value instanceof Error) {
      throw value
    }
    return value
  })
  const endSession = vi.fn(async () => undefined)
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({ cwaFetch: { fetch }, auth: { user: { '@id': '/_api/users/me', 'username': 'me', 'emailAddress': 'me@example.com', ...user }, endSession } }) as never)
  const wrapper = mount(AccountErasure, { props, attachTo: document.body })
  await flushPromises()
  return {
    wrapper,
    fetch,
    endSession,
    requests: () => fetch.mock.calls.map(([path, options]: any) => [path, options.body, options.headers['content-type'], options.method]),
    button: () => wrapper.get('[data-testid="account-erasure-button"]'),
    async erase() {
      await wrapper.get('[data-testid="account-erasure-button"]').trigger('click')
      await flushPromises()
    },
  }
}

function confirmWith(...attempts: [string | undefined, string?][]) {
  const answers: unknown[] = []
  confirm.mockImplementation(async ({ password }) => {
    for (const [given, code] of attempts) {
      const typed = given ?? password.given
      answers.push(await (code === undefined ? password.submit(typed) : password.submit(typed, code)))
      if (answers.at(-1) === undefined) {
        return true
      }
    }
    return false
  })
  return answers
}

describe('Delete my account, in My profile (#620)', () => {
  test('is a danger button at the end of Account settings, saying what it does', async () => {
    const { wrapper, button } = await setup([])
    expect(wrapper.get('h3').text()).toBe('Delete my account')
    expect(wrapper.text()).toContain('Deletes your account and signs you out everywhere. Your content edits stay, without your name.')
    expect(button().text()).toBe('Delete my account')
    expect(button().attributes('aria-disabled')).toBeUndefined()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('first asks to type your email in a danger dialog that says what is deleted and what is kept, and offers your data first', async () => {
    choose.mockResolvedValue(undefined)
    const { erase, fetch } = await setup([])
    await erase()

    expect(choose).toHaveBeenCalledOnce()
    const options = choose.mock.calls[0]![1]
    expect(options).toMatchObject({ title: 'Delete your account?', keep: 'Cancel', extra: 'Download my data first', go: 'Permanently delete my account', tone: 'danger', typed: { noun: 'email', value: 'me@example.com' } })
    expect(options.lines.map(({ text }: { text: string }) => text)).toEqual([
      'Your account is deleted, and you are signed out everywhere.',
      'This deletes your sign-in details, sessions, two-factor sign-in, passkeys, linked accounts and assistant connections.',
      'Your content edits stay. Your name is removed from the change history and the security log.',
      'If you want a copy of your data, download it first.',
      'This can\'t be undone.',
    ])
    expect(options.lines.at(-1).emphasis).toBe('danger')
    expect(ready).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  test('Download my data first starts the download with the page\'s hash and deletes nothing', async () => {
    choose.mockResolvedValue('extra')
    const { erase, fetch } = await setup([], { props: { hash: '#account' } })
    await erase()

    expect(download).toHaveBeenCalledOnce()
    expect(owners.at(-1)!()).toEqual({ hash: '#account' })
    expect(confirm).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  test('then asks your password, posts it as JSON to /me/delete, ends the session without /logout and says so', async () => {
    choose.mockResolvedValue('go')
    confirmWith(['secret'])
    const { erase, requests, endSession } = await setup([undefined])
    await erase()

    expect(confirm.mock.calls[0]![0]).toMatchObject({ title: 'Confirm it\'s you', description: 'To delete your account, confirm it\'s you.', keep: 'Cancel', go: 'Permanently delete my account', tone: 'danger' })
    expect(requests()).toEqual([['/me/delete', { password: 'secret' }, 'application/json', 'POST']])
    expect(endSession).toHaveBeenCalledOnce()
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'success', title: 'Your account was deleted' })
  })

  test('a wrong password stays in the dialog, and nothing is ended', async () => {
    choose.mockResolvedValue('go')
    const answers = confirmWith(['wrong'])
    const { erase, endSession } = await setup([wrongPassword])
    await erase()

    expect(answers).toEqual([{ password: 'The password is not correct.' }])
    expect(endSession).not.toHaveBeenCalled()
    expect(show).not.toHaveBeenCalled()
  })

  test('with two-factor sign-in on, the code is asked with the password and both are sent', async () => {
    choose.mockResolvedValue('go')
    confirmWith(['secret', '123456'])
    const { erase, requests, endSession } = await setup([undefined], { user: { twoFactorEnabled: true, twoFactorMethods: ['totp'] } })
    await erase()

    expect(confirm.mock.calls[0]![0].password.twoFactor).toEqual({ methods: ['totp'] })
    expect(requests()).toEqual([['/me/delete', { password: 'secret', twoFactorCode: '123456' }, 'application/json', 'POST']])
    expect(endSession).toHaveBeenCalledOnce()
  })

  test('when the API asks for a code the dialog shows it, keeping the password, and the deletion is sent again with it', async () => {
    choose.mockResolvedValue('go')
    const answers = confirmWith(['secret'], ['secret', '654321'])
    const { erase, requests, endSession } = await setup([codeRequired, undefined])
    await erase()

    expect(answers).toEqual([{ twoFactor: { methods: ['totp'], message: 'Confirm with a code from your authenticator app.' } }, undefined])
    expect(requests()).toEqual([
      ['/me/delete', { password: 'secret' }, 'application/json', 'POST'],
      ['/me/delete', { password: 'secret', twoFactorCode: '654321' }, 'application/json', 'POST'],
    ])
    expect(endSession).toHaveBeenCalledOnce()
  })

  test('someone who signs in only with linked accounts signs in again after the typed confirm, and is never asked a password (#658)', async () => {
    choose.mockResolvedValue('go')
    ready.mockResolvedValueOnce(false)
    const { erase, fetch, endSession } = await setup([undefined], { user: { ssoOnly: true }, props: { hash: '#account' } })
    await erase()
    expect(ready).toHaveBeenCalledWith({ button: 'Delete my account', hash: '#account' })
    expect(confirm).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()

    confirmWith([undefined])
    await erase()
    expect(confirm.mock.calls[0]![0].password.given).toBe('')
    expect(fetch.mock.calls[0]![1].body).toEqual({})
    expect(endSession).toHaveBeenCalledOnce()
  })

  test('a sign-in again that has run out sends them through it again, with no error (#658)', async () => {
    choose.mockResolvedValue('go')
    confirmWith([undefined])
    const { erase, endSession } = await setup([httpError(403, { reason: 'sso_reauthentication_required', detail: 'Sign in again.' })], { user: { ssoOnly: true }, props: { hash: '#account' } })
    await erase()
    expect(reauthenticate).toHaveBeenCalledWith({ button: 'Delete my account', hash: '#account' })
    expect(show).not.toHaveBeenCalled()
    expect(endSession).not.toHaveBeenCalled()
  })

  test('Cancel at the step-up deletes nothing', async () => {
    choose.mockResolvedValue('go')
    confirm.mockResolvedValue(false)
    const { erase, fetch, endSession } = await setup([])
    await erase()
    expect(fetch).not.toHaveBeenCalled()
    expect(endSession).not.toHaveBeenCalled()
    expect(show).not.toHaveBeenCalled()
  })

  test.each([
    ['the last super admin', lastSuperAdmin, 'You\'re the last super admin. Make someone else a super admin first.'],
    ['self-deletion turned off', httpError(404, { detail: 'Not Found' }), 'Deleting your own account is turned off on this site. Ask a user admin.'],
    ['a cross-site request', httpError(403, { reason: 'cross_site', detail: 'A cross-site request to this endpoint must send a JSON content type.' }), 'A cross-site request to this endpoint must send a JSON content type.'],
  ])('a refusal is said in words and keeps the session: %s', async (_name, error, description) => {
    choose.mockResolvedValue('go')
    confirmWith(['secret'])
    const { erase, endSession } = await setup([error])
    await erase()
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'Your account wasn\'t deleted.', description })
    expect(endSession).not.toHaveBeenCalled()
  })
})

describe('Forget this user, in the user dialog (#620)', () => {
  const user = { iri: '/_api/users/0b6f', name: 'someone', email: 'someone@example.com' }

  test('is a danger button saying how it differs from Delete', async () => {
    const { wrapper, button } = await setup([], { props: { user } })
    expect(wrapper.get('h3').text()).toBe('Forget this user')
    expect(wrapper.text()).toContain('removes their name and email wherever else the site recorded them, such as failed sign-ins and content.')
    expect(button().text()).toBe('Forget this user')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('asks to type their email, then the admin\'s own proof, posts it to /users/{id}/forget and says they were forgotten', async () => {
    choose.mockResolvedValue('go')
    confirmWith(['admin-secret', '123456'])
    const { wrapper, erase, requests, endSession } = await setup([undefined], { user: { twoFactorEnabled: true, twoFactorMethods: ['totp'] }, props: { user } })
    await erase()

    const options = choose.mock.calls[0]![1]
    expect(options).toMatchObject({ title: 'Forget “someone”?', keep: 'Cancel', go: 'Forget this user', tone: 'danger', typed: { noun: 'email', value: 'someone@example.com' } })
    expect(options.extra).toBeUndefined()
    expect(options.lines.map(({ text }: { text: string }) => text)).toEqual([
      'Their account is deleted, and they are signed out everywhere.',
      'Their name and email are removed from the security log, from the change history, and from any content field that holds exactly their name, email or user address.',
      'The edits they made stay, without their name.',
      'This can\'t be undone.',
    ])
    expect(options.lines.at(-1).emphasis).toBe('danger')
    expect(confirm.mock.calls[0]![0]).toMatchObject({ description: 'To forget someone, confirm it\'s you.', go: 'Forget this user', tone: 'danger' })
    expect(requests()).toEqual([['/users/0b6f/forget', { password: 'admin-secret', twoFactorCode: '123456' }, 'application/json', 'POST']])
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'success', title: '“someone” was forgotten' })
    expect(wrapper.emitted('forgotten')).toHaveLength(1)
    expect(endSession).not.toHaveBeenCalled()
  })

  test.each([
    ['the last super admin', lastSuperAdmin, 'They\'re the last super admin. Make someone else a super admin first.'],
    ['a user they can\'t manage', httpError(403, { reason: 'cannot_manage_user', detail: 'You cannot manage this user.' }), 'You can\'t manage this user, so you can\'t forget them.'],
    ['not a user admin', httpError(403, { reason: 'user_admin_required', detail: 'Only a user admin can forget a user.' }), 'Only a user admin can forget a user.'],
    ['themselves', httpError(403, { reason: 'use_self_delete', detail: 'Delete your own account instead.' }), 'You can\'t forget yourself. Delete your account in My profile instead.'],
    ['an unknown user', httpError(404, { detail: 'Not Found' }), 'This user wasn\'t found.'],
  ])('a refusal is said in words and forgets no one: %s', async (_name, error, description) => {
    choose.mockResolvedValue('go')
    confirmWith(['admin-secret'])
    const { wrapper, erase } = await setup([error], { props: { user } })
    await erase()
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: '“someone” wasn\'t forgotten.', description })
    expect(wrapper.emitted('forgotten')).toBeUndefined()
  })

  test('disabled for yourself, pointing to My profile, it asks nothing and sends nothing', async () => {
    const { erase, fetch, button } = await setup([], { props: { user, disabledReason: 'Delete your own account in My profile.' } })
    expect(button().attributes('aria-disabled')).toBe('true')
    expect(button().text()).toContain('Delete your own account in My profile.')
    expect(await axe(document.body)).toHaveNoViolations()
    await erase()
    expect(choose).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })
})
