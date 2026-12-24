// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { reactive } from 'vue'
import { forgetFailedSave, trackFailedSave } from '#cwa/admin/saving/field-states'
import type { FailedSave } from '#cwa/admin/saving/field-states'
import { ACTIVITY_KEY, EXPIRY_WARNING_LEAD_MS, expiryLeadLabel, sessionEndReason, SessionLock, sessionLock, SIGNED_IN_KEY, warningLeadLabel, warningLeadMs } from './session-lock'
import { CwaServices } from '#cwa/cwa-services'

const MINUTE = 60000
const ADMIN = { '@id': '/users/admin', 'username': 'admin', 'effectiveIdleTimeoutMinutes': 30 }

function unauthorised() {
  return Object.assign(new Error('401'), { statusCode: 401 })
}

function setup(user: Record<string, unknown> | undefined = { ...ADMIN }) {
  let now = 1_000_000
  const store = new Map<string, string>()
  const handlers = new Set<() => void>()
  const fieldStates: Record<string, Record<string, unknown>> = {}
  const fetch = Object.assign(vi.fn().mockResolvedValue({ ...ADMIN }), { raw: vi.fn() })
  const cwaFetch = {
    fetch,
    lastUserRequestAt: now,
    holdWrites: vi.fn(),
  }
  const events = {
    on: vi.fn((name: string, handler: () => void) => {
      if (name !== 'cwa:auth:session:unauthorized') {
        throw new Error(`unexpected ${name}`)
      }
      handlers.add(handler)
      return () => handlers.delete(handler)
    }),
  }
  const releaseHold = vi.fn()
  const auth = reactive({ user, holdSession: vi.fn((_hold: () => boolean) => releaseHold), releaseHold, twoFactorEnrolmentRequired: false })
  const $cwa = {
    services: new CwaServices(),
    auth,
    cwaFetch,
    events,
    resources: { getResource: (iri: string) => ({ value: { fieldStates: fieldStates[iri] } }) },
  }
  const reload = vi.fn()
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
  } as unknown as Storage
  const lock = new SessionLock($cwa as never, { now: () => now, storage: () => storage, reload, target: () => window })
  return {
    lock,
    $cwa,
    cwaFetch,
    fetch,
    store,
    reload,
    fieldStates,
    respond401: () => handlers.forEach(handler => handler()),
    handlers,
    at: (ms: number) => {
      now = 1_000_000 + ms
      lock.tick()
    },
    advance: (ms: number) => {
      now += ms
    },
    get now() {
      return now
    },
  }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => {
  vi.useRealTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the idle lock (#614)', () => {
  test('warns two minutes before the limit, never sooner for a short one than half of it', () => {
    expect(warningLeadMs(30 * MINUTE)).toBe(2 * MINUTE)
    expect(warningLeadMs(5 * MINUTE)).toBe(2 * MINUTE)
    expect(warningLeadMs(2 * MINUTE)).toBe(MINUTE)
  })

  test.each([
    [30, 'about two minutes'],
    [3, 'about two minutes'],
    [2, 'about one minute'],
    [1, 'about 30 seconds'],
  ])('with a %s minute limit it says the warning comes %s before it (#667)', (minutes, said) => {
    expect(warningLeadLabel(minutes * MINUTE)).toBe(said)
  })

  test('asks "Still there?" two minutes before the limit with the seconds left, and stays quiet before that', () => {
    const t = setup()
    t.lock.start()
    t.at(28 * MINUTE - 1)
    expect(t.lock.state.phase).toBe('active')
    t.at(28 * MINUTE)
    expect(t.lock.state.phase).toBe('warning')
    expect(t.lock.state.remaining).toBe(120)
    t.at(28 * MINUTE + 41500)
    expect(t.lock.state.remaining).toBe(79)
    t.lock.stop()
  })

  test('someone with no idle limit is never warned or locked by the clock', () => {
    const t = setup({ ...ADMIN, effectiveIdleTimeoutMinutes: null })
    t.lock.start()
    t.at(24 * 60 * MINUTE)
    expect(t.lock.state.phase).toBe('active')
    t.lock.stop()
  })

  test.each(['pointerdown', 'keydown', 'wheel', 'touchstart'])('a %s before the warning counts as activity, so the limit starts again', (name) => {
    const t = setup()
    t.lock.start()
    t.at(20 * MINUTE)
    window.dispatchEvent(new Event(name))
    t.at(48 * MINUTE - 1)
    expect(t.lock.state.phase).toBe('active')
    t.at(48 * MINUTE)
    expect(t.lock.state.phase).toBe('warning')
    t.lock.stop()
  })

  test('once it asks, only "I\'m here" answers: moving on the page does not dismiss it', () => {
    const t = setup()
    t.lock.start()
    t.at(28 * MINUTE)
    window.dispatchEvent(new Event('pointerdown'))
    t.at(28 * MINUTE + 1000)
    expect(t.lock.state.phase).toBe('warning')
    t.lock.stop()
  })

  test('"I\'m here" reads /me as a user request, so the server counts it as activity too', async () => {
    const t = setup()
    t.lock.start()
    t.at(28 * MINUTE)
    await t.lock.stillHere()
    expect(t.fetch).toHaveBeenCalledExactlyOnceWith('/me', { retry: 0 })
    expect(t.lock.state.phase).toBe('active')
    expect(t.store.get(ACTIVITY_KEY)).toBe(String(t.now))
    t.at(28 * MINUTE + 1000)
    expect(t.lock.state.phase).toBe('active')
    t.lock.stop()
  })

  test('"I\'m here" after the server has already ended the session asks for a sign-in', async () => {
    const t = setup()
    t.lock.start()
    t.at(28 * MINUTE)
    t.fetch.mockRejectedValueOnce(unauthorised())
    await t.lock.stillHere()
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'ended' })
    t.lock.stop()
  })

  test('activity in another tab of this browser ends the warning here', () => {
    const t = setup()
    t.lock.start()
    t.at(28 * MINUTE)
    t.store.set(ACTIVITY_KEY, String(t.now))
    window.dispatchEvent(new StorageEvent('storage', { key: ACTIVITY_KEY }))
    expect(t.lock.state.phase).toBe('active')
    t.lock.stop()
  })

  test('at the limit it locks: writes are held, the session is signed out on the server, and the user is remembered', () => {
    const t = setup()
    t.lock.start()
    t.at(30 * MINUTE)
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'idle', user: { iri: '/users/admin', username: 'admin' } })
    expect(t.cwaFetch.holdWrites).toHaveBeenCalledExactlyOnceWith(expect.any(Promise))
    expect(t.fetch).toHaveBeenCalledExactlyOnceWith('/logout', { method: 'POST', retry: 0 })
    t.at(31 * MINUTE)
    expect(t.cwaFetch.holdWrites).toHaveBeenCalledTimes(1)
    t.lock.stop()
  })

  test('the clock ticks every second on its own once started, and stops when stopped', () => {
    vi.useFakeTimers()
    const t = setup()
    t.lock.start()
    t.advance(30 * MINUTE)
    vi.advanceTimersByTime(1000)
    expect(t.lock.state.phase).toBe('locked')
    t.lock.stop()
    const other = setup()
    other.lock.start()
    other.lock.stop()
    other.advance(30 * MINUTE)
    vi.advanceTimersByTime(5000)
    expect(other.lock.state.phase).toBe('active')
  })

  test('activity with no user request for half the limit reads /me as the user, so the server does not end a session someone is using', async () => {
    const t = setup()
    t.lock.start()
    t.advance(14 * MINUTE)
    window.dispatchEvent(new Event('keydown'))
    expect(t.fetch).not.toHaveBeenCalled()
    t.advance(MINUTE)
    window.dispatchEvent(new Event('keydown'))
    window.dispatchEvent(new Event('keydown'))
    expect(t.fetch).toHaveBeenCalledExactlyOnceWith('/me', { retry: 0 })
    t.lock.stop()
  })
})

