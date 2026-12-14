import type { FetchError } from 'ofetch'
import type Cwa from '#cwa/cwa'
import type { CwaConfirmPassword, CwaConfirmRefused } from '#cwa/composables/cwa-confirm'
import type { CwaUser } from '#cwa/storage/stores/auth/state'
import { retryAfterSeconds } from './retry-after'
import { formatDateTime } from '#cwa/resources/date-time-input'

export type TwoFactorMethod = 'totp' | 'passkey' | 'recovery'

export type TwoFactorEnrolMethod = 'totp' | 'passkey'

export type PasskeyCredentialJson = Record<string, unknown>

export type TwoFactorFactor = string | PasskeyCredentialJson

export interface TwoFactorPasskey {
  id: string
  name: string
  createdAt: string
  lastUsedAt: string | null
}

export interface TwoFactorStatus {
  enabled: boolean
  methods: TwoFactorMethod[]
  enrolMethods: TwoFactorEnrolMethod[]
  required: boolean
  recoveryCodesRemaining: number
  passkeysAvailable: boolean
  passkeys: TwoFactorPasskey[]
  trustedDeviceDays: number | null
  canSkipSetup: boolean
  setupSkipDays: number | null
  setupSkip: TwoFactorSetupSkip | null
  setupSkipDaysLeft: number | null
}

export interface TwoFactorSetupSkip {
  until: string | null
}

export interface TwoFactorChallenge {
  methods: TwoFactorMethod[]
  trustedDeviceDays?: number
}

export type TwoFactorRefusal
  = | { kind: 'code', field: string, message: string, methods: TwoFactorMethod[], sent: boolean }
    | { kind: 'password', message: string }
    | { kind: 'field', field: string, message: string }
    | { kind: 'locked', message: string, until?: string }
    | { kind: 'too_many_attempts', message: string, of?: TwoFactorChecked }
    | { kind: 'too_many_requests', message: string }
    | { kind: 'expired', message: string }
    | { kind: 'enrolment_required', message: string }
    | { kind: 'required', message: string }
    | { kind: 'forbidden', reason?: string, message: string }
    | { kind: 'conflict', message: string }
    | { kind: 'last_factor', message: string }
    | { kind: 'skip_not_allowed', message: string }
    | { kind: 'no_passkeys', message: string }
    | { kind: 'failed', message: string }
    | { kind: 'offline', message: string }

export type TwoFactorChecked = 'code' | 'password'

type TwoFactorApi = Pick<Cwa, 'cwaFetch'>

const TIMEOUT = 15000
const METHODS: TwoFactorMethod[] = ['totp', 'passkey', 'recovery']
const ENROL_METHODS: TwoFactorEnrolMethod[] = ['totp', 'passkey']
export const TWO_FACTOR_CODE = 'twoFactorCode'
export const LAST_FACTOR = 'This is your only way to confirm it\'s you. Add an authenticator app or another passkey first.'
export const TWO_FACTOR_SETUP_SKIP_SETTING = 'twoFactorSetupSkipDays'
const SETUP_SKIP_NOT_ALLOWED = 'setup_skip_not_allowed'
const CODE_REQUIRED = '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17'

export function twoFactorMethods(value: unknown): TwoFactorMethod[] {
  const listed = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  return METHODS.filter(method => listed.includes(method))
}

export function enrolOptions(status: Pick<TwoFactorStatus, 'enrolMethods'>, browserHasPasskeys: boolean) {
  return (['passkey', 'totp'] as const).filter(method => status.enrolMethods.includes(method) && (method !== 'passkey' || browserHasPasskeys))
}

export function twoFactorChallenge(answer: unknown): TwoFactorChallenge | undefined {
  const twoFactor = (answer as { twoFactor?: { methods?: unknown, trustedDeviceDays?: unknown } } | null | undefined)?.twoFactor
  if (!twoFactor || typeof twoFactor !== 'object') {
    return undefined
  }
  const challenge: TwoFactorChallenge = { methods: twoFactorMethods(twoFactor.methods) }
  if (typeof twoFactor.trustedDeviceDays === 'number' && twoFactor.trustedDeviceDays > 0) {
    challenge.trustedDeviceDays = twoFactor.trustedDeviceDays
  }
  return challenge
}

