// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, routerKey } from 'vue-router'
import { useSsoStepUp } from './sso-step-up'

const { show, fetch, confirm, assign } = vi.hoisted(() => ({ show: vi.fn(), fetch: vi.fn(), confirm: vi.fn(), assign: vi.fn() }))
vi.mock('#cwa/composables/public/cwa', () => ({ useCwa: () => ({ cwaFetch: { fetch }, auth: { user: { '@id': '/_/users/1', 'ssoOnly': true } } }) }))
vi.mock('#cwa/composables/public/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/public/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))

async function land(path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:any(.*)', component: { render: () => null } }] })
  await router.push(path)
  let stepUp!: ReturnType<typeof useSsoStepUp>
  mount(defineComponent({
    setup() {
      stepUp = useSsoStepUp()
      return () => h('div')
    },
  }), { global: { provide: { [routerKey as symbol]: router } } })
  const landed = await stepUp.showLanding()
  await flushPromises()
  return { router, stepUp, landed }
}

beforeEach(async () => {
  show.mockReset()
  fetch.mockReset()
  confirm.mockReset()
  assign.mockReset()
  sessionStorage.clear()
  const { ssoNavigation } = await import('#cwa/api/auth/sso')
  ssoNavigation.assign = assign
})

describe('coming back from signing in again with a linked account (#658, unconfirmed: the bundle\'s security review)', () => {
  test('says what to press to finish, opens the tab it was pressed on, drops the landing and counts as a recent sign-in', async () => {
    sessionStorage.setItem('cwa_sso_reauthenticating', JSON.stringify({ provider: 'Google', button: 'Turn off', hash: '#security' }))
    const { router, stepUp } = await land('/_cwa/account?sso_reauthenticated=google&keep=1')
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'success', title: 'Signed in again with Google', description: 'Press “Turn off” again within 5 minutes to finish.' })
    expect(router.currentRoute.value.fullPath).toBe('/_cwa/account?keep=1#security')
    expect(sessionStorage.getItem('cwa_sso_reauthenticating')).toBeNull()
    expect(await stepUp.ready({ button: 'Turn off' })).toBe(true)
  })

  test('names what the button was beside, so a list row is clear', async () => {
    sessionStorage.setItem('cwa_sso_reauthenticating', JSON.stringify({ provider: 'GitHub', button: 'Remove', beside: 'Google', hash: '#security' }))
    await land('/_cwa/account?sso_reauthenticated=github')
    expect(show.mock.calls[0]![0].description).toBe('Press “Remove” beside Google again within 5 minutes to finish.')
  })

  test('an ordinary visit says nothing and counts as no sign-in', async () => {
    const { router } = await land('/_cwa/account?keep=1')
    expect(show).not.toHaveBeenCalled()
    expect(router.currentRoute.value.fullPath).toBe('/_cwa/account?keep=1')
    expect(sessionStorage.getItem('cwa_sso_reauthenticated')).toBeNull()
  })
})

describe('a sign-in again that failed (#658)', () => {
  test.each([
    ['wrong_account', 'That isn\'t the Google account linked to you. Sign in again with the linked one.'],
    ['reauthentication_required', 'Google didn\'t ask you to sign in again, so it couldn\'t confirm it\'s you. Sign out of Google, then try again.'],
    ['link_required', 'Your Google account must be linked again before it can confirm it\'s you. Ask another administrator for help.'],
    ['cancelled', 'Signing in again with Google was cancelled.'],
    ['provider_error', 'Google couldn\'t sign you in just now. Try again.'],
    ['invalid_state', 'Signing in again took too long, or was started in another browser. Try again.'],
    ['too_many_requests', 'Too many attempts from this network. Wait a few minutes, then try again.'],
    ['something_new', 'Signing in again with Google didn\'t work. Try again.'],
  ])('%s lands on the page it started on and is put in words', async (error, description) => {
    sessionStorage.setItem('cwa_sso_reauthenticating', JSON.stringify({ provider: 'Google', button: 'Change email', hash: '#account', keep: 'new@example.com' }))
    const { router, stepUp, landed } = await land(`/_cwa/connect?request=abc&sso_error=${error}`)
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'We couldn\'t confirm it\'s you.', description })
    expect(router.currentRoute.value.fullPath).toBe('/_cwa/connect?request=abc#account')
    expect(sessionStorage.getItem('cwa_sso_reauthenticating')).toBeNull()
    expect(landed?.keep).toBe('new@example.com')
    confirm.mockResolvedValue(false)
    fetch.mockResolvedValue({ identities: [{ provider: 'google', name: 'Google', email: null, linkedAt: '2026-12-01T00:00:00+00:00' }] })
    expect(await stepUp.ready({ button: 'Change email' })).toBe(false)
  })

  test('a link\'s error, with no sign-in again waiting, is left for the linked accounts', async () => {
    const { router, landed } = await land('/_cwa/account?sso_error=already_linked')
    expect(show).not.toHaveBeenCalled()
    expect(landed).toBeUndefined()
    expect(router.currentRoute.value.fullPath).toBe('/_cwa/account?sso_error=already_linked')
  })
})