describe('a session that ended while the page was open (#614)', () => {
  test.each([
    ['idle_timeout', 'idle'],
    ['session_revoked', 'revoked'],
    ['session_expired', 'expired'],
    [undefined, 'ended'],
  ])('a 401 whose reason is %s is told apart as %s', (reason, expected) => {
    expect(sessionEndReason(Object.assign(unauthorised(), { data: reason ? { reason } : {} }))).toBe(expected)
  })

  test('a session the server ended for idleness is locked as idle, without signing out again', async () => {
    const t = setup()
    t.lock.start()
    t.fetch.mockRejectedValueOnce(Object.assign(unauthorised(), { data: { reason: 'idle_timeout' } }))
    t.respond401()
    await settle()
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'idle' })
    expect(t.fetch.mock.calls.some(([path]) => path === '/logout')).toBe(false)
    t.lock.stop()
  })

  test('a 401 is checked with a background /me, and only a 401 there asks for a sign-in', async () => {
    const t = setup()
    t.lock.start()
    t.fetch.mockResolvedValueOnce({ ...ADMIN })
    t.respond401()
    await settle()
    expect(t.fetch).toHaveBeenCalledExactlyOnceWith('/me', { retry: 0, background: true })
    expect(t.lock.state.phase).toBe('active')
    t.advance(10000)
    t.fetch.mockRejectedValueOnce(unauthorised())
    t.respond401()
    t.respond401()
    await settle()
    expect(t.fetch).toHaveBeenCalledTimes(2)
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'ended' })
    expect(t.fetch.mock.calls.some(([path]) => path === '/logout')).toBe(false)
    t.respond401()
    await settle()
    expect(t.fetch).toHaveBeenCalledTimes(2)
    t.lock.stop()
  })

  test('a check that answers once the lock has stopped, as when the login page finds the session gone and the admin bar goes, locks nothing, so the next sign-in is not covered', async () => {
    const t = setup()
    t.lock.start()
    let answer!: (error: unknown) => void
    t.fetch.mockReturnValueOnce(new Promise((_, reject) => {
      answer = reject
    }))
    t.respond401()
    t.lock.stop()
    answer(unauthorised())
    await settle()
    expect(t.lock.state.phase).toBe('active')
    expect(t.cwaFetch.holdWrites).not.toHaveBeenCalled()
  })

  test('401s in a row check at most once every ten seconds, so a failing request can never start a loop', async () => {
    const t = setup()
    t.lock.start()
    t.respond401()
    await settle()
    t.advance(9999)
    t.respond401()
    await settle()
    expect(t.fetch).toHaveBeenCalledTimes(1)
    t.lock.stop()
  })

  test('the lock keeps the session in Auth while it runs, and listens to 401s only while it runs', () => {
    const t = setup()
    t.lock.start()
    const hold = t.$cwa.auth.holdSession.mock.calls[0][0]
    expect(hold()).toBe(true)
    t.lock.stop()
    expect(hold()).toBe(false)
    expect(t.$cwa.auth.holdSession).toHaveBeenCalledOnce()
    expect(t.$cwa.auth.releaseHold).toHaveBeenCalledOnce()
    expect(t.handlers.size).toBe(0)
  })
})

