// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import PersonalDataDownload from './PersonalDataDownload.vue'
import { axe } from '../../../../../../test/utils/axe'
import * as cwaComposable from '#cwa/composables/cwa'

const { confirm, show, ready, reauthenticate } = vi.hoisted(() => ({ confirm: vi.fn(), show: vi.fn(), ready: vi.fn(async () => true), reauthenticate: vi.fn(async () => false) }))
vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/sso-step-up', () => ({ useSsoStepUp: () => ({ ready, reauthenticate, showLanding: vi.fn() }) }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))

enableAutoUnmount(afterEach)

const exported = { exportedAt: '2026-12-09T10:00:00+00:00', user: { username: 'me' }, truncated: { sessions: false, auditLog: false, changeHistory: false } }
const disposition = 'attachment; filename=personal-data-0b6f.json'

function fail(statusCode?: number, data?: unknown) {
  return Object.assign(new Error('failed'), { statusCode, data })
}

const codeRequired = fail(422, { violations: [{ propertyPath: 'twoFactorCode', message: 'Confirm with a code from your authenticator app.', code: '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17', payload: { methods: ['totp'] } }] })
const wrongPassword = fail(422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.', code: null }] })

let saved: { name: string, href: string | null, blob: Blob, revokedBefore: string[] }[]
let revoked: string[]

beforeEach(() => {
  saved = []
  revoked = []
  const blobs = new Map<string, Blob>()
  vi.stubGlobal('URL', Object.assign(URL, {
    createObjectURL: (blob: Blob) => {
      const url = `blob:${blobs.size}`
      blobs.set(url, blob)
      return url
    },
    revokeObjectURL: (url: string) => revoked.push(url),
  }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, href: this.getAttribute('href'), blob: blobs.get(this.getAttribute('href')!)!, revokedBefore: [...revoked] })
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  confirm.mockReset()
  show.mockReset()
  ready.mockClear()
  ready.mockResolvedValue(true)
  reauthenticate.mockClear()
  document.body.innerHTML = ''
})

async function setup(answers: unknown[], { user, props = {} }: { user?: Record<string, unknown>, props?: Record<string, unknown> } = {}) {
  const left = [...answers]
  const raw = vi.fn(async () => {
    const value = left.shift()
    if (value instanceof Error) {
      throw value
    }
    return { _data: value, headers: new Headers({ 'content-disposition': disposition }) }
  })
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({ cwaFetch: { fetch: Object.assign(vi.fn(), { raw }) }, auth: { user: { '@id': '/_api/users/me', ...user } } }) as never)
  const wrapper = mount(PersonalDataDownload, { props, attachTo: document.body })
  await flushPromises()
  return {
    wrapper,
    raw,
    requests: () => raw.mock.calls.map(([path, options]: any) => [path, options.body, options.headers['content-type'], options.method]),
    button: () => wrapper.get('[data-testid="personal-data-download"]'),
    async download() {
      await wrapper.get('[data-testid="personal-data-download"]').trigger('click')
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

describe('your own data, in My profile (#613)', () => {
  test('says in one line what the file holds, beside Download my data', async () => {
    const { wrapper, button } = await setup([])
    expect(wrapper.get('h3').text()).toBe('Your data')
    expect(wrapper.text()).toContain('A JSON file of your account, sessions, sign-in security, assistants, security log and change history.')
    expect(button().text()).toBe('Download my data')
    expect(button().attributes('aria-disabled')).toBeUndefined()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('asks for your password, posts it as JSON to /me/export, and saves the answer under the name the API gives', async () => {
    confirmWith(['secret'])
    const { download, requests } = await setup([exported])
    await download()

    expect(confirm.mock.calls[0]![0]).toMatchObject({ title: 'Confirm it\'s you', description: 'To download your data, confirm it\'s you.', go: 'Download', keep: 'Cancel', tone: 'accent' })
    expect(confirm.mock.calls[0]![0].password.given).toBeUndefined()
    expect(confirm.mock.calls[0]![0].password.twoFactor).toBeUndefined()
    expect(requests()).toEqual([['/me/export', { password: 'secret' }, 'application/json', 'POST']])
    expect(saved.map(({ name, href }) => [name, href])).toEqual([['personal-data-0b6f.json', 'blob:0']])
    expect(JSON.parse(await saved[0]!.blob.text())).toEqual(exported)
    expect(saved[0]!.blob.type).toBe('application/json;charset=utf-8')
    expect(saved[0]!.revokedBefore).toEqual([])
    await new Promise(resolve => setTimeout(resolve))
    expect(revoked).toEqual(['blob:0'])
    expect(show).not.toHaveBeenCalled()
  })

  test('a wrong password stays in the dialog and downloads nothing', async () => {
    const answers = confirmWith(['wrong'])
    const { download, requests } = await setup([wrongPassword])
    await download()

    expect(answers).toEqual([{ password: 'The password is not correct.' }])
    expect(requests()).toHaveLength(1)
    expect(saved).toEqual([])
    expect(show).not.toHaveBeenCalled()
  })

  test('with two-factor sign-in on it asks the code with the password, and sends both', async () => {
    confirmWith(['secret', '123456'])
    const { download, requests } = await setup([exported], { user: { twoFactorEnabled: true, twoFactorMethods: ['totp', 'recovery'] } })
    await download()

    expect(confirm.mock.calls[0]![0].password.twoFactor).toEqual({ methods: ['totp', 'recovery'] })
    expect(requests()).toEqual([['/me/export', { password: 'secret', twoFactorCode: '123456' }, 'application/json', 'POST']])
    expect(saved).toHaveLength(1)
  })

  test('when the API asks for a code the dialog shows it, keeping the password, and the export is sent again with it', async () => {
    const answers = confirmWith(['secret'], ['secret', '654321'])
    const { download, requests } = await setup([codeRequired, exported])
    await download()

    expect(answers).toEqual([{ twoFactor: { methods: ['totp'], message: 'Confirm with a code from your authenticator app.' } }, undefined])
    expect(requests()).toEqual([
      ['/me/export', { password: 'secret' }, 'application/json', 'POST'],
      ['/me/export', { password: 'secret', twoFactorCode: '654321' }, 'application/json', 'POST'],
    ])
    expect(saved).toHaveLength(1)
  })

  test('someone who signs in only with linked accounts signs in again first, and is never asked a password (#658)', async () => {
    ready.mockResolvedValueOnce(false)
    const { download, raw } = await setup([exported], { user: { ssoOnly: true }, props: { hash: '#account' } })
    await download()
    expect(ready).toHaveBeenCalledWith({ button: 'Download my data', hash: '#account' })
    expect(confirm).not.toHaveBeenCalled()
    expect(raw).not.toHaveBeenCalled()

    confirmWith([undefined, '123456'])
    await download()
    expect(confirm.mock.calls[0]![0].password.given).toBe('')
    expect(raw.mock.calls[0]![1].body).toEqual({ twoFactorCode: '123456' })
    expect(saved).toHaveLength(1)
  })

  test('a sign-in again that has run out sends them through it again, with no error (#658)', async () => {
    confirmWith([undefined])
    const { download } = await setup([fail(403, { reason: 'sso_reauthentication_required', detail: 'Sign in again.' })], { user: { ssoOnly: true }, props: { hash: '#account' } })
    await download()
    expect(reauthenticate).toHaveBeenCalledWith({ button: 'Download my data', hash: '#account' })
    expect(show).not.toHaveBeenCalled()
    expect(saved).toEqual([])
  })

  test('Cancel sends and saves nothing', async () => {
    confirm.mockResolvedValue(false)
    const { download, raw } = await setup([exported])
    await download()
    expect(raw).not.toHaveBeenCalled()
    expect(saved).toEqual([])
    expect(show).not.toHaveBeenCalled()
  })

  test('after the download a toast names each list cut at 10,000 entries', async () => {
    confirmWith(['secret'])
    const { download } = await setup([{ ...exported, truncated: { sessions: true, auditLog: true, changeHistory: false } }])
    await download()
    expect(saved).toHaveLength(1)
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'warning', title: 'Some lists were cut short', description: 'The file holds only the latest 10,000 entries of the sessions and security log.' })
    expect(show.mock.invocationCallOrder[0]).toBeGreaterThan(vi.mocked(HTMLAnchorElement.prototype.click).mock.invocationCallOrder[0]!)
  })

  test('an expired sign-in is said in words', async () => {
    confirmWith(['secret'])
    const { download } = await setup([fail(401, { detail: 'Sign in to export your data.' })])
    await download()
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'Your data wasn\'t downloaded.', description: 'Your sign-in has expired. Sign in again.' })
  })
})

describe('a user\'s data, in the user dialog (#613)', () => {
  const user = { iri: '/_api/users/0b6f', name: 'someone' }

  test('is Download their data, posting the admin\'s own proof to /users/{id}/export', async () => {
    confirmWith(['admin-secret', '123456'])
    const { wrapper, download, requests, button } = await setup([exported], { user: { twoFactorEnabled: true, twoFactorMethods: ['totp'] }, props: { user } })
    expect(wrapper.get('h3').text()).toBe('Their data')
    expect(wrapper.text()).toContain('A JSON file of their account,')
    expect(button().text()).toBe('Download their data')
    expect(await axe(document.body)).toHaveNoViolations()
    await download()

    expect(confirm.mock.calls[0]![0].description).toBe('To download someone\'s data, confirm it\'s you.')
    expect(confirm.mock.calls[0]![0].password.twoFactor).toEqual({ methods: ['totp'] })
    expect(requests()).toEqual([['/users/0b6f/export', { password: 'admin-secret', twoFactorCode: '123456' }, 'application/json', 'POST']])
    expect(saved.map(({ name }) => name)).toEqual(['personal-data-0b6f.json'])
  })

  test.each([
    [fail(403, { reason: 'cannot_manage_user', detail: 'You cannot manage this user.' }), 'You can\'t manage this user, so you can\'t download their data.'],
    [fail(403, { reason: 'user_admin_required', detail: 'Only a user admin can export a user\'s data.' }), 'Only a user admin can download another user\'s data.'],
    [fail(404, { detail: 'Not Found' }), 'This user wasn\'t found. They may have been deleted.'],
  ])('a refusal is said in words: %#', async (error, description) => {
    confirmWith(['admin-secret'])
    const { download } = await setup([error], { props: { user } })
    await download()
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'Their data wasn\'t downloaded.', description })
    expect(saved).toEqual([])
  })

  test('disabled with a reason, it asks nothing and sends nothing', async () => {
    const { download, raw, button } = await setup([exported], { props: { user, disabledReason: 'Download your own data in My profile.' } })
    expect(button().attributes('aria-disabled')).toBe('true')
    expect(button().text()).toContain('Download your own data in My profile.')
    expect(await axe(document.body)).toHaveNoViolations()
    await download()
    expect(ready).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
    expect(raw).not.toHaveBeenCalled()
  })
})