function wait(error: FetchError, prefix: string) {
  const seconds = retryAfterSeconds(error)
  if (!seconds) {
    return `${prefix} Try again later.`
  }
  const minutes = Math.ceil(seconds / 60)
  return `${prefix} Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
}

function tooMany(error: FetchError, checked?: TwoFactorChecked): TwoFactorRefusal {
  const data = error.data as { reason?: unknown, until?: unknown } | undefined
  const reason = data?.reason
  if (reason === 'two_factor_locked') {
    const until = typeof data?.until === 'string' ? data.until : undefined
    const shown = formatDateTime(until)
    return {
      kind: 'locked',
      until,
      message: `Two-factor sign-in is blocked ${shown ? `until ${shown}` : 'for now'}. An administrator can reset it sooner.`,
    }
  }
  if (reason === 'too_many_requests') {
    return { kind: 'too_many_requests', message: wait(error, 'Too many attempts from this network.') }
  }
  if (reason === 'too_many_attempts' && checked) {
    return { kind: 'too_many_attempts', of: checked, message: wait(error, checked === 'code' ? 'Too many wrong codes.' : 'Too many wrong passwords.') }
  }
  return { kind: 'too_many_attempts', message: wait(error, 'Too many attempts.') }
}

function codeMessage(methods: TwoFactorMethod[], sent: boolean) {
  const names = methods.map(method => ({ totp: 'a code from your authenticator app', passkey: 'a passkey', recovery: 'a recovery code' })[method])
  const last = names.pop()
  const list = names.length ? `${names.join(', ')} or ${last}` : last ?? 'a code from your authenticator app'
  return `${sent ? 'That code is not valid. ' : ''}Confirm with ${list}.`
}

export function twoFactorRefusal(caught: unknown, checked?: TwoFactorChecked): TwoFactorRefusal {
  const error = caught as FetchError
  if (typeof error?.statusCode !== 'number' || !error.statusCode) {
    return { kind: 'offline', message: 'You\'re offline, or the site didn\'t answer. Check your connection, then try again.' }
  }
  const data = error.data as { detail?: unknown, reason?: unknown, violations?: unknown } | undefined
  const detail = typeof data?.detail === 'string' && data.detail ? data.detail : undefined
  switch (error.statusCode) {
    case 429:
      return tooMany(error, checked)
    case 401:
      return { kind: 'expired', message: 'Your sign-in has expired. Sign in again.' }
    case 403:
      if (data?.reason === 'two_factor_enrolment_required') {
        return { kind: 'enrolment_required', message: 'Set up two-factor sign-in to continue.' }
      }
      if (data?.reason === SETUP_SKIP_NOT_ALLOWED) {
        return { kind: 'skip_not_allowed', message: 'You can\'t skip this any more. Set up two-factor sign-in to continue.' }
      }
      if (data?.reason === 'use_disable') {
        return { kind: 'forbidden', reason: 'use_disable', message: 'You can\'t reset your own two-factor sign-in. Turn it off in My profile instead.' }
      }
      if (data?.reason === 'two_factor_required') {
        return { kind: 'required', message: 'Two-factor sign-in is required for your account, so it can\'t be turned off.' }
      }
      return { kind: 'forbidden', reason: typeof data?.reason === 'string' ? data.reason : undefined, message: detail ?? 'You aren\'t allowed to do that.' }
    case 404:
      return detail?.startsWith('Passkeys') ? { kind: 'no_passkeys', message: 'Passkeys aren\'t set up for this site.' } : { kind: 'failed', message: 'It wasn\'t found. Reload the page and try again.' }
    case 409:
      if (data?.reason === 'last_factor') {
        return { kind: 'last_factor', message: LAST_FACTOR }
      }
      return { kind: 'conflict', message: detail ?? 'Two-factor sign-in changed in another window. Reload the page.' }
  }
  if (error.statusCode === 422 && Array.isArray(data?.violations)) {
    const violations = (data.violations as { propertyPath?: unknown, message?: unknown, code?: unknown, payload?: { methods?: unknown } }[]).filter(Boolean)
    const code = violations.find(({ propertyPath, code }) => code === CODE_REQUIRED || propertyPath === TWO_FACTOR_CODE)
    if (code) {
      const methods = twoFactorMethods(code.payload?.methods)
      const sent = typeof code.message === 'string' && code.message.startsWith('That code is not valid')
      return { kind: 'code', field: String(code.propertyPath ?? TWO_FACTOR_CODE), methods, sent, message: typeof code.message === 'string' && code.message ? code.message : codeMessage(methods, sent) }
    }
    const password = violations.find(({ propertyPath }) => propertyPath === 'password' || propertyPath === 'oldPassword')
    if (password) {
      return { kind: 'password', message: typeof password.message === 'string' && password.message ? password.message : 'Enter your current password.' }
    }
    const [first] = violations
    if (first) {
      return { kind: 'field', field: String(first.propertyPath ?? ''), message: typeof first.message === 'string' && first.message ? first.message : 'This value is not valid.' }
    }
  }
  return { kind: 'failed', message: 'Something went wrong on the server. Nothing changed. Try again.' }
}

function post<T>($cwa: TwoFactorApi, path: string, body?: Record<string, unknown>) {
  return $cwa.cwaFetch.fetch<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body ?? {}, retry: 0, timeout: TIMEOUT })
}

const DAY_MS = 86_400_000

function daysLeft(until: unknown, answeredAt: string | null) {
  if (typeof until !== 'string' || !answeredAt) {
    return null
  }
  const left = Math.ceil((Date.parse(until) - Date.parse(answeredAt)) / DAY_MS)
  return left > 0 ? left : null
}

function setupSkipOf(status: Record<string, unknown>, answeredAt: string | null): Pick<TwoFactorStatus, 'canSkipSetup' | 'setupSkipDays' | 'setupSkip' | 'setupSkipDaysLeft'> {
  const days = status.setupSkipDays
  const skip = status.setupSkip as { until?: unknown } | null | undefined
  const until = skip && typeof skip === 'object' ? skip.until : undefined
  return {
    canSkipSetup: status.canSkipSetup === true,
    setupSkipDays: typeof days === 'number' ? days : null,
    setupSkip: typeof until === 'string' || until === null ? { until } : null,
    setupSkipDaysLeft: status.setupSkipDeadlineEnforced === true ? daysLeft(until, answeredAt) : null,
  }
}

export function setupSkipLeftLine(days: number) {
  return `You can skip this for ${days} more ${days === 1 ? 'day' : 'days'}`
}

export function setupSkipLabel(days: number | null) {
  return days === null ? 'Skip for now' : `Skip for now · we'll ask again in ${days} ${days === 1 ? 'day' : 'days'}`
}