describe('a session that reaches its maximum length', () => {
  const ENDS_AT = '2026-12-14T12:00:00Z'
  const SENT = 'Mon, 14 Dec 2026 11:30:00 GMT'

  function ending(sessionEndsAt: string | null | undefined, idleMinutes: number | null = null) {
    return { ...ADMIN, effectiveIdleTimeoutMinutes: idleMinutes, ...(sessionEndsAt !== undefined ? { sessionEndsAt } : {}) }
  }

  function me(date: string | undefined, sessionEndsAt = ENDS_AT) {
    return { headers: new Headers(date ? { Date: date } : {}), _data: ending(sessionEndsAt) }
  }

  async function started(sent = SENT, user = ending(ENDS_AT)) {
    const t = setup(user)
    t.fetch.raw.mockResolvedValue(me(sent))
    t.lock.start()
    t.at(0)
    await settle()
    return t
  }

  test('warns ten minutes before sessionEndsAt, measured from the response\'s own Date header and never the browser clock', async () => {
    const t = await started()
    expect(t.fetch.raw).toHaveBeenCalledExactlyOnceWith('/me', { retry: 0, background: true })
    t.at(20 * MINUTE - 1)
    expect(t.lock.state.phase).toBe('active')
    t.at(20 * MINUTE)
    expect(t.lock.state).toMatchObject({ phase: 'warning', warningFor: 'expiry', remaining: 600 })
    t.at(30 * MINUTE)
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'expired' })
    expect(t.fetch.mock.calls.some(([path]) => path === '/logout')).toBe(false)
    expect(t.fetch.raw).toHaveBeenCalledOnce()
    t.lock.stop()
  })

  test('says the lead in words from the same ten minutes', () => {
    expect(EXPIRY_WARNING_LEAD_MS).toBe(10 * MINUTE)
    expect(expiryLeadLabel()).toBe('about 10 minutes')
  })

  test('Later puts the warning away until the session ends, as being there cannot make it longer', async () => {
    const t = await started()
    t.at(25 * MINUTE)
    await t.lock.stillHere()
    expect(t.lock.state.phase).toBe('active')
    expect(t.fetch).not.toHaveBeenCalled()
    t.at(30 * MINUTE - 1)
    expect(t.lock.state.phase).toBe('active')
    t.at(30 * MINUTE)
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'expired' })
    t.lock.stop()
  })

  test('signing in again measures the new sessionEndsAt, so the old one never warns or locks again', async () => {
    const t = await started()
    t.at(30 * MINUTE)
    expect(t.lock.state.phase).toBe('locked')
    t.$cwa.auth.user = ending('2026-12-21T12:01:00Z')
    t.fetch.raw.mockResolvedValue(me('Mon, 14 Dec 2026 12:01:00 GMT', '2026-12-21T12:01:00Z'))
    t.lock.signedIn()
    t.at(30 * MINUTE + 1000)
    expect(t.lock.state.phase).toBe('active')
    await settle()
    expect(t.fetch.raw).toHaveBeenCalledTimes(2)
    t.at(30 * MINUTE + 1000 + 7 * 24 * 60 * MINUTE - 10 * MINUTE - 1)
    expect(t.lock.state.phase).toBe('active')
    t.at(30 * MINUTE + 1000 + 7 * 24 * 60 * MINUTE - 10 * MINUTE)
    expect(t.lock.state).toMatchObject({ phase: 'warning', warningFor: 'expiry' })
    t.lock.stop()
  })

  test('signing in again in another tab measures again, even before this tab\'s user holds the new sessionEndsAt', async () => {
    const t = await started()
    t.at(30 * MINUTE)
    expect(t.lock.state.phase).toBe('locked')
    t.fetch.raw.mockResolvedValue(me('Mon, 14 Dec 2026 12:01:00 GMT', '2026-12-21T12:01:00Z'))
    t.lock.signedIn(ending('2026-12-21T12:01:00Z'))
    t.at(30 * MINUTE + 1000)
    expect(t.lock.state.phase).toBe('active')
    await settle()
    expect(t.fetch.raw).toHaveBeenCalledTimes(2)
    t.at(31 * MINUTE)
    expect(t.lock.state.phase).toBe('active')
    t.lock.stop()
  })

  test.each([undefined, null])('with sessionEndsAt %s nothing is read and nothing warns', async (sessionEndsAt) => {
    const t = setup(ending(sessionEndsAt))
    t.lock.start()
    t.at(0)
    await settle()
    t.at(30 * 24 * 60 * MINUTE)
    expect(t.lock.state.phase).toBe('active')
    expect(t.fetch.raw).not.toHaveBeenCalled()
    t.lock.stop()
  })

  test('a response with no Date header cannot be measured, so it never warns rather than trust the browser clock', async () => {
    const t = setup(ending(ENDS_AT))
    t.fetch.raw.mockResolvedValue(me(undefined))
    t.lock.start()
    t.at(0)
    await settle()
    t.at(30 * 24 * 60 * MINUTE)
    expect(t.lock.state.phase).toBe('active')
    expect(t.fetch.raw).toHaveBeenCalledOnce()
    t.lock.stop()
  })

  test('a read that fails is tried again at most every ten seconds', async () => {
    const t = setup(ending(ENDS_AT))
    t.fetch.raw.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(me(SENT))
    t.lock.start()
    t.at(0)
    await settle()
    t.at(9999)
    await settle()
    expect(t.fetch.raw).toHaveBeenCalledOnce()
    t.at(10000)
    await settle()
    expect(t.fetch.raw).toHaveBeenCalledTimes(2)
    t.at(10000 + 20 * MINUTE)
    expect(t.lock.state).toMatchObject({ phase: 'warning', warningFor: 'expiry' })
    t.lock.stop()
  })

  test.each([
    [20, 10 * MINUTE, 20 * MINUTE, 'expiry'],
    [60, 28 * MINUTE, 30 * MINUTE, 'idle'],
  ])('with an idle limit of 30 minutes and the session ending in %s minutes, it warns at %sms for whichever comes first, each with its own lead', async (endsInMinutes, warnAt, lockAt, warningFor) => {
    const t = await started(new Date(Date.parse(ENDS_AT) - endsInMinutes * MINUTE).toUTCString(), ending(ENDS_AT, 30))
    t.at(warnAt - 1)
    expect(t.lock.state.phase).toBe('active')
    t.at(warnAt)
    expect(t.lock.state).toMatchObject({ phase: 'warning', warningFor })
    t.at(lockAt)
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: warningFor === 'expiry' ? 'expired' : 'idle' })
    t.lock.stop()
  })

  test('signing in again after it expired offers the saves the ended session refused', () => {
    const t = setup()
    t.lock.start()
    const save = { iri: '/component/1', field: 'title', label: () => 'title', retry: vi.fn(), reset: vi.fn() }
    t.fieldStates['/component/1'] = { title: { status: 'error', error: { kind: 'server', status: 401, message: '' } } }
    trackFailedSave(t.$cwa, save)
    t.lock.lock('expired')
    t.lock.signedIn()
    expect(t.lock.state).toMatchObject({ phase: 'active', retryable: 1 })
    forgetFailedSave(t.$cwa, save)
    t.lock.stop()
  })
})

