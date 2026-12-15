// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import { axe } from '../../../../../../../test/utils/axe'
import SessionLock from './SessionLock.vue'
import { forgetFailedSave, trackFailedSave } from '#cwa/admin/saving/field-states'
import { CwaServices } from '#cwa/cwa-services'

const { signingOut } = vi.hoisted(() => ({ signingOut: vi.fn(async () => {}) }))
vi.mock('#cwa/admin/account/sign-out', () => ({ useSignOut: () => signingOut }))
const fake = vi.hoisted(() => ({ $cwa: undefined as any, lock: undefined as any, login: undefined as any, route: { path: '/about', fullPath: '/about?tab=1' }, push: vi.fn() }))
vi.mock('#cwa/composables/public/cwa', () => ({ useCwa: () => fake.$cwa }))
vi.mock('#app/composables/router', () => ({ useRouter: () => ({ currentRoute: { value: fake.route }, push: fake.push }) }))
vi.mock('#build/cwa-login-path', () => ({ loginPath: '/login' }))
vi.mock('#cwa/templates/components/main/auth/_parts/TwoFactorSetupPage.vue', async () => {
  const { h } = await import('vue')
  return { __esModule: true, default: {
    props: { confirmPassword: Boolean, restartText: String, main: { type: Boolean, default: true } },
    emits: ['done', 'restart', 'skipped'],
    setup: (props: { confirmPassword: boolean, restartText: string, main: boolean }, { emit }: { emit: (event: 'done' | 'restart' | 'skipped') => void }) => () => h('div', { 'data-testid': 'setup-stub', 'data-confirm-password': String(props.confirmPassword), 'data-restart-text': props.restartText, 'data-main': String(props.main) }, [
      h('button', { 'data-testid': 'setup-stub-done', 'onClick': () => emit('done') }, 'Continue'),
      h('button', { 'data-testid': 'setup-stub-skip', 'onClick': () => emit('skipped') }, 'Skip for now'),
      h('button', { 'data-testid': 'setup-stub-restart', 'onClick': () => emit('restart') }, props.restartText),
    ]),
  } }
})
vi.mock('#cwa/admin/account/session-lock', async importOriginal => ({ ...await importOriginal<typeof import('#cwa/admin/account/session-lock')>(), sessionLock: () => fake.lock }))
vi.mock('#cwa/composables/public/cwa-login', () => ({ useCwaLogin: (ops: { onSignedIn: () => void }) => {
  fake.login.onSignedIn = ops.onSignedIn
  return fake.login
} }))
vi.mock('#cwa/templates/components/core/sso/SsoSignIn.vue', async () => {
  const { h } = await import('vue')
  return { __esModule: true, default: { props: { redirect: String, newTab: Boolean }, setup: (props: { redirect: string, newTab: boolean }) => () => h('div', { 'data-testid': 'sso-stub', 'data-redirect': props.redirect, 'data-new-tab': String(props.newTab) }) } }
})
const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }))
vi.mock('#cwa/composables/public/cwa-toast', () => ({ useCwaToast: () => toast }))

let wrapper: VueWrapper | undefined

function setup(phase = 'active', extra: Record<string, unknown> = {}, auth: Record<string, unknown> = {}) {
  fake.$cwa = { services: new CwaServices(), auth: reactive({ user: { '@id': '/users/admin', 'username': 'admin', 'effectiveIdleTimeoutMinutes': 30 }, signOut: vi.fn().mockResolvedValue(undefined), twoFactorEnrolmentRequired: false, ...auth }), resourcesManager: { requestCount: ref(0) } }
  fake.lock = {
    state: reactive({ phase, reason: 'idle', remaining: 42, user: { iri: '/users/admin', username: 'admin' }, signedInAs: undefined, retryable: 0, ...extra }),
    start: vi.fn(),
    stop: vi.fn(),
    stillHere: vi.fn(),
    renew: vi.fn(),
    cancelRenew: vi.fn(),
    signedIn: vi.fn(),
    enrol: vi.fn(),
    enrolled: vi.fn(),
    leaveToSignIn: vi.fn(),
    retryFailed: vi.fn(),
    reload: vi.fn(),
  }
  fake.login = {
    error: ref(),
    submitting: ref(false),
    signIn: vi.fn(),
    credentials: reactive({ username: '', password: 'typed' }),
    step: ref('credentials'),
    challenge: ref({ methods: ['totp'] }),
    code: ref(''),
    trustDevice: ref(false),
    twoFactorError: ref(),
    locked: ref(false),
    verify: vi.fn(),
    finishSignIn: vi.fn(),
    restart: vi.fn(),
  }
  wrapper = mount(SessionLock, { attachTo: document.body, global: { stubs: { CwaLogo: { template: '<svg />' }, NuxtLink: { template: '<a><slot /></a>' } } } })
  return { lock: fake.lock, login: fake.login, $cwa: fake.$cwa }
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)