export async function skipTwoFactorSetup($cwa: TwoFactorApi) {
  await $cwa.cwaFetch.fetch('/2fa/skip', { method: 'POST', headers: { 'content-type': 'application/json' }, retry: 0, timeout: TIMEOUT })
}

export async function readTwoFactorStatus($cwa: TwoFactorApi) {
  const response = await $cwa.cwaFetch.fetch.raw<TwoFactorStatus & Record<string, unknown>>('/2fa', { timeout: TIMEOUT, cache: 'no-store' })
  const status = response._data
  if (typeof status?.enabled !== 'boolean') {
    throw new TypeError('The API did not answer with the two-factor status')
  }
  return {
    ...status,
    methods: twoFactorMethods(status.methods),
    enrolMethods: ENROL_METHODS.filter(method => Array.isArray(status.enrolMethods) && status.enrolMethods.includes(method)),
    passkeys: Array.isArray(status.passkeys) ? status.passkeys : [],
    recoveryCodesRemaining: Number(status.recoveryCodesRemaining) || 0,
    trustedDeviceDays: typeof status.trustedDeviceDays === 'number' ? status.trustedDeviceDays : null,
    ...setupSkipOf(status, response.headers.get('date')),
  }
}

export function verifyTwoFactor($cwa: TwoFactorApi, code: TwoFactorFactor, trustDevice: boolean) {
  return post<undefined>($cwa, '/2fa/verify', trustDevice ? { code, trustDevice: true } : { code })
}

export function passkeyRequestOptions($cwa: TwoFactorApi) {
  return post<Record<string, unknown>>($cwa, '/2fa/passkey_options')
}

function enrolStepUp(password?: string) {
  return password === undefined ? undefined : { password }
}

function otpauthUriOf(answer: { otpauthUri?: unknown } | undefined) {
  if (typeof answer?.otpauthUri !== 'string' || !answer.otpauthUri.startsWith('otpauth://')) {
    throw new TypeError('The API did not answer with an authenticator address')
  }
  return answer.otpauthUri
}

export async function startTotp($cwa: TwoFactorApi, password?: string) {
  return otpauthUriOf(await post<{ otpauthUri?: unknown }>($cwa, '/2fa/totp', enrolStepUp(password)))
}

export function startPasskeyEnrolment($cwa: TwoFactorApi, password?: string) {
  return post<Record<string, unknown>>($cwa, '/2fa/passkeys/options', enrolStepUp(password))
}