describe('signing in again before the session ends', () => {
  const ENDS_AT = '2026-12-14T12:00:00Z'
  const NEXT_ENDS_AT = '2026-12-21T11:55:00Z'

  async function warned() {
    const t = setup({ ...ADMIN, effectiveIdleTimeoutMinutes: null, sessionEndsAt: ENDS_AT })
    t.fetch.raw.mockResolvedValue({ headers: new Headers({ Date: 'Mon, 14 Dec 2026 11:30:00 GMT' }), _data: { ...ADMIN, sessionEndsAt: ENDS_AT } })
    t.lock.start()
    t.at(0)
    await settle()
    t.at(25 * MINUTE)
    expect(t.lock.state).toMatchObject({ phase: 'warning', warningFor: 'expiry' })
    return t
  }

  test('covers the page with the sign-in while the session is still valid, holding writes and never signing out first', async () => {
    const t = await warned()
    t.lock.renew()
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'renewing', user: { iri: '/users/admin', username: 'admin' } })
    expect(t.cwaFetch.holdWrites).toHaveBeenCalledOnce()
    expect(t.fetch).not.toHaveBeenCalled()
    t.lock.stop()
  })

  test('is only offered from the warning before the session ends', async () => {
    const t = setup()
    t.lock.start()
    t.lock.renew()
    expect(t.lock.state.phase).toBe('active')
    t.at(28 * MINUTE)
    t.lock.renew()
    expect(t.lock.state).toMatchObject({ phase: 'warning', warningFor: 'idle' })
    expect(t.cwaFetch.holdWrites).not.toHaveBeenCalled()
    t.lock.stop()
  })

  test('cancelling goes back to the warning with its countdown, and sends the writes it held', async () => {
    const t = await warned()
    t.lock.renew()
    const held = t.cwaFetch.holdWrites.mock.calls[0][0] as Promise<void>
    let sent = false
    void held.then(() => {
      sent = true
    })
    t.at(26 * MINUTE)
    t.lock.cancelRenew()
    await settle()
    expect(sent).toBe(true)
    expect(t.cwaFetch.holdWrites).toHaveBeenLastCalledWith(undefined)
    expect(t.lock.state).toMatchObject({ phase: 'warning', warningFor: 'expiry', remaining: 240 })
    t.lock.stop()
  })

  test('signing in starts a new session: the new sessionEndsAt is measured and the warning goes', async () => {
    const t = await warned()
    t.lock.renew()
    t.$cwa.auth.user = { ...ADMIN, effectiveIdleTimeoutMinutes: null, sessionEndsAt: NEXT_ENDS_AT } as never
    t.fetch.raw.mockResolvedValue({ headers: new Headers({ Date: 'Mon, 14 Dec 2026 11:55:00 GMT' }), _data: { ...ADMIN, sessionEndsAt: NEXT_ENDS_AT } })
    t.lock.signedIn()
    expect(t.lock.state.phase).toBe('active')
    t.at(25 * MINUTE + 1000)
    await settle()
    t.at(31 * MINUTE)
    expect(t.lock.state.phase).toBe('active')
    expect(t.fetch.raw).toHaveBeenCalledTimes(2)
    t.lock.stop()
  })

  test('if the session ends while signing in, it becomes the expired lock, and cancelling no longer goes back', async () => {
    const t = await warned()
    t.lock.renew()
    t.at(30 * MINUTE)
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'expired' })
    t.lock.cancelRenew()
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'expired' })
    expect(t.cwaFetch.holdWrites).toHaveBeenCalledOnce()
    t.lock.stop()
  })

  test('the focus coming back finds the same session still valid and leaves the sign-in open, but takes a new one from another tab', async () => {
    const t = await warned()
    t.lock.renew()
    t.fetch.mockResolvedValueOnce({ ...ADMIN, sessionEndsAt: ENDS_AT })
    window.dispatchEvent(new Event('focus'))
    await settle()
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'renewing' })
    t.fetch.mockResolvedValueOnce({ ...ADMIN, sessionEndsAt: NEXT_ENDS_AT })
    window.dispatchEvent(new Event('focus'))
    await settle()
    expect(t.lock.state.phase).toBe('active')
    t.lock.stop()
  })
})

