// Locks the admin after idle time or a session end, holding writes until the same admin signs in again.
import { reactive } from 'vue'
import type { FetchError } from 'ofetch'
import type Cwa from '#cwa/cwa'
import type { CwaUser } from '#cwa/storage/stores/auth/state'
import { failedSaves } from '#cwa/admin/saving/field-states'
import type { FailedSave } from '#cwa/admin/saving/field-states'

export type SessionLockPhase = 'active' | 'warning' | 'enrol' | 'locked' | 'switched'

export const ACTIVITY_KEY = 'cwa-session-activity'
export const SIGNED_IN_KEY = 'cwa-session-signed-in'
export const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const

const TICK_MS = 1000
const SHARE_EVERY_MS = 5000
const RECHECK_MS = 10000

const WARNING_LEAD_MS = 120000

export const EXPIRY_WARNING_LEAD_MS = 600000

export function expiryLeadLabel() {
  return `about ${Math.round(EXPIRY_WARNING_LEAD_MS / 60000)} minutes`
}

export function warningLeadLabel(limitMs: number) {
  const seconds = Math.round(warningLeadMs(limitMs) / 1000)
  if (seconds < 60) {
    return `about ${seconds} seconds`
  }
  const minutes = Math.round(seconds / 60)
  return `about ${minutes === 1 ? 'one minute' : 'two minutes'}`
}

export type SessionEndReason = 'idle' | 'expired' | 'renewing' | 'revoked' | 'ended' | 'enrolled' | 'skipped'

export type SessionWarning = 'idle' | 'expiry'

export function warningLeadMs(limitMs: number) {
  return Math.min(WARNING_LEAD_MS, Math.round(limitMs / 2))
}

export function sessionEndReason(error: unknown): SessionEndReason {
  const reason = ((error as FetchError | undefined)?.data as { reason?: unknown } | undefined)?.reason
  return reason === 'idle_timeout' ? 'idle' : reason === 'session_expired' ? 'expired' : reason === 'session_revoked' ? 'revoked' : 'ended'
}

function sessionEndsInMs({ headers, _data }: { headers: Headers, _data?: CwaUser }) {
  const endsAt = Date.parse(_data?.sessionEndsAt ?? '')
  const sentAt = Date.parse(headers.get('Date') ?? '')
  return Number.isNaN(endsAt) || Number.isNaN(sentAt) ? undefined : endsAt - sentAt
}

export function idleLimitMs(user: CwaUser | undefined) {
  const minutes = user?.effectiveIdleTimeoutMinutes
  return typeof minutes === 'number' && minutes > 0 ? minutes * 60000 : undefined
}

export interface SessionLockEnvironment {
  now: () => number
  storage: () => Storage | undefined
  reload: () => void
  target: () => (Window & typeof globalThis) | undefined
}

const browser: SessionLockEnvironment = {
  now: () => Date.now(),
  storage: () => {
    try {
      return window.localStorage
    }
    catch {
      return undefined
    }
  },
  reload: () => window.location.reload(),
  target: () => typeof window === 'undefined' ? undefined : window,
}

export interface SessionLockState {
  phase: SessionLockPhase
  reason?: SessionEndReason
  warningFor?: SessionWarning
  remaining: number
  user?: { iri: string, username: string }
  signedInAs?: string
  retryable: number
}

function statusOf(error: unknown) {
  return (error as FetchError | undefined)?.statusCode
}

export class SessionLock {
  public readonly state: SessionLockState = reactive({ phase: 'active', remaining: 0, retryable: 0 })
  private lastActivity: number
  private lastShared = 0
  private lastCheck = Number.NEGATIVE_INFINITY
  private checking?: Promise<void>
  private touching = false
  private timer?: ReturnType<typeof setInterval>
  private release?: () => void
  private retries: FailedSave[] = []
  private ending?: { for: string, at?: number }
  private lastMeasure = Number.NEGATIVE_INFINITY
  private dismissed?: number
  private stops: (() => void)[] = []

  constructor(private readonly $cwa: Cwa, private readonly env: SessionLockEnvironment = browser) {
    this.lastActivity = env.now()
  }

  public get running() {
    return !!this.timer
  }

