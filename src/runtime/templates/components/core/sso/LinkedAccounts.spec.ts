// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, routerKey } from 'vue-router'
import { axe } from '../../../../../../test/utils/axe'
import { ssoNavigation } from '#cwa/api/auth/sso'
import LinkedAccounts from './LinkedAccounts.vue'

const { fetch, confirm, show, user } = vi.hoisted(() => ({ fetch: vi.fn(), confirm: vi.fn(), show: vi.fn(), user: { current: {} as Record<string, unknown> } }))
vi.mock('#cwa/composables/public/cwa', () => ({
  useCwa: () => ({
    cwaFetch: { fetch },
    auth: {
      get user() {
        return user.current
      },
    },
  }),
}))
vi.mock('#cwa/composables/public/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/public/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))

const PROVIDERS = [
  { id: 'google', name: 'Google', preset: 'google', startUrl: 'https://api.example.com/_api/sso/google/start' },
  { id: 'microsoft', name: 'Microsoft', preset: 'microsoft', startUrl: 'https://api.example.com/_api/sso/microsoft/start' },
  { id: 'github', name: 'GitHub', preset: 'github', startUrl: 'https://api.example.com/_api/sso/github/start' },
]
const GOOGLE = { provider: 'google', name: 'Google', email: 'a***@gmail.com', linkedAt: '2026-12-01T10:00:00+00:00', lastUsedAt: '2026-12-08T09:30:00+00:00' }
const GITHUB = { provider: 'github', name: 'GitHub', email: null, linkedAt: '2026-12-02T10:00:00+00:00', lastUsedAt: null }
const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth?state=abc'
const CODE_REQUIRED = '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17'
const LAST_WAY = '8e3b6a2c-4d1f-4c7e-9b5a-2f0e6d7c1a94'

function fail(statusCode: number, data?: unknown) {
  return Object.assign(new Error(`${statusCode}`), { statusCode, data, response: { headers: new Headers() } })
}

const passwordNeeded = () => fail(422, { violations: [{ propertyPath: 'password', message: 'Enter your current password.' }] })
const codeNeeded = (sent = false) => fail(422, { violations: [{ propertyPath: 'twoFactorCode', code: CODE_REQUIRED, hint: 'totp,recovery', payload: { methods: ['totp', 'recovery'] }, message: sent ? 'That code is not valid. Confirm with a code from your authenticator app or a recovery code.' : 'Confirm with a code from your authenticator app or a recovery code.' }] })

type Answer = unknown | ((options: { method?: string, body?: Record<string, unknown> }) => unknown)

function answer(routes: Record<string, Answer[]>) {
  fetch.mockImplementation(async (path: string, options: { method?: string, body?: Record<string, unknown> } = {}) => {
    const left = routes[`${options.method ?? 'GET'} ${path}`]
    if (!left?.length) {
      throw new Error(`Unexpected ${options.method ?? 'GET'} ${path}`)
    }
    const next = left.length > 1 ? left.shift() : left[0]
    const value = typeof next === 'function' ? next(options) : next
    if (value instanceof Error) {
      throw value
    }
    return value
  })
}

const sent = (key: string) => fetch.mock.calls.filter(([path, options]) => `${options?.method ?? 'GET'} ${path}` === key).map(([, options]) => options?.body)

async function setup(routes: Record<string, Answer[]>, path = '/_cwa/account') {
  answer(routes)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:any(.*)', component: { render: () => null } }] })
  await router.push(path)
  const wrapper = mount(LinkedAccounts, { attachTo: document.body, global: { provide: { [routerKey as symbol]: router } } })
  await flushPromises()
  return { wrapper, router }
}

const row = (id: string) => document.querySelector<HTMLElement>(`[data-sso-row="${id}"]`)!
const click = async (element: Element | null) => {
  (element as HTMLElement).click()
  await flushPromises()
}

let assign: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  fetch.mockReset()
  confirm.mockReset()
  show.mockReset()
  user.current = { '@id': '/_/users/1' }
  sessionStorage.clear()
  assign = vi.spyOn(ssoNavigation, 'assign').mockImplementation(() => undefined)
})

afterEach(() => {
  assign.mockRestore()
  document.body.innerHTML = ''
})