describe('signing in again (#614)', () => {
  function failedSave(iri: string, field: string): FailedSave & { retry: ReturnType<typeof vi.fn> } {
    return { iri, field, label: () => field, retry: vi.fn(), reset: vi.fn() }
  }

  test('as the same user sends the held writes, and offers to retry only the saves the ended session refused', async () => {
    const t = setup()
    t.lock.start()
    const refused = failedSave('/component/1', 'title')
    const broken = failedSave('/component/2', 'title')
    t.fieldStates['/component/1'] = { title: { status: 'error', error: { kind: 'server', status: 401, message: '' } } }
    t.fieldStates['/component/2'] = { title: { status: 'error', error: { kind: 'server', status: 500, message: '' } } }
    trackFailedSave(t.$cwa, refused)
    trackFailedSave(t.$cwa, broken)
    t.at(30 * MINUTE)
    const held = t.cwaFetch.holdWrites.mock.calls[0][0] as Promise<void>
    let sent = false
    void held.then(() => {
      sent = true
    })
    t.lock.signedIn()
    await settle()
    expect(sent).toBe(true)
    expect(t.cwaFetch.holdWrites).toHaveBeenLastCalledWith(undefined)
    expect(t.lock.state).toMatchObject({ phase: 'active', retryable: 1 })
    expect(t.store.get(SIGNED_IN_KEY)).toMatch(/^\/users\/admin \d+$/)
    t.lock.retryFailed()
    expect(refused.retry).toHaveBeenCalledOnce()
    expect(broken.retry).not.toHaveBeenCalled()
    expect(t.lock.state.retryable).toBe(0)
    forgetFailedSave(t.$cwa, refused)
    forgetFailedSave(t.$cwa, broken)
    t.at(31 * MINUTE)
    expect(t.lock.state.phase).toBe('active')
    t.lock.stop()
  })

  test('a refused save with nothing to retry it (an outside saver\'s without a retry) is not offered', async () => {
    const t = setup()
    t.lock.start()
    const { retry: _retry, ...noRetry } = failedSave('/component/1', 'html')
    t.fieldStates['/component/1'] = { html: { status: 'error', error: { kind: 'server', status: 401, message: '' } } }
    trackFailedSave(t.$cwa, noRetry)
    t.at(30 * MINUTE)
    t.lock.signedIn()
    await settle()

    expect(t.lock.state).toMatchObject({ phase: 'active', retryable: 0 })
    forgetFailedSave(t.$cwa, noRetry)
    t.lock.stop()
  })

  test('as someone else sends nothing the first user left, and asks to reload', async () => {
    const t = setup()
    t.lock.start()
    t.at(30 * MINUTE)
    const held = t.cwaFetch.holdWrites.mock.calls[0][0] as Promise<void>
    let sent = false
    void held.then(() => {
      sent = true
    })
    t.lock.signedIn({ '@id': '/users/other', 'username': 'other' } as never)
    await settle()
    expect(sent).toBe(false)
    expect(t.cwaFetch.holdWrites).toHaveBeenCalledTimes(1)
    expect(t.lock.state).toMatchObject({ phase: 'switched', signedInAs: 'other' })
    t.lock.reload()
    expect(t.reload).toHaveBeenCalledOnce()
    t.lock.stop()
  })

  test('in another tab is noticed when this one gets the focus back, with a background /me', async () => {
    const t = setup()
    t.lock.start()
    t.at(30 * MINUTE)
    t.fetch.mockClear()
    t.fetch.mockRejectedValueOnce(unauthorised())
    window.dispatchEvent(new Event('focus'))
    await settle()
    expect(t.lock.state.phase).toBe('locked')
    t.fetch.mockResolvedValueOnce({ ...ADMIN })
    window.dispatchEvent(new Event('focus'))
    await settle()
    expect(t.fetch.mock.calls).toEqual([['/me', { retry: 0, background: true }], ['/me', { retry: 0, background: true }]])
    expect(t.lock.state.phase).toBe('active')
    t.lock.stop()
  })

  test('in another tab is noticed at once through the browser\'s storage', async () => {
    const t = setup()
    t.lock.start()
    t.at(30 * MINUTE)
    t.fetch.mockResolvedValueOnce({ ...ADMIN })
    window.dispatchEvent(new StorageEvent('storage', { key: SIGNED_IN_KEY }))
    await settle()
    expect(t.lock.state.phase).toBe('active')
    t.lock.stop()
  })

  test('in another tab as someone else is the same as signing in as them here', async () => {
    const t = setup()
    t.lock.start()
    t.at(30 * MINUTE)
    t.fetch.mockResolvedValueOnce({ '@id': '/users/other', 'username': 'other' })
    window.dispatchEvent(new Event('focus'))
    await settle()
    expect(t.lock.state.phase).toBe('switched')
    t.lock.stop()
  })

  test('focus while nothing is locked reads nothing', async () => {
    const t = setup()
    t.lock.start()
    window.dispatchEvent(new Event('focus'))
    await settle()
    expect(t.fetch).not.toHaveBeenCalled()
    t.lock.stop()
  })
})