  public start() {
    if (this.timer) {
      return
    }
    const target = this.env.target()
    const onActivity = () => this.activity()
    const onFocus = () => this.focused()
    const onStorage = (event: StorageEvent) => this.shared(event)
    const onVisible = () => target?.document.visibilityState === 'visible' && this.focused()
    for (const name of ACTIVITY_EVENTS) {
      target?.addEventListener(name, onActivity, { capture: true, passive: true })
    }
    target?.addEventListener('focus', onFocus)
    target?.addEventListener('storage', onStorage)
    target?.document.addEventListener('visibilitychange', onVisible)
    this.stops.push(() => {
      for (const name of ACTIVITY_EVENTS) {
        target?.removeEventListener(name, onActivity, { capture: true })
      }
      target?.removeEventListener('focus', onFocus)
      target?.removeEventListener('storage', onStorage)
      target?.document.removeEventListener('visibilitychange', onVisible)
    })
    this.stops.push(this.$cwa.events.on('cwa:auth:session:unauthorized', () => this.unauthorised()))
    this.stops.push(this.$cwa.auth.holdSession(() => this.running))
    this.lastActivity = this.env.now()
    this.timer = setInterval(() => this.tick(), TICK_MS)
  }

  public stop() {
    clearInterval(this.timer)
    this.timer = undefined
    this.stops.splice(0).forEach(stop => stop())
    if (this.state.phase === 'warning') {
      this.state.phase = 'active'
    }
  }

  private get covered() {
    return this.state.phase === 'enrol' || this.state.phase === 'locked' || this.state.phase === 'switched'
  }

  private get limitMs() {
    return idleLimitMs(this.$cwa.auth.user)
  }

  private sharedActivity() {
    const stored = Number(this.env.storage()?.getItem(ACTIVITY_KEY))
    return Number.isFinite(stored) ? stored : 0
  }

  private share(at: number) {
    this.lastShared = at
    this.write(ACTIVITY_KEY, String(at))
  }

  public activity() {
    if (this.state.phase !== 'active') {
      return
    }
    const now = this.env.now()
    this.lastActivity = now
    if (now - this.lastShared >= SHARE_EVERY_MS) {
      this.share(now)
    }
    const limit = this.limitMs
    if (limit && !this.touching && now - this.$cwa.cwaFetch.lastUserRequestAt >= limit / 2) {
      this.touching = true
      this.touch().finally(() => {
        this.touching = false
      })
    }
  }

  private async touch() {
    try {
      await this.$cwa.cwaFetch.fetch('/me', { retry: 0 })
      return true
    }
    catch (error) {
      if (statusOf(error) === 401) {
        this.lock(sessionEndReason(error), false)
      }
      return false
    }
  }

  private get endsAt() {
    const endsAt = this.$cwa.auth.user?.sessionEndsAt
    if (!endsAt) {
      return undefined
    }
    if (this.ending?.for === endsAt) {
      return this.ending.at
    }
    this.measure(endsAt)
    return undefined
  }

  private measure(endsAt: string) {
    const now = this.env.now()
    if (now - this.lastMeasure < RECHECK_MS) {
      return
    }
    this.lastMeasure = now
    this.$cwa.cwaFetch.fetch.raw<CwaUser>('/me', { retry: 0, background: true })
      .then((response) => {
        const endsIn = sessionEndsInMs(response)
        this.ending = { for: endsAt, at: endsIn === undefined ? undefined : this.env.now() + endsIn }
      }, () => undefined)
  }

  private warn(warningFor: SessionWarning, leftMs: number) {
    this.state.remaining = Math.ceil(leftMs / 1000)
    this.state.warningFor = warningFor
    this.state.phase = 'warning'
  }

  public tick() {
    const now = this.env.now()
    if (this.covered) {
      if (this.state.reason === 'renewing' && this.ending?.at !== undefined && this.ending.at <= now) {
        this.state.reason = 'expired'
      }
      return
    }
    const limit = this.limitMs
    const endsAt = this.endsAt
    const idleLeft = limit ? limit - (now - Math.max(this.lastActivity, this.sharedActivity())) : Number.POSITIVE_INFINITY
    const expiryLeft = endsAt === undefined ? Number.POSITIVE_INFINITY : endsAt - now
    const expiryFirst = expiryLeft < idleLeft
    if (Math.min(idleLeft, expiryLeft) <= 0) {
      this.lock(expiryFirst ? 'expired' : 'idle')
      return
    }
    if (expiryFirst && expiryLeft <= EXPIRY_WARNING_LEAD_MS && this.dismissed !== endsAt) {
      this.warn('expiry', expiryLeft)
      return
    }
    if (!expiryFirst && limit && idleLeft <= warningLeadMs(limit)) {
      this.warn('idle', idleLeft)
      return
    }
    if (this.state.phase === 'warning') {
      this.state.phase = 'active'
    }
  }

  public async stillHere() {
    if (this.state.phase !== 'warning') {
      return
    }
    this.state.phase = 'active'
    if (this.state.warningFor === 'expiry') {
      this.dismissed = this.ending?.at
      return
    }
    const now = this.env.now()
    this.lastActivity = now
    this.share(now)
    await this.touch()
  }