describe('linked accounts in My profile (#658)', () => {
  test('lists every provider the site offers, a linked one with its masked email and dates, and says when it was never used', async () => {
    const { wrapper } = await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GOOGLE, GITHUB] }] })
    expect(wrapper.emitted('update:available')).toEqual([[true]])
    expect(document.querySelector('[data-testid="linked-accounts"] h2, [data-testid="linked-accounts"] h3')?.textContent?.trim()).toBe('Linked accounts')
    expect(document.body.textContent).toContain('Sign in with Google, Microsoft or GitHub instead of your password.')
    expect(row('google').textContent).toContain('a***@gmail.com')
    expect(row('google').textContent).toMatch(/Linked .+2026/)
    expect(row('google').textContent).toMatch(/Last used .+2026/)
    expect(row('google').querySelector('[data-sso-unlink]')?.getAttribute('aria-label')).toBe('Remove your Google account')
    expect(row('microsoft').textContent).toContain('Not linked')
    expect(row('microsoft').querySelector('[data-sso-link]')?.getAttribute('aria-label')).toBe('Link your Microsoft account')
    expect(row('github').textContent).toContain('Never used to sign in')
    expect(row('github').textContent).not.toContain('null')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test.each([
    ['no providers', { providers: [] }],
    ['a failed providers request', fail(503)],
  ])('with %s the section is not shown and nothing more is asked', async (_, providers) => {
    const { wrapper } = await setup({ 'GET /sso/providers': [providers] })
    expect(wrapper.emitted('update:available') ?? []).not.toContainEqual([true])
    expect(document.querySelector('[data-testid="linked-accounts"]')).toBeNull()
    expect(sent('GET /sso/identities')).toEqual([])
  })

  test('a failed list says so and Try again reads it again', async () => {
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [fail(503), { identities: [GOOGLE] }] })
    expect(document.querySelector('[data-testid="linked-accounts-load-error"]')).not.toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
    await click([...document.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Try again')!)
    expect(row('google').textContent).toContain('a***@gmail.com')
  })

  test('Link asks for the password, sends it with the page to come back to, and leaves for the provider', async () => {
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [] }], 'POST /sso/microsoft/link': [passwordNeeded(), fail(422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] }), { authorizationUrl: AUTHORIZE }] })
    const refusals: unknown[] = []
    confirm.mockImplementation(async (options) => {
      refusals.push(await options.password.submit('wrong'), await options.password.submit('secret'))
      return true
    })
    await click(row('microsoft').querySelector('[data-sso-link]'))
    expect(confirm).toHaveBeenCalledTimes(1)
    const options = confirm.mock.calls[0]![0]
    expect(options.title).toBe('Link your Microsoft account')
    expect(options.password.given).toBeUndefined()
    expect(options.password.twoFactor).toBeUndefined()
    expect(refusals).toEqual([{ password: 'The password is not correct.' }, undefined])
    expect(sent('POST /sso/microsoft/link')).toEqual([{ redirect: '/_cwa/account' }, { redirect: '/_cwa/account', password: 'wrong' }, { redirect: '/_cwa/account', password: 'secret' }])
    expect(assign).toHaveBeenCalledExactlyOnceWith(AUTHORIZE)
    expect(sessionStorage.getItem('cwa_sso_provider')).toBe('Microsoft')
    expect(show).not.toHaveBeenCalled()
  })

  test('with two-factor sign-in on, the same confirm asks for the code too and a wrong code reopens it', async () => {
    user.current = { '@id': '/_/users/1', 'twoFactorEnabled': true, 'twoFactorMethods': ['totp', 'recovery'] }
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [] }], 'POST /sso/google/link': [passwordNeeded(), codeNeeded(true), { authorizationUrl: AUTHORIZE }] })
    const refusals: unknown[] = []
    confirm.mockImplementation(async (options) => {
      refusals.push(await options.password.submit('secret', '000000'), await options.password.submit('secret', '123456'))
      return true
    })
    await click(row('google').querySelector('[data-sso-link]'))
    expect(confirm.mock.calls[0]![0].password.twoFactor).toEqual({ methods: ['totp', 'recovery'] })
    expect(refusals[0]).toEqual({ twoFactor: { methods: ['totp', 'recovery'], message: 'That code is not valid. Confirm with a code from your authenticator app or a recovery code.' } })
    expect(sent('POST /sso/google/link').slice(1)).toEqual([{ redirect: '/_cwa/account', password: 'secret', twoFactorCode: '000000' }, { redirect: '/_cwa/account', password: 'secret', twoFactorCode: '123456' }])
    expect(assign).toHaveBeenCalledExactlyOnceWith(AUTHORIZE)
  })

  test('too many tries says what was wrong, on the code when a code was sent and on the password when only the password was', async () => {
    user.current = { '@id': '/_/users/1', 'twoFactorEnabled': true, 'twoFactorMethods': ['totp', 'recovery'] }
    const limited = () => fail(429, { reason: 'too_many_attempts' })
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [] }], 'POST /sso/google/link': [passwordNeeded(), limited(), limited()] })
    const refusals: unknown[] = []
    confirm.mockImplementation(async (options) => {
      refusals.push(await options.password.submit('secret', '000000'), await options.password.submit('secret'))
      return false
    })
    await click(row('google').querySelector('[data-sso-link]'))
    expect(refusals[0]).toEqual({ twoFactor: { methods: [], message: expect.stringMatching(/^Too many wrong codes\./) } })
    expect(refusals[1]).toEqual({ password: expect.stringMatching(/^Too many wrong passwords\./) })
  })

  test('someone who signs in only with linked accounts is never asked for a password: with no second factor they leave at once', async () => {
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GOOGLE] }], 'POST /sso/github/link': [{ authorizationUrl: AUTHORIZE }] })
    await click(row('github').querySelector('[data-sso-link]'))
    expect(confirm).not.toHaveBeenCalled()
    expect(sent('POST /sso/github/link')).toEqual([{ redirect: '/_cwa/account' }])
    expect(assign).toHaveBeenCalledExactlyOnceWith(AUTHORIZE)
  })

  test('someone who signs in only with linked accounts and has a second factor is asked for the code alone', async () => {
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GOOGLE] }], 'POST /sso/github/link': [codeNeeded(), { authorizationUrl: AUTHORIZE }] })
    confirm.mockImplementation(async options => (await options.password.submit(options.password.given, '123456')) === undefined)
    await click(row('github').querySelector('[data-sso-link]'))
    const { password } = confirm.mock.calls[0]![0]
    expect(password.given).toBe('')
    expect(password.twoFactor).toEqual({ methods: ['totp', 'recovery'] })
    expect(sent('POST /sso/github/link')).toEqual([{ redirect: '/_cwa/account' }, { redirect: '/_cwa/account', twoFactorCode: '123456' }])
    expect(assign).toHaveBeenCalledExactlyOnceWith(AUTHORIZE)
  })

  test('a refusal that is not about the password or code is a toast, and nothing is opened', async () => {
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [] }], 'POST /sso/google/link': [fail(422, { violations: [{ propertyPath: 'provider', message: 'A Google account is already linked. Remove it before linking another.' }] })] })
    await click(row('google').querySelector('[data-sso-link]'))
    expect(confirm).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'Your Google account wasn\'t linked.', description: 'A Google account is already linked. Remove it before linking another.' })
  })

  test('cancelling the confirm leaves nothing behind', async () => {
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [] }], 'POST /sso/google/link': [passwordNeeded()] })
    confirm.mockResolvedValue(false)
    await click(row('google').querySelector('[data-sso-link]'))
    expect(assign).not.toHaveBeenCalled()
    expect(show).not.toHaveBeenCalled()
    expect(row('google').querySelector('[data-sso-link]')?.getAttribute('aria-busy')).not.toBe('true')
  })

  test('Remove asks with a danger confirm that takes the password, sends it, removes the account and reads the list again', async () => {
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GOOGLE, GITHUB] }, { identities: [GITHUB] }], 'POST /sso/identities/google/unlink': [fail(422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] }), undefined] })
    const refusals: unknown[] = []
    confirm.mockImplementation(async (options) => {
      refusals.push(await options.password.submit('wrong'), await options.password.submit('secret'))
      return true
    })
    await click(row('google').querySelector('[data-sso-unlink]'))
    const options = confirm.mock.calls[0]![0]
    expect(options).toMatchObject({ title: 'Remove your Google account?', go: 'Remove', tone: 'danger' })
    expect(options.password.given).toBeUndefined()
    expect(refusals).toEqual([{ password: 'The password is not correct.' }, undefined])
    expect(sent('POST /sso/identities/google/unlink')).toEqual([{ password: 'wrong' }, { password: 'secret' }])
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'success', title: 'Google account removed' })
    expect(row('google').textContent).toContain('Not linked')
  })

  test('with two-factor sign-in on, Remove asks for the code in the same confirm and sends it', async () => {
    user.current = { '@id': '/_/users/1', 'twoFactorEnabled': true, 'twoFactorMethods': ['totp', 'recovery'] }
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GOOGLE, GITHUB] }, { identities: [GITHUB] }], 'POST /sso/identities/google/unlink': [undefined] })
    confirm.mockImplementation(async options => (await options.password.submit('secret', '123456')) === undefined)
    await click(row('google').querySelector('[data-sso-unlink]'))
    expect(confirm.mock.calls[0]![0].password.twoFactor).toEqual({ methods: ['totp', 'recovery'] })
    expect(sent('POST /sso/identities/google/unlink')).toEqual([{ password: 'secret', twoFactorCode: '123456' }])
  })

  test('removing the last way to sign in is refused in words, and the account stays', async () => {
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GOOGLE] }], 'POST /sso/identities/google/unlink': [fail(422, { violations: [{ propertyPath: 'provider', code: LAST_WAY, message: 'This is the only way left to sign in to your account, so it cannot be removed.' }] })] })
    confirm.mockImplementation(async options => (await options.password.submit('secret')) === undefined)
    await click(row('google').querySelector('[data-sso-unlink]'))
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'Your Google account wasn\'t removed.', description: 'Google is the only way left to sign in to your account. Link another account first.' })
    expect(row('google').textContent).toContain('a***@gmail.com')
  })

  test('a Remove cancelled sends nothing', async () => {
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GOOGLE] }] })
    confirm.mockResolvedValue(false)
    await click(row('google').querySelector('[data-sso-unlink]'))
    expect(sent('POST /sso/identities/google/unlink')).toEqual([])
    expect(show).not.toHaveBeenCalled()
  })

  test('an account linked for them that must be linked again now they are an administrator offers Link again, says why, and has no Remove', async () => {
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [{ ...GOOGLE, needsRelink: true }] }], 'POST /sso/google/link': [{ authorizationUrl: AUTHORIZE }] })
    expect(row('google').querySelector('[data-sso-unlink]')).toBeNull()
    expect(row('google').querySelector('[data-sso-relink]')?.textContent?.trim()).toBe('Link it again to keep signing in with Google.')
    const again = row('google').querySelector('[data-sso-link]')!
    expect(again.getAttribute('aria-label')).toBe('Link your Google account again')
    expect(await axe(document.body)).toHaveNoViolations()
    await click(again)
    expect(sent('POST /sso/google/link')).toEqual([{ redirect: '/_cwa/account' }])
    expect(assign).toHaveBeenCalledExactlyOnceWith(AUTHORIZE)
  })

  test('a link limited for this network says to wait, in words', async () => {
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [] }], 'POST /sso/google/link': [fail(429, { title: 'An error occurred', status: 429, detail: 'Too many requests. Try again shortly.', reason: 'too_many_requests' })] })
    await click(row('google').querySelector('[data-sso-link]'))
    expect(confirm).not.toHaveBeenCalled()
    expect(show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tone: 'error', title: 'Your Google account wasn\'t linked.', description: expect.stringMatching(/^Too many attempts from this network\./) }))
  })

  describe('someone who signs in only with linked accounts (unconfirmed: the bundle\'s security review)', () => {
    const REAUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth?state=again'
    const reauthenticationNeeded = () => fail(403, { title: 'An error occurred', status: 403, detail: 'Sign in again with a linked account.', reason: 'sso_reauthentication_required' })

    beforeEach(() => {
      user.current = { '@id': '/_/users/1', 'ssoOnly': true }
    })

    test('Remove first sends them to sign in again with their most recently used account, saying what to press when they come back, and removes nothing', async () => {
      await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GITHUB, GOOGLE] }], 'POST /sso/google/reauthenticate': [{ authorizationUrl: REAUTHORIZE }] })
      confirm.mockResolvedValue(true)
      await click(row('github').querySelector('[data-sso-unlink]'))
      const asked = confirm.mock.calls[0]![0]
      expect(asked).toMatchObject({ title: 'Confirm it\'s you with Google', go: 'Continue with Google' })
      expect(asked.password).toBeUndefined()
      expect(asked.lines[1]).toEqual({ text: 'Then you come back to this page. Press “Remove” beside GitHub again within 5 minutes to finish.', emphasis: 'strong' })
      expect(sent('POST /sso/google/reauthenticate')).toEqual([{ redirect: '/_cwa/account' }])
      expect(assign).toHaveBeenCalledExactlyOnceWith(REAUTHORIZE)
      expect(sent('POST /sso/identities/github/unlink')).toEqual([])
    })

    test('cancelling the sign-in again sends nothing and goes nowhere', async () => {
      await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GOOGLE, GITHUB] }] })
      confirm.mockResolvedValue(false)
      await click(row('github').querySelector('[data-sso-unlink]'))
      expect(sent('POST /sso/google/reauthenticate')).toEqual([])
      expect(assign).not.toHaveBeenCalled()
      expect(row('github').querySelector('[data-sso-unlink]')?.getAttribute('aria-busy')).not.toBe('true')
    })

    test('once they have signed in again, Remove asks no password and sends none', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
      await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GOOGLE, GITHUB] }, { identities: [GOOGLE] }], 'POST /sso/identities/github/unlink': [undefined] })
      confirm.mockImplementation(async options => (await options.password.submit(options.password.given)) === undefined)
      await click(row('github').querySelector('[data-sso-unlink]'))
      expect(confirm).toHaveBeenCalledOnce()
      expect(confirm.mock.calls[0]![0].password.given).toBe('')
      expect(sent('POST /sso/identities/github/unlink')).toEqual([{}])
      expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'success', title: 'GitHub account removed' })
    })

    test('a sign-in again more than four and a half minutes old is not trusted, so they are sent again', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now() - 271_000))
      await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GOOGLE] }], 'POST /sso/google/reauthenticate': [{ authorizationUrl: REAUTHORIZE }] })
      confirm.mockResolvedValue(true)
      await click(row('microsoft').querySelector('[data-sso-link]'))
      expect(confirm.mock.calls[0]![0].title).toBe('Confirm it\'s you with Google')
      expect(assign).toHaveBeenCalledExactlyOnceWith(REAUTHORIZE)
      expect(sent('POST /sso/microsoft/link')).toEqual([])
    })

    test('when the API still asks for a fresh sign-in, Link sends them to sign in again instead of failing', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
      await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GOOGLE] }], 'POST /sso/microsoft/link': [reauthenticationNeeded()], 'POST /sso/google/reauthenticate': [{ authorizationUrl: REAUTHORIZE }] })
      confirm.mockResolvedValue(true)
      await click(row('microsoft').querySelector('[data-sso-link]'))
      expect(confirm.mock.calls[0]![0].lines[1].text).toBe('Then you come back to this page. Press “Link” beside Microsoft again within 5 minutes to finish.')
      expect(assign).toHaveBeenCalledExactlyOnceWith(REAUTHORIZE)
      expect(show).not.toHaveBeenCalled()
    })
  })

  test('coming back linked shows a toast, opens Sign-in security and drops the landing from the address', async () => {
    const { router } = await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [GOOGLE] }] }, '/_cwa/account?sso_linked=google&keep=1')
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'success', title: 'Google account linked', description: 'You can now sign in with Google.' })
    expect(router.currentRoute.value.fullPath).toBe('/_cwa/account?keep=1#security')
  })

  test.each([
    ['already_linked', 'That Microsoft account is already linked to another account here.'],
    ['cancelled', 'Linking Microsoft was cancelled.'],
    ['provider_error', 'Microsoft couldn\'t link the account just now. Try again.'],
    ['invalid_state', 'Linking Microsoft took too long, or was started in another browser. Try again.'],
    ['too_many_requests', 'Too many attempts from this network. Wait a few minutes, then link Microsoft again.'],
  ])('coming back with %s says so in words', async (code, title) => {
    sessionStorage.setItem('cwa_sso_provider', 'Microsoft')
    const { router } = await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [] }] }, `/_cwa/account?sso_error=${code}`)
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title })
    expect(router.currentRoute.value.fullPath).toBe('/_cwa/account#security')
  })

  test('a sign-in again\'s error is the page\'s to show, never a link\'s', async () => {
    sessionStorage.setItem('cwa_sso_provider', 'Microsoft')
    sessionStorage.setItem('cwa_sso_reauthenticating', JSON.stringify({ provider: 'Google', button: 'Turn off' }))
    await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [] }] }, '/_cwa/account?sso_error=wrong_account')
    expect(show).not.toHaveBeenCalled()
  })

  test('an ordinary visit leaves the address alone', async () => {
    const { router } = await setup({ 'GET /sso/providers': [{ providers: PROVIDERS }], 'GET /sso/identities': [{ identities: [] }] }, '/_cwa/account?keep=1')
    expect(show).not.toHaveBeenCalled()
    expect(router.currentRoute.value.fullPath).toBe('/_cwa/account?keep=1')
  })
})