describe('signing in again keeps the page it was asked on', () => {
  test('comes back to the same address, query included, and keeps what was typed for when it lands', async () => {
    const { router, stepUp } = await land('/_cwa/connect?request=abc&sso_error=cancelled')
    await router.replace('/_cwa/connect?request=abc')
    fetch.mockResolvedValueOnce({ identities: [{ provider: 'github', name: 'GitHub', email: null, linkedAt: '2026-12-01T00:00:00+00:00' }] })
    fetch.mockResolvedValueOnce({ authorizationUrl: 'https://github.com/login/oauth/authorize?x=1' })
    confirm.mockResolvedValue(true)
    expect(await stepUp.ready({ button: 'Allow', keep: 'typed' })).toBe(false)
    expect(fetch).toHaveBeenLastCalledWith('/sso/github/reauthenticate', expect.objectContaining({ method: 'POST', body: { redirect: '/_cwa/connect?request=abc' } }))
    expect(assign).toHaveBeenCalledExactlyOnceWith('https://github.com/login/oauth/authorize?x=1')
    expect(JSON.parse(sessionStorage.getItem('cwa_sso_reauthenticating')!)).toEqual({ provider: 'GitHub', button: 'Allow', keep: 'typed' })
  })

  test('a landing that came back with a reason is not sent back again', async () => {
    const { router, stepUp } = await land('/_cwa/account')
    await router.replace('/_cwa/account?sso_error=cancelled&tab=1')
    fetch.mockResolvedValueOnce({ identities: [{ provider: 'github', name: 'GitHub', email: null, linkedAt: '2026-12-01T00:00:00+00:00' }] })
    fetch.mockResolvedValueOnce({ authorizationUrl: 'https://github.com/login/oauth/authorize?x=1' })
    confirm.mockResolvedValue(true)
    await stepUp.reauthenticate({ button: 'Turn off' })
    expect(fetch).toHaveBeenLastCalledWith('/sso/github/reauthenticate', expect.objectContaining({ body: { redirect: '/_cwa/account?tab=1' } }))
  })
})

describe('which linked account to sign in again with', () => {
  test('never one that must be linked again, which the provider can\'t use to confirm it\'s you', async () => {
    const { stepUp } = await land('/_cwa/account')
    fetch.mockResolvedValueOnce({ identities: [
      { provider: 'google', name: 'Google', email: null, linkedAt: '2026-12-08T00:00:00+00:00', needsRelink: true },
      { provider: 'github', name: 'GitHub', email: null, linkedAt: '2026-12-01T00:00:00+00:00' },
    ] })
    fetch.mockResolvedValueOnce({ authorizationUrl: 'https://github.com/login/oauth/authorize?x=1' })
    confirm.mockResolvedValue(true)
    await stepUp.reauthenticate({ button: 'Turn off' })
    expect(fetch).toHaveBeenLastCalledWith('/sso/github/reauthenticate', expect.anything())
  })

  test('with only those, says who can help instead of sending them to a sign-in that fails', async () => {
    const { stepUp } = await land('/_cwa/account')
    fetch.mockResolvedValueOnce({ identities: [{ provider: 'google', name: 'Google', email: null, linkedAt: '2026-12-08T00:00:00+00:00', needsRelink: true }] })
    expect(await stepUp.reauthenticate({ button: 'Turn off' })).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'We couldn\'t confirm it\'s you.', description: 'Your Google account must be linked again before it can confirm it\'s you. Ask another administrator for help.' })
  })
})

describe('signing in again with an OpenID Connect provider (api-components-bundle#673)', () => {
  const ACME_LINKED = { provider: 'acme', name: 'Acme sign-in', email: null, linkedAt: '2026-12-01T00:00:00+00:00' }

  test('names it by the site\'s label', async () => {
    const { stepUp } = await land('/_cwa/account')
    fetch.mockResolvedValueOnce({ identities: [ACME_LINKED] })
    fetch.mockResolvedValueOnce({ authorizationUrl: 'https://idp.acme.test/authorize?x=1' })
    confirm.mockResolvedValue(true)
    await stepUp.reauthenticate({ button: 'Turn off' })
    expect(confirm.mock.calls[0]![0]).toMatchObject({ title: 'Confirm it\'s you with Acme sign-in', go: 'Continue with Acme sign-in' })
    expect(fetch).toHaveBeenLastCalledWith('/sso/acme/reauthenticate', expect.anything())
    expect(assign).toHaveBeenCalledExactlyOnceWith('https://idp.acme.test/authorize?x=1')
  })

  test('a start while it can\'t be reached says so in the words of the landing, and leaves for nowhere', async () => {
    const { stepUp } = await land('/_cwa/account')
    fetch.mockResolvedValueOnce({ identities: [ACME_LINKED] })
    fetch.mockRejectedValueOnce(Object.assign(new Error('502'), { statusCode: 502, data: { title: 'An error occurred', status: 502, detail: 'Acme sign-in is not available. Try again later.', reason: 'provider_error' } }))
    confirm.mockResolvedValue(true)
    expect(await stepUp.reauthenticate({ button: 'Turn off' })).toBe(false)
    expect(assign).not.toHaveBeenCalled()
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'We couldn\'t confirm it\'s you.', description: 'Acme sign-in couldn\'t sign you in just now. Try again.' })
    expect(sessionStorage.getItem('cwa_sso_reauthenticating')).toBeNull()
  })

  test('the landing for the same failure says the same', async () => {
    sessionStorage.setItem('cwa_sso_reauthenticating', JSON.stringify({ provider: 'Acme sign-in', button: 'Turn off' }))
    await land('/_cwa/account?sso_error=provider_error')
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'We couldn\'t confirm it\'s you.', description: 'Acme sign-in couldn\'t sign you in just now. Try again.' })
  })
})