describe('the lock keeps to what it is (#614)', () => {
  test('there is one lock per app, so the header and My profile share its state', () => {
    const one = setup().$cwa
    const other = setup().$cwa
    expect(sessionLock(one as never)).toBe(sessionLock(one as never))
    expect(sessionLock(other as never)).not.toBe(sessionLock(one as never))
  })

  test('started twice, it still counts and listens once', () => {
    const t = setup()
    t.lock.start()
    t.lock.start()
    expect(t.$cwa.events.on).toHaveBeenCalledOnce()
    t.lock.stop()
  })

  test('a second reason never replaces the first, so the words stay those of what ended the session', () => {
    const t = setup()
    t.lock.lock('revoked')
    t.lock.lock('idle')
    expect(t.lock.state.reason).toBe('revoked')
    expect(t.fetch).not.toHaveBeenCalledWith('/logout', expect.anything())
  })

  test('I\'m here does nothing unless it was asked, and a sign-in elsewhere does nothing unless locked', async () => {
    const t = setup()
    await t.lock.stillHere()
    expect(t.fetch).not.toHaveBeenCalled()
    t.lock.signedIn()
    expect(t.store.has(SIGNED_IN_KEY)).toBe(false)
    expect(t.cwaFetch.holdWrites).not.toHaveBeenCalled()
  })

  test('with no environment it reads the browser\'s own clock and storage, and shares activity there', () => {
    const t = setup()
    const lock = new SessionLock(t.$cwa as never)
    window.localStorage.removeItem(ACTIVITY_KEY)
    lock.start()
    lock.lock('idle')
    lock.signedIn()
    expect(Number(window.localStorage.getItem(ACTIVITY_KEY))).toBeGreaterThan(0)
    lock.stop()
    window.localStorage.removeItem(ACTIVITY_KEY)
  })

  test('storage the browser refuses, as in some private windows, never stops the lock', () => {
    const t = setup()
    const refusing = { getItem: () => null, setItem: () => {
      throw new Error('denied')
    } } as unknown as Storage
    const lock = new SessionLock(t.$cwa as never, { now: () => 1, storage: () => refusing, reload: vi.fn(), target: () => window })
    lock.lock('idle')
    lock.signedIn()
    expect(lock.state.phase).toBe('active')
  })
})