describe('an OpenID Connect provider the site configured (api-components-bundle#673)', () => {
  const ACME = { id: 'acme', name: 'Acme sign-in', preset: 'oidc', startUrl: 'https://api.example.com/_api/sso/acme/start' }
  const ACME_LINKED = { provider: 'acme', name: 'Acme sign-in', email: 'p***@acme.test', linkedAt: '2026-12-01T10:00:00+00:00', lastUsedAt: null }
  const unavailable = () => fail(502, { title: 'An error occurred', status: 502, detail: 'Acme sign-in is not available. Try again later.', reason: 'provider_error' })

  test('is listed by the site\'s label with a key, and Link and Remove name it', async () => {
    await setup({ 'GET /sso/providers': [{ providers: [PROVIDERS[0], ACME] }], 'GET /sso/identities': [{ identities: [ACME_LINKED] }] })
    expect(document.body.textContent).toContain('Sign in with Google or Acme sign-in instead of your password.')
    expect(row('acme').textContent).toContain('Acme sign-in')
    expect(row('acme').querySelector('svg')?.getAttribute('data-sso-logo')).toBe('key')
    expect(row('google').querySelector('svg')?.getAttribute('data-sso-logo')).toBe('google')
    expect(row('acme').querySelector('[data-sso-unlink]')?.getAttribute('aria-label')).toBe('Remove your Acme sign-in account')
    expect(row('google').querySelector('[data-sso-link]')?.getAttribute('aria-label')).toBe('Link your Google account')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('one that must be linked again says so by its label', async () => {
    await setup({ 'GET /sso/providers': [{ providers: [ACME] }], 'GET /sso/identities': [{ identities: [{ ...ACME_LINKED, needsRelink: true }] }] })
    expect(row('acme').querySelector('[data-sso-relink]')?.textContent).toBe('Link it again to keep signing in with Acme sign-in.')
    expect(row('acme').querySelector('[data-sso-link]')?.getAttribute('aria-label')).toBe('Link your Acme sign-in account again')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a linked account whose provider the site no longer offers keeps its name, with a key unless it was a preset', async () => {
    await setup({ 'GET /sso/providers': [{ providers: [PROVIDERS[2]] }], 'GET /sso/identities': [{ identities: [ACME_LINKED, GOOGLE] }] })
    expect(row('acme').textContent).toContain('Acme sign-in')
    expect(row('acme').querySelector('svg')?.getAttribute('data-sso-logo')).toBe('key')
    expect(row('google').querySelector('svg')?.getAttribute('data-sso-logo')).toBe('google')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a link started while the provider can\'t be reached says so in the words of the landing, and opens nothing', async () => {
    await setup({ 'GET /sso/providers': [{ providers: [ACME] }], 'GET /sso/identities': [{ identities: [] }], 'POST /sso/acme/link': [unavailable()] })
    await click(row('acme').querySelector('[data-sso-link]'))
    expect(confirm).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'Acme sign-in couldn\'t link the account just now. Try again.' })
    expect(row('acme').querySelector('[data-sso-link]')?.getAttribute('aria-busy')).not.toBe('true')
  })

  test('the same after the password was asked for', async () => {
    await setup({ 'GET /sso/providers': [{ providers: [ACME] }], 'GET /sso/identities': [{ identities: [] }], 'POST /sso/acme/link': [passwordNeeded(), unavailable()] })
    confirm.mockImplementation(async (options) => {
      await options.password.submit('secret')
      return true
    })
    await click(row('acme').querySelector('[data-sso-link]'))
    expect(assign).not.toHaveBeenCalled()
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'Acme sign-in couldn\'t link the account just now. Try again.' })
  })

  test('a 502 the provider is not named in is not blamed on the provider', async () => {
    await setup({ 'GET /sso/providers': [{ providers: [ACME] }], 'GET /sso/identities': [{ identities: [] }], 'POST /sso/acme/link': [fail(502)] })
    await click(row('acme').querySelector('[data-sso-link]'))
    expect(show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tone: 'error', title: 'Your Acme sign-in account wasn\'t linked.' }))
  })

  test('coming back linked names it by its label', async () => {
    await setup({ 'GET /sso/providers': [{ providers: [ACME] }], 'GET /sso/identities': [{ identities: [ACME_LINKED] }] }, '/_cwa/account?sso_linked=acme')
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'success', title: 'Acme sign-in account linked', description: 'You can now sign in with Acme sign-in.' })
  })
})