function recoveryCodes(answer: { recoveryCodes?: unknown } | undefined) {
  if (!Array.isArray(answer?.recoveryCodes) || !answer.recoveryCodes.every(code => typeof code === 'string')) {
    throw new TypeError('The API did not answer with recovery codes')
  }
  return answer.recoveryCodes as string[]
}

export async function confirmTotp($cwa: TwoFactorApi, code: string) {
  return recoveryCodes(await post<{ recoveryCodes?: unknown }>($cwa, '/2fa/totp/confirm', { code }))
}

export async function registerFirstPasskey($cwa: TwoFactorApi, credential: PasskeyCredentialJson) {
  return recoveryCodes(await post<{ recoveryCodes?: unknown }>($cwa, '/2fa/passkeys', { credential }))
}

export async function confirmAddedTotp($cwa: TwoFactorApi, code: string) {
  await post<unknown>($cwa, '/2fa/totp/confirm', { code })
}

export interface TwoFactorProof {
  password: string
  code: TwoFactorFactor
}

function proofBody<T extends { password?: string }>({ password, ...proof }: T) {
  return password ? { password, ...proof } : { ...proof }
}

export function disableTwoFactor($cwa: TwoFactorApi, proof: TwoFactorProof) {
  return post<undefined>($cwa, '/2fa/disable', proofBody(proof))
}

export async function regenerateRecoveryCodes($cwa: TwoFactorApi, proof: TwoFactorProof) {
  return recoveryCodes(await post<{ recoveryCodes?: unknown }>($cwa, '/2fa/recovery_codes', proofBody(proof)))
}

export async function addTotp($cwa: TwoFactorApi, proof: TwoFactorProof) {
  return otpauthUriOf(await post<{ otpauthUri?: unknown }>($cwa, '/2fa/totp', proofBody(proof)))
}

export function passkeyCreationOptions($cwa: TwoFactorApi, proof: TwoFactorProof) {
  return post<Record<string, unknown>>($cwa, '/2fa/passkeys/options', proofBody(proof))
}

export function registerPasskey($cwa: TwoFactorApi, name: string, credential: PasskeyCredentialJson) {
  return post<TwoFactorPasskey>($cwa, '/2fa/passkeys', { name, credential })
}

export function deletePasskey($cwa: TwoFactorApi, id: string, proof: TwoFactorProof) {
  return post<undefined>($cwa, `/2fa/passkeys/${encodeURIComponent(id)}/delete`, proofBody(proof))
}

export function userIdOf(iri: string) {
  return iri.split('/').filter(Boolean).pop() ?? ''
}

export function resetTwoFactor($cwa: TwoFactorApi, userIri: string, proof?: { password: string, twoFactorCode?: TwoFactorFactor }) {
  return post<undefined>($cwa, `/2fa/reset/${encodeURIComponent(userIdOf(userIri))}`, proof && proofBody(proof))
}

export function recoveryCodesFile(codes: string[], site: string) {
  return `Recovery codes for ${site}\n\nEach code signs you in once, if you can't use your authenticator app or passkey.\nKeep them somewhere safe.\n\n${codes.join('\n')}\n`
}

export function stepUpRefusal(error: unknown, checked: TwoFactorChecked): CwaConfirmRefused | undefined {
  const refusal = twoFactorRefusal(error, checked)
  if (refusal.kind === 'code') {
    return { twoFactor: { methods: refusal.methods, message: refusal.message } }
  }
  if (refusal.kind === 'locked') {
    return { twoFactor: { methods: [], message: refusal.message, blocked: true } }
  }
  if (refusal.kind === 'too_many_requests' || refusal.kind === 'too_many_attempts') {
    return checked === 'code' ? { twoFactor: { methods: [], message: refusal.message } } : { password: refusal.message }
  }
  return refusal.kind === 'password' ? { password: refusal.message } : undefined
}

export function stepUpPassword($cwa: TwoFactorApi, password: CwaConfirmPassword, user?: CwaUser): CwaConfirmPassword {
  const methods = user?.twoFactorEnabled ? twoFactorMethods(user.twoFactorMethods) : []
  return {
    ...password,
    ...(user?.ssoOnly === true && password.given === undefined ? { given: '' } : {}),
    twoFactor: password.twoFactor ?? (methods.length ? { methods } : undefined),
    passkey: async () => {
      const { getPasskey } = await import('./passkeys')
      return getPasskey(await passkeyRequestOptions($cwa))
    },
  }
}