beforeEach(() => {
  toast.show.mockClear()
  fake.push.mockClear()
  fake.route = { path: '/about', fullPath: '/about?tab=1' }
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('SessionLock (#614)', () => {
  test('starts the lock when the admin header mounts and stops it when it goes', () => {
    const { lock } = setup()
    expect(lock.start).toHaveBeenCalledOnce()
    wrapper!.unmount()
    wrapper = undefined
    expect(lock.stop).toHaveBeenCalledOnce()
    expect(lock.reload).not.toHaveBeenCalled()
  })

  test('shows nothing while the admin is active', async () => {
    setup()
    await flushPromises()
    expect(byTestId('session-still-there')).toBeNull()
    expect(byTestId('session-lock')).toBeNull()
  })

  test('"Still there?" counts down the time left and says it in words to a screen reader', async () => {
    setup('warning')
    await flushPromises()
    const dialog = byTestId('session-still-there')!
    expect(dialog.getAttribute('role')).toBe('alertdialog')
    expect(byTestId('session-countdown')!.textContent).toBe('0:42')
    expect(byTestId('session-countdown')!.getAttribute('aria-hidden')).toBe('true')
    expect(dialog.textContent).toContain('about two minutes')
    expect(dialog.textContent).toContain('If you\'re signed out, this page stays as it is, and changes not saved yet are saved once you sign in again.')
    expect(dialog.textContent).not.toContain('Nothing is saved')
    fake.lock.state.remaining = 7
    await flushPromises()
    expect(byTestId('session-countdown')!.textContent).toBe('0:07')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('with a short idle limit it tells a screen reader the time it really gave, not two minutes (#667)', async () => {
    setup('warning', {}, { user: { '@id': '/users/admin', 'username': 'admin', 'effectiveIdleTimeoutMinutes': 1 } })
    await flushPromises()
    const dialog = byTestId('session-still-there')!
    expect(dialog.textContent).toContain('about 30 seconds')
    expect(dialog.textContent).not.toContain('two minutes')
  })

  test('a session reaching its time limit says so, not that they were idle, and counts down the ten minutes it gives whatever the idle limit', async () => {
    const { lock } = setup('warning', { warningFor: 'expiry' }, { user: { '@id': '/users/admin', 'username': 'admin', 'effectiveIdleTimeoutMinutes': 1 } })
    await flushPromises()
    const dialog = byTestId('session-still-there')!
    expect(dialog.getAttribute('role')).toBe('alertdialog')
    expect(dialog.querySelector('h2')!.textContent!.trim()).toBe('Your session is ending')
    expect(dialog.textContent).toContain('Your session is reaching its time limit, so you\'ll be asked to sign in again in 0:42about 10 minutes.')
    expect(dialog.textContent).not.toContain('haven\'t done anything')
    expect(dialog.textContent).toContain('If you\'re signed out, this page stays as it is, and changes not saved yet are saved once you sign in again.')
    expect(byTestId('session-here')!.textContent!.trim()).toBe('Later')
    expect(byTestId('session-renew')!.textContent!.trim()).toBe('Sign in again now')
    byTestId('session-here')!.click()
    expect(lock.stillHere).toHaveBeenCalledOnce()
    expect(lock.renew).not.toHaveBeenCalled()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('"Sign in again now" opens the sign-in over the page, taking the focus there, and cancelling brings the focus back to the warning', async () => {
    const { lock, login } = setup('warning', { warningFor: 'expiry' })
    lock.renew.mockImplementation(() => {
      lock.state.phase = 'locked'
      lock.state.reason = 'renewing'
    })
    lock.cancelRenew.mockImplementation(() => {
      lock.state.phase = 'warning'
      lock.state.reason = undefined
    })
    await flushPromises()
    byTestId('session-renew')!.click()
    await flushPromises()
    expect(lock.renew).toHaveBeenCalledOnce()
    expect(byTestId('session-still-there')).toBeNull()
    const overlay = byTestId('session-lock')!
    expect(overlay.contains(document.activeElement)).toBe(true)
    expect(overlay.getAttribute('aria-labelledby') && document.getElementById(overlay.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('Start a new session')
    expect(overlay.getAttribute('aria-describedby') && document.getElementById(overlay.getAttribute('aria-describedby')!)!.textContent!.trim()).toBe('Sign in again to start a new session before this one reaches its time limit.')
    expect(byTestId('session-lock-why')!.querySelector('p')!.textContent!.trim()).toBe('Sign in again to start a new session before this one reaches its time limit.')
    expect(login.credentials).toEqual({ username: 'admin', password: '' })
    expect(byTestId('session-sign-out')).toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
    byTestId('session-renew-cancel')!.click()
    await flushPromises()
    expect(lock.cancelRenew).toHaveBeenCalledOnce()
    expect(byTestId('session-lock')).toBeNull()
    expect(byTestId('session-still-there')!.contains(document.activeElement)).toBe(true)
  })

  test('Escape closes the early sign-in back to the warning, but never the lock of a session that has ended', async () => {
    const { lock } = setup('locked', { reason: 'renewing' })
    await flushPromises()
    byTestId('session-lock')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(lock.cancelRenew).toHaveBeenCalledOnce()
    lock.state.reason = 'expired'
    await flushPromises()
    byTestId('session-lock')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(lock.cancelRenew).toHaveBeenCalledOnce()
    expect(byTestId('session-lock')).not.toBeNull()
    expect(byTestId('session-renew-cancel')).toBeNull()
    expect(byTestId('session-sign-out')).not.toBeNull()
  })

  test('an idle warning still asks "Still there?"', async () => {
    setup('warning', { warningFor: 'idle' })
    await flushPromises()
    expect(byTestId('session-still-there')!.querySelector('h2')!.textContent!.trim()).toBe('Still there?')
    expect(byTestId('session-here')!.textContent!.trim()).toBe('I\'m here')
    expect(byTestId('session-renew')).toBeNull()
  })

  test('"I\'m here", or Escape, tells the lock someone is there', async () => {
    const { lock } = setup('warning')
    await flushPromises()
    byTestId('session-here')!.click()
    expect(lock.stillHere).toHaveBeenCalledTimes(1)
    byTestId('session-still-there')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(lock.stillHere).toHaveBeenCalledTimes(2)
  })

  test('once locked, it covers the page with a sign-in for the same user, says why, and keeps the page', async () => {
    const { login } = setup()
    fake.lock.state.phase = 'locked'
    await flushPromises()
    const overlay = byTestId('session-lock')!
    expect(overlay.getAttribute('role')).toBe('dialog')
    expect(overlay.textContent).toContain('Sign in again to carry on')
    expect(byTestId('session-lock-why')!.querySelector('p')!.textContent!.trim()).toBe('Signed out after 30 minutes idle, to keep the site safe.')
    expect(byTestId('session-lock-why')!.textContent).toContain('This page stays as it is.')
    expect(login.restart).toHaveBeenCalledOnce()
    expect(login.credentials).toEqual({ username: 'admin', password: '' })
    expect(byTestId('sso-stub')!.getAttribute('data-redirect')).toBe('/about?tab=1')
    expect(byTestId('sso-stub')!.getAttribute('data-new-tab')).toBe('true')
    overlay.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(byTestId('session-lock')).not.toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test.each([
    ['ended', 'Your session has ended, so nothing can be saved until you sign in again.'],
    ['revoked', 'You were signed out.'],
  ])('a session the server %s says so rather than naming a time', async (reason, words) => {
    setup('locked', { reason })
    await flushPromises()
    expect(byTestId('session-lock-why')!.querySelector('p')!.textContent!.trim()).toBe(words)
  })

  test('says the session reached its time limit when it expired', async () => {
    setup('locked', { reason: 'expired' })
    await flushPromises()
    expect(byTestId('session-lock-why')!.querySelector('p')!.textContent!.trim()).toBe('Sessions end a set time after you sign in, so please sign in again.')
  })

  test('signing in there hands over to the lock without leaving the page', async () => {
    const { login, lock } = setup('locked')
    await flushPromises()
    byTestId('session-lock')!.querySelector('form')!.dispatchEvent(new Event('submit'))
    expect(login.signIn).toHaveBeenCalledOnce()
    login.onSignedIn()
    expect(lock.signedIn).toHaveBeenCalledOnce()
  })

  test('a password that needs a code moves to the two-factor step inside the overlay', async () => {
    const { login } = setup('locked')
    login.step.value = 'code'
    await vi.dynamicImportSettled()
    await flushPromises()
    expect(byTestId('session-lock')!.textContent).toMatch(/code/i)
    expect(byTestId('session-lock')!.querySelector('input[autocomplete="one-time-code"]')).not.toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('"Sign out instead" signs out and reloads, dropping what was not saved', async () => {
    const { lock } = setup('locked')
    await flushPromises()
    byTestId('session-sign-out')!.click()
    await flushPromises()
    expect(signingOut).toHaveBeenCalledOnce()
    expect(lock.reload).toHaveBeenCalledOnce()
  })

  test('signed in as someone else, it says the first user\'s changes are discarded and only offers a reload', async () => {
    const { lock } = setup('switched', { signedInAs: 'other' })
    await flushPromises()
    const overlay = byTestId('session-lock')!
    expect(overlay.textContent).toContain('Signed in as other')
    expect(overlay.textContent).toContain('The changes admin hadn\'t saved yet are discarded')
    overlay.querySelector('form')!.dispatchEvent(new Event('submit'))
    expect(lock.reload).toHaveBeenCalledOnce()
    expect(await axe(document.body)).toHaveNoViolations()
    wrapper!.unmount()
    wrapper = undefined
    expect(lock.reload).toHaveBeenCalledTimes(2)
  })

  test('back from the lock with saves the ended session refused, a toast offers to retry them', async () => {
    const { lock } = setup('locked')
    await flushPromises()
    fake.lock.state.retryable = 2
    fake.lock.state.phase = 'active'
    await flushPromises()
    expect(toast.show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'cwa-session-retry', title: '2 changes weren\'t saved while you were signed out' }))
    toast.show.mock.calls[0][0].actions[0].onClick()
    expect(lock.retryFailed).toHaveBeenCalledOnce()
  })

  test('back from the lock with nothing refused raises no toast', async () => {
    setup('locked')
    await flushPromises()
    fake.lock.state.phase = 'active'
    await flushPromises()
    expect(toast.show).not.toHaveBeenCalled()
  })
})

describe('a session that must set up two-factor sign-in (#657)', () => {
  test('a request refused for it before this loaded covers the page at once', () => {
    const { lock } = setup('active', {}, { twoFactorEnrolmentRequired: true })
    expect(lock.enrol).toHaveBeenCalledOnce()
  })

  test('one refused while it is open covers the page then, and nothing else does', async () => {
    const { lock, $cwa } = setup()
    await flushPromises()
    expect(lock.enrol).not.toHaveBeenCalled()
    $cwa.auth.twoFactorEnrolmentRequired = true
    await flushPromises()
    expect(lock.enrol).toHaveBeenCalledOnce()
  })

  test('the setup asks for the password over the page, named for a screen reader, with the way out losing what was not saved', async () => {
    setup('enrol')
    await vi.dynamicImportSettled()
    await flushPromises()
    const overlay = byTestId('session-lock')!
    expect(overlay.getAttribute('role')).toBe('dialog')
    expect(overlay.getAttribute('aria-labelledby') && document.getElementById(overlay.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('Set up two-factor sign-in')
    expect(overlay.getAttribute('aria-describedby') && document.getElementById(overlay.getAttribute('aria-describedby')!)!.textContent!.trim()).toBe('Your account now needs a second step when you sign in. Changes not saved yet are kept and saved once you\'re signed in again.')
    const stub = byTestId('setup-stub')!
    expect(stub.dataset).toMatchObject({ confirmPassword: 'true', restartText: 'Sign out instead, losing changes not saved yet', main: 'false' })
    expect(byTestId('session-lock-why')).toBeNull()
  })

  test('once it is on, the user it knows signs in again in place, told why, with their name filled in', async () => {
    const { lock, login } = setup('enrol')
    lock.enrolled.mockImplementation(() => {
      lock.state.phase = 'locked'
      lock.state.reason = 'enrolled'
      return true
    })
    await vi.dynamicImportSettled()
    await flushPromises()
    byTestId('setup-stub-done')!.click()
    await flushPromises()
    expect(lock.enrolled).toHaveBeenCalledOnce()
    expect(fake.push).not.toHaveBeenCalled()
    expect(byTestId('setup-stub')).toBeNull()
    expect(byTestId('session-lock-why')!.querySelector('p')!.textContent!.trim()).toBe('Two-factor sign-in is on, so sign in again with your password, then confirm it\'s you.')
    expect(login.credentials).toEqual({ username: 'admin', password: '' })
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a setup skipped for now signs in again in place, saying it was skipped', async () => {
    const { lock } = setup('enrol')
    lock.enrolled.mockImplementation(() => {
      lock.state.phase = 'locked'
      lock.state.reason = 'skipped'
      return true
    })
    await vi.dynamicImportSettled()
    await flushPromises()
    byTestId('setup-stub-skip')!.click()
    await flushPromises()
    expect(lock.enrolled).toHaveBeenCalledExactlyOnceWith('skipped')
    expect(byTestId('session-lock-why')!.querySelector('p')!.textContent!.trim()).toBe('You skipped setting up two-factor sign-in for now, so sign in again with your password.')
  })

  test('with nobody to keep it goes to the sign-in page, which brings them back to this page', async () => {
    const { lock } = setup('enrol')
    lock.enrolled.mockImplementation(() => {
      lock.state.phase = 'active'
      return false
    })
    await vi.dynamicImportSettled()
    await flushPromises()
    byTestId('setup-stub-done')!.click()
    expect(fake.push).toHaveBeenCalledExactlyOnceWith({ path: '/login', query: { redirect: '/about?tab=1' } })
  })

  test('already on the sign-in page it stays there, keeping where that page sends them', async () => {
    fake.route = { path: '/login/', fullPath: '/login/?redirect=/_cwa' }
    const { lock } = setup('enrol')
    lock.enrolled.mockReturnValue(false)
    await vi.dynamicImportSettled()
    await flushPromises()
    byTestId('setup-stub-done')!.click()
    expect(lock.enrolled).toHaveBeenCalledOnce()
    expect(fake.push).not.toHaveBeenCalled()
  })

  describe('someone who signs in only with a linked account', () => {
    const ssoOnly = { user: { '@id': '/users/admin', 'username': 'admin', 'ssoOnly': true } }

    test('has no password to give, so is offered to sign out and sign in again instead of the setup', async () => {
      setup('enrol', {}, ssoOnly)
      await vi.dynamicImportSettled()
      await flushPromises()
      const overlay = byTestId('session-lock')!
      expect(byTestId('setup-stub')).toBeNull()
      expect(document.getElementById(overlay.getAttribute('aria-describedby')!)!.textContent!.trim()).toBe('Your account now needs a second step when you sign in. Sign out, then sign in again with your linked account to set it up.')
      const panel = byTestId('session-enrol-sso')!
      expect(panel.textContent).toContain('Set up two-factor sign-in')
      expect(panel.textContent).toContain('Sign out, then sign in again with your linked account to set it up.')
      expect(panel.textContent).toContain('Sign out and sign in again')
      expect(byTestId('session-enrol-unsaved')).toBeNull()
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test.each([
      ['a save waiting to be sent', (t: ReturnType<typeof setup>) => {
        t.$cwa.resourcesManager.requestCount.value = 1
      }],
      ['a save the session refused', (t: ReturnType<typeof setup>) => {
        trackFailedSave(t.$cwa, { iri: '/component/1', field: 'title', label: () => 'Title', retry: vi.fn(), reset: vi.fn() })
      }],
    ])('is warned first that changes not saved yet are lost, with %s', async (_, unsaved) => {
      const t = setup('active', {}, ssoOnly)
      unsaved(t)
      t.lock.state.phase = 'enrol'
      await flushPromises()
      expect(byTestId('session-enrol-unsaved')!.textContent!.trim()).toBe('Changes not saved yet are lost.')
      forgetFailedSave(t.$cwa, { iri: '/component/1', field: 'title', label: () => 'Title', retry: vi.fn(), reset: vi.fn() })
    })

    test('signing out goes to the sign-in page, past edit mode, which brings them back to this page', async () => {
      const { lock } = setup('enrol', {}, ssoOnly)
      await flushPromises()
      byTestId('session-enrol-sso')!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
      await flushPromises()
      expect(lock.leaveToSignIn).toHaveBeenCalledOnce()
      expect(fake.push).not.toHaveBeenCalled()
      await lock.leaveToSignIn.mock.calls[0][0]()
      expect(fake.push).toHaveBeenCalledExactlyOnceWith({ path: '/login', query: { redirect: '/about?tab=1', cwa_force: 'true' } })
    })
  })

  test('signing out instead signs out and reloads', async () => {
    const { lock } = setup('enrol')
    await vi.dynamicImportSettled()
    await flushPromises()
    byTestId('setup-stub-restart')!.click()
    await flushPromises()
    expect(signingOut).toHaveBeenCalledOnce()
    expect(lock.reload).toHaveBeenCalledOnce()
  })
})