  private cover(phase: 'enrol' | 'locked') {
    const user = this.$cwa.auth.user
    this.state.user = user ? { iri: user['@id'], username: user.username } : undefined
    this.state.phase = phase
    this.$cwa.cwaFetch.holdWrites(new Promise<void>((resolve) => {
      this.release = resolve
    }))
  }

  private uncover() {
    this.state.phase = 'active'
    this.state.reason = undefined
    this.$cwa.cwaFetch.holdWrites(undefined)
    this.release?.()
    this.release = undefined
  }

  public lock(reason: SessionEndReason, endHere = reason === 'idle') {
    if (this.covered) {
      return
    }
    this.state.reason = reason
    this.cover('locked')
    if (endHere) {
      this.$cwa.cwaFetch.fetch('/logout', { method: 'POST', retry: 0 }).catch(() => undefined)
    }
  }

  public renew() {
    if (this.state.phase !== 'warning' || this.state.warningFor !== 'expiry') {
      return
    }
    this.state.reason = 'renewing'
    this.cover('locked')
  }

  public cancelRenew() {
    if (this.state.phase !== 'locked' || this.state.reason !== 'renewing') {
      return
    }
    this.uncover()
    this.tick()
  }

  public enrol() {
    if (!this.covered) {
      this.cover('enrol')
    }
  }

  public enrolled(how: 'enrolled' | 'skipped' = 'enrolled') {
    if (this.state.phase !== 'enrol') {
      return false
    }
    this.$cwa.auth.twoFactorEnrolmentRequired = false
    if (!this.state.user) {
      this.uncover()
      return false
    }
    this.state.reason = how
    this.state.phase = 'locked'
    return true
  }

  public async leaveToSignIn(go: () => Promise<unknown>) {
    if (this.state.phase !== 'enrol') {
      return
    }
    this.$cwa.auth.twoFactorEnrolmentRequired = false
    await this.$cwa.cwaFetch.fetch('/logout', { method: 'POST', retry: 0 }).catch(() => undefined)
    await go()
    this.uncover()
  }

  private unauthorised() {
    if (this.covered || this.checking) {
      return
    }
    const now = this.env.now()
    if (now - this.lastCheck < RECHECK_MS) {
      return
    }
    this.lastCheck = now
    this.checking = this.$cwa.cwaFetch.fetch('/me', { retry: 0, background: true })
      .then(() => undefined, error => statusOf(error) === 401 && this.running ? this.lock(sessionEndReason(error), false) : undefined)
      .finally(() => {
        this.checking = undefined
      })
  }

  private shared(event: StorageEvent) {
    if (event.key === SIGNED_IN_KEY) {
      this.focused()
      return
    }
    if (event.key === ACTIVITY_KEY && this.state.phase === 'warning') {
      this.tick()
    }
  }

  private async focused() {
    if (this.state.phase !== 'locked') {
      return
    }
    const user = await this.$cwa.cwaFetch.fetch<CwaUser>('/me', { retry: 0, background: true }).catch(() => undefined)
    if (user?.['@id'] && (this.state.reason !== 'renewing' || user.sessionEndsAt !== this.$cwa.auth.user?.sessionEndsAt)) {
      this.signedIn(user)
    }
  }

  private write(key: string, value: string) {
    try {
      this.env.storage()?.setItem(key, value)
      return true
    }
    catch {
      return false
    }
  }

  public signedIn(user: CwaUser | undefined = this.$cwa.auth.user) {
    if (this.state.phase !== 'locked' || !user) {
      return
    }
    this.write(SIGNED_IN_KEY, `${user['@id']} ${this.env.now()}`)
    if (this.state.user && user['@id'] !== this.state.user.iri) {
      this.state.signedInAs = user.username
      this.state.phase = 'switched'
      return
    }
    const refused = this.state.reason === 'enrolled' || this.state.reason === 'skipped' ? [401, 403] : [401]
    this.retries = [...failedSaves(this.$cwa).values()].filter(save => save.retry && refused.includes(this.$cwa.resources.getResource(save.iri).value?.fieldStates?.[save.field]?.error?.status as number))
    this.state.retryable = this.retries.length
    this.ending = undefined
    this.dismissed = undefined
    const now = this.env.now()
    this.lastActivity = now
    this.share(now)
    this.uncover()
  }

  public retryFailed() {
    this.retries.splice(0).forEach(save => save.retry?.())
    this.state.retryable = 0
  }

  public reload() {
    this.env.reload()
  }
}

export function sessionLock($cwa: Cwa, env?: SessionLockEnvironment) {
  return $cwa.services.get('sessionLock', () => new SessionLock($cwa, env))
}