describe('a session that must set up two-factor sign-in (#657)', () => {
  function failedSave(iri: string, field: string): FailedSave & { retry: ReturnType<typeof vi.fn> } {
    return { iri, field, label: () => field, retry: vi.fn(), reset: vi.fn() }
  }

  test('covers the page with the setup for the user it knows and holds writes, without signing out', () => {
    const t = setup()
    t.lock.start()
    t.lock.enrol()
    expect(t.lock.state).toMatchObject({ phase: 'enrol', user: { iri: '/users/admin', username: 'admin' } })
    expect(t.cwaFetch.holdWrites).toHaveBeenCalledExactlyOnceWith(expect.any(Promise))
    t.lock.enrol()
    expect(t.cwaFetch.holdWrites).toHaveBeenCalledOnce()
    expect(t.fetch).not.toHaveBeenCalled()
    t.lock.stop()
  })

  test('the idle clock and the 401s that follow turning it on leave the setup alone, so the recovery codes stay on screen', async () => {
    const t = setup()
    t.lock.start()
    t.lock.enrol()
    t.at(30 * MINUTE)
    t.respond401()
    await settle()
    expect(t.lock.state.phase).toBe('enrol')
    expect(t.fetch).not.toHaveBeenCalled()
    t.lock.stop()
  })

  test('once it is on, the user it knows signs in again in place with the password and a code, then gets the held writes and a retry for the saves the session refused', async () => {
    const t = setup()
    t.$cwa.auth.twoFactorEnrolmentRequired = true
    t.lock.start()
    const saves = [failedSave('/component/1', 'title'), failedSave('/component/2', 'title'), failedSave('/component/3', 'title')]
    t.fieldStates['/component/1'] = { title: { status: 'error', error: { kind: 'server', status: 403, message: '' } } }
    t.fieldStates['/component/2'] = { title: { status: 'error', error: { kind: 'server', status: 401, message: '' } } }
    t.fieldStates['/component/3'] = { title: { status: 'error', error: { kind: 'server', status: 500, message: '' } } }
    saves.forEach(save => trackFailedSave(t.$cwa, save))
    t.lock.enrol()
    const held = t.cwaFetch.holdWrites.mock.calls[0][0] as Promise<void>
    let sent = false
    void held.then(() => {
      sent = true
    })
    expect(t.lock.enrolled()).toBe(true)
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'enrolled', user: { iri: '/users/admin' } })
    expect(t.$cwa.auth.twoFactorEnrolmentRequired).toBe(false)
    await settle()
    expect(sent).toBe(false)
    t.lock.signedIn()
    await settle()
    expect(sent).toBe(true)
    expect(t.lock.state).toMatchObject({ phase: 'active', retryable: 2 })
    t.lock.retryFailed()
    expect(saves.map(save => save.retry.mock.calls.length)).toEqual([1, 1, 0])
    saves.forEach(save => forgetFailedSave(t.$cwa, save))
    t.lock.stop()
  })

  test('a setup skipped for now also signs in again in place, saying it was skipped, and offers the saves refused with a 401 or 403', async () => {
    const t = setup()
    t.$cwa.auth.twoFactorEnrolmentRequired = true
    t.lock.start()
    const saves = [failedSave('/component/1', 'title'), failedSave('/component/2', 'title')]
    t.fieldStates['/component/1'] = { title: { status: 'error', error: { kind: 'server', status: 403, message: '' } } }
    t.fieldStates['/component/2'] = { title: { status: 'error', error: { kind: 'server', status: 401, message: '' } } }
    saves.forEach(save => trackFailedSave(t.$cwa, save))
    t.lock.enrol()
    expect(t.lock.enrolled('skipped')).toBe(true)
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'skipped' })
    expect(t.$cwa.auth.twoFactorEnrolmentRequired).toBe(false)
    t.lock.signedIn()
    await settle()
    expect(t.lock.state).toMatchObject({ phase: 'active', retryable: 2 })
    saves.forEach(save => forgetFailedSave(t.$cwa, save))
    t.lock.stop()
  })

  test('after an idle sign-in only the saves refused with a 401 are offered again', () => {
    const t = setup()
    t.lock.start()
    const save = failedSave('/component/1', 'title')
    t.fieldStates['/component/1'] = { title: { status: 'error', error: { kind: 'server', status: 403, message: '' } } }
    trackFailedSave(t.$cwa, save)
    t.at(30 * MINUTE)
    t.lock.signedIn()
    expect(t.lock.state.retryable).toBe(0)
    forgetFailedSave(t.$cwa, save)
    t.lock.stop()
  })

  test('someone who signs in only with a linked account has no password to set it up here, so they are signed out and taken to sign in, the writes held until they have gone', async () => {
    const t = setup({ ...ADMIN, ssoOnly: true })
    t.$cwa.auth.twoFactorEnrolmentRequired = true
    t.lock.start()
    t.lock.enrol()
    const held = t.cwaFetch.holdWrites.mock.calls[0][0] as Promise<void>
    let sent = false
    void held.then(() => {
      sent = true
    })
    let arrive!: () => void
    const go = vi.fn(() => new Promise<void>((resolve) => {
      arrive = resolve
    }))
    const leaving = t.lock.leaveToSignIn(go)
    await settle()
    expect(t.fetch).toHaveBeenCalledExactlyOnceWith('/logout', { method: 'POST', retry: 0 })
    expect(go).toHaveBeenCalledOnce()
    expect(t.fetch.mock.invocationCallOrder[0]).toBeLessThan(go.mock.invocationCallOrder[0])
    expect(t.$cwa.auth.twoFactorEnrolmentRequired).toBe(false)
    expect(t.lock.state.phase).toBe('enrol')
    expect(sent).toBe(false)
    arrive()
    await leaving
    await settle()
    expect(sent).toBe(true)
    expect(t.lock.state.phase).toBe('active')
    t.lock.stop()
  })

  test('a sign-out that fails still takes them to sign in, and leaving does nothing unless setting up', async () => {
    const t = setup({ ...ADMIN, ssoOnly: true })
    t.lock.start()
    const go = vi.fn().mockResolvedValue(undefined)
    await t.lock.leaveToSignIn(go)
    expect(go).not.toHaveBeenCalled()
    expect(t.fetch).not.toHaveBeenCalled()
    t.lock.enrol()
    t.fetch.mockRejectedValueOnce(new Error('offline'))
    await t.lock.leaveToSignIn(go)
    expect(go).toHaveBeenCalledOnce()
    expect(t.lock.state.phase).toBe('active')
    t.lock.stop()
  })

  test('with no user known there is nothing to keep: writes go again and it hands over to the sign-in page', async () => {
    const t = setup(null as never)
    t.$cwa.auth.twoFactorEnrolmentRequired = true
    t.lock.start()
    t.lock.enrol()
    expect(t.lock.state).toMatchObject({ phase: 'enrol', user: undefined })
    const held = t.cwaFetch.holdWrites.mock.calls[0][0] as Promise<void>
    let sent = false
    void held.then(() => {
      sent = true
    })
    expect(t.lock.enrolled()).toBe(false)
    await settle()
    expect(sent).toBe(true)
    expect(t.cwaFetch.holdWrites).toHaveBeenLastCalledWith(undefined)
    expect(t.lock.state.phase).toBe('active')
    expect(t.$cwa.auth.twoFactorEnrolmentRequired).toBe(false)
    t.lock.stop()
  })

  test('a sign-in the lock already asks for is left as it is, and finishing does nothing unless setting up', () => {
    const t = setup()
    t.lock.start()
    expect(t.lock.enrolled()).toBe(false)
    expect(t.lock.state.phase).toBe('active')
    expect(t.cwaFetch.holdWrites).not.toHaveBeenCalled()
    t.at(30 * MINUTE)
    t.lock.enrol()
    expect(t.lock.state).toMatchObject({ phase: 'locked', reason: 'idle' })
    expect(t.cwaFetch.holdWrites).toHaveBeenCalledOnce()
    t.lock.stop()
  })
})
