import type Cwa from '#cwa/cwa'
import { SSO_PRESETS } from './sso-landing'
import type { SsoPreset } from './sso-landing'

export interface SsoProvider {
  id: string
  name: string
  preset: SsoPreset
  startUrl: string
}

export interface SsoIdentity {
  provider: string
  name: string
  email: string | null
  linkedAt: string
  lastUsedAt: string | null
  needsRelink?: boolean
}

type SsoApi = Pick<Cwa, 'cwaFetch'>

const TIMEOUT = 15000
export const LAST_WAY_TO_SIGN_IN = '8e3b6a2c-4d1f-4c7e-9b5a-2f0e6d7c1a94'

export const ssoNavigation = {
  assign: (url: string) => window.location.assign(url),
}

function isProvider(value: unknown): value is SsoProvider {
  const provider = value as Partial<SsoProvider> | null
  return !!provider && typeof provider.id === 'string' && typeof provider.name === 'string' && typeof provider.startUrl === 'string'
    && SSO_PRESETS.includes(provider.preset as SsoPreset) && /^https?:\/\//.test(provider.startUrl)
}

export async function readSsoProviders($cwa: SsoApi): Promise<SsoProvider[]> {
  const answer = await $cwa.cwaFetch.fetch<{ providers?: unknown }>('/sso/providers', { timeout: TIMEOUT, retry: 0 })
  return Array.isArray(answer?.providers) ? answer.providers.filter(isProvider) : []
}

export function ssoStartHref(provider: SsoProvider, redirect: string) {
  const url = new URL(provider.startUrl)
  url.searchParams.set('redirect', redirect)
  return url.toString()
}

export async function readSsoIdentities($cwa: SsoApi): Promise<SsoIdentity[]> {
  const answer = await $cwa.cwaFetch.fetch<{ identities?: unknown }>('/sso/identities', { timeout: TIMEOUT, cache: 'no-store' })
  if (!Array.isArray(answer?.identities)) {
    throw new TypeError('The API did not answer with the linked accounts')
  }
  return (answer.identities as SsoIdentity[]).filter(identity => typeof identity?.provider === 'string')
}

export interface SsoLinkProof {
  password?: string
  twoFactorCode?: unknown
}

export async function startSsoLink($cwa: SsoApi, provider: string, redirect: string, proof: SsoLinkProof = {}) {
  const body = { redirect, ...proofBody(proof) }
  const answer = await $cwa.cwaFetch.fetch<{ authorizationUrl?: unknown }>(`/sso/${encodeURIComponent(provider)}/link`, { method: 'POST', body, retry: 0, timeout: TIMEOUT })
  if (typeof answer?.authorizationUrl !== 'string' || !/^https:\/\//.test(answer.authorizationUrl)) {
    throw new TypeError('The API did not answer with the provider\'s address')
  }
  return answer.authorizationUrl
}

function proofBody(proof: SsoLinkProof) {
  const body: Record<string, unknown> = {}
  if (proof.password !== undefined) {
    body.password = proof.password
  }
  if (proof.twoFactorCode !== undefined) {
    body.twoFactorCode = proof.twoFactorCode
  }
  return body
}

export function unlinkSsoIdentity($cwa: SsoApi, provider: string, proof: SsoLinkProof = {}) {
  return $cwa.cwaFetch.fetch<undefined>(`/sso/identities/${encodeURIComponent(provider)}/unlink`, { method: 'POST', body: proofBody(proof), retry: 0, timeout: TIMEOUT })
}

export const SSO_REAUTHENTICATION_REQUIRED = 'sso_reauthentication_required'
export const SSO_REAUTHENTICATION_SECONDS = 300
const REAUTHENTICATED_KEY = 'cwa_sso_reauthenticated'
const REAUTHENTICATING_KEY = 'cwa_sso_reauthenticating'

export interface SsoReauthentication {
  provider: string
  button: string
  beside?: string
  hash?: string
}

export function needsSsoReauthentication(error: unknown) {
  const caught = error as { statusCode?: number, data?: { reason?: unknown } }
  return caught?.statusCode === 403 && caught.data?.reason === SSO_REAUTHENTICATION_REQUIRED
}

function stored<T>(key: string): T | undefined {
  try {
    const value = sessionStorage.getItem(key)
    return value ? JSON.parse(value) as T : undefined
  }
  catch {
    return undefined
  }
}

function store(key: string, value: unknown) {
  try {
    if (value === undefined) {
      sessionStorage.removeItem(key)
    }
    else {
      sessionStorage.setItem(key, JSON.stringify(value))
    }
  }
  catch {
    return undefined
  }
}

export function recentlyReauthenticated(now = Date.now()) {
  const at = stored<number>(REAUTHENTICATED_KEY)
  return typeof at === 'number' && now >= at && now - at < (SSO_REAUTHENTICATION_SECONDS - 30) * 1000
}

export async function startSsoReauthentication($cwa: SsoApi, reauthentication: SsoReauthentication & { id: string }, redirect: string) {
  const answer = await $cwa.cwaFetch.fetch<{ authorizationUrl?: unknown }>(`/sso/${encodeURIComponent(reauthentication.id)}/reauthenticate`, { method: 'POST', body: { redirect }, retry: 0, timeout: TIMEOUT })
  if (typeof answer?.authorizationUrl !== 'string' || !/^https:\/\//.test(answer.authorizationUrl)) {
    throw new TypeError('The API did not answer with the provider\'s address')
  }
  const { provider, button, beside, hash } = reauthentication
  store(REAUTHENTICATED_KEY, undefined)
  store(REAUTHENTICATING_KEY, { provider, button, beside, hash })
  return answer.authorizationUrl
}

export function takeSsoReauthentication(query: Record<string, unknown> | undefined, now = Date.now()): SsoReauthentication | undefined {
  const landed = query?.sso_reauthenticated
  if (typeof landed !== 'string' || !landed) {
    return undefined
  }
  const pending = stored<SsoReauthentication>(REAUTHENTICATING_KEY)
  store(REAUTHENTICATING_KEY, undefined)
  store(REAUTHENTICATED_KEY, now)
  const text = (value: unknown) => typeof value === 'string' && value ? value : undefined
  return { provider: text(pending?.provider) ?? landed, button: text(pending?.button) ?? '', beside: text(pending?.beside), hash: text(pending?.hash) }
}

export function mostRecentIdentity(identities: SsoIdentity[]) {
  const at = (identity: SsoIdentity) => Date.parse(identity.lastUsedAt ?? identity.linkedAt) || 0
  return [...identities].sort((a, b) => at(b) - at(a))[0]
}

export function isLastWayToSignIn(error: unknown) {
  const data = error as { statusCode?: number, data?: { violations?: { propertyPath?: unknown, code?: unknown }[] } }
  return data?.statusCode === 422 && !!data.data?.violations?.some(violation => violation?.propertyPath === 'provider' && violation.code === LAST_WAY_TO_SIGN_IN)
}

export function ssoLinkError(code: string, provider: string) {
  switch (code) {
    case 'already_linked':
      return `That ${provider} account is already linked to another account here.`
    case 'cancelled':
      return `Linking ${provider} was cancelled.`
    case 'invalid_state':
      return `Linking ${provider} took too long, or was started in another browser. Try again.`
    case 'provider_error':
      return `${provider} couldn't link the account just now. Try again.`
    case 'too_many_requests':
      return `Too many attempts from this network. Wait a few minutes, then link ${provider} again.`
    default:
      return `Your ${provider} account wasn't linked. Try again.`
  }
}
