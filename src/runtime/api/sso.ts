import type Cwa from '#cwa/cwa'

export type SsoPreset = 'google' | 'microsoft' | 'github' | 'oidc'

const BRANDS: SsoPreset[] = ['google', 'microsoft', 'github']

function ssoPreset(value: unknown): SsoPreset {
  return BRANDS.includes(value as SsoPreset) ? value as SsoPreset : 'oidc'
}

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
  return !!provider && typeof provider.id === 'string' && typeof provider.name === 'string' && !!provider.name && typeof provider.startUrl === 'string'
    && /^https?:\/\//.test(provider.startUrl)
}

export async function readSsoProviders($cwa: SsoApi): Promise<SsoProvider[]> {
  const answer = await $cwa.cwaFetch.fetch<{ providers?: unknown }>('/sso/providers', { timeout: TIMEOUT, retry: 0 })
  return Array.isArray(answer?.providers) ? answer.providers.filter(isProvider).map(provider => ({ ...provider, preset: ssoPreset(provider.preset) })) : []
}

export function isSsoProviderUnavailable(error: unknown) {
  const caught = error as { statusCode?: number, data?: { reason?: unknown } }
  return caught?.statusCode === 502 && caught.data?.reason === 'provider_error'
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
  keep?: string
}

export interface SsoReauthenticationLanding extends SsoReauthentication {
  error?: string
}

export const SSO_PROOF_REQUIRED = '7d2f4c1e-8b6a-4e3d-9f50-1a2b3c4d5e6f'

export function needsSsoReauthentication(error: unknown) {
  const caught = error as { statusCode?: number, data?: { reason?: unknown, violations?: { code?: unknown }[] } }
  if (caught?.statusCode === 422) {
    return Array.isArray(caught.data?.violations) && caught.data.violations.some(violation => violation?.code === SSO_PROOF_REQUIRED)
  }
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

export function ssoReauthenticationPending() {
  return stored<SsoReauthentication>(REAUTHENTICATING_KEY) !== undefined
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
  const { provider, button, beside, hash, keep } = reauthentication
  store(REAUTHENTICATED_KEY, undefined)
  store(REAUTHENTICATING_KEY, { provider, button, beside, hash, keep })
  return answer.authorizationUrl
}

export function takeSsoReauthentication(query: Record<string, unknown> | undefined, now = Date.now()): SsoReauthenticationLanding | undefined {
  const landed = query?.sso_reauthenticated
  const error = query?.sso_error
  const pending = stored<SsoReauthentication>(REAUTHENTICATING_KEY)
  const text = (value: unknown) => typeof value === 'string' && value ? value : undefined
  if (!text(landed) && !(text(error) && pending)) {
    return undefined
  }
  store(REAUTHENTICATING_KEY, undefined)
  const kept = { button: text(pending?.button) ?? '', beside: text(pending?.beside), hash: text(pending?.hash), keep: text(pending?.keep) }
  if (!text(landed)) {
    return { provider: text(pending?.provider) ?? 'the provider', ...kept, error: error as string }
  }
  store(REAUTHENTICATED_KEY, now)
  return { provider: text(pending?.provider) ?? landed as string, ...kept }
}

export function ssoReauthenticationError(code: string, provider: string) {
  switch (code) {
    case 'wrong_account':
      return `That isn't the ${provider} account linked to you. Sign in again with the linked one.`
    case 'reauthentication_required':
      return `${provider} didn't ask you to sign in again, so it couldn't confirm it's you. Sign out of ${provider}, then try again.`
    case 'link_required':
      return relinkFirst(provider)
    case 'cancelled':
      return `Signing in again with ${provider} was cancelled.`
    case 'provider_error':
      return `${provider} couldn't sign you in just now. Try again.`
    case 'invalid_state':
      return 'Signing in again took too long, or was started in another browser. Try again.'
    case 'too_many_requests':
      return 'Too many attempts from this network. Wait a few minutes, then try again.'
    default:
      return `Signing in again with ${provider} didn't work. Try again.`
  }
}

export function relinkFirst(provider: string) {
  return `Your ${provider} account must be linked again before it can confirm it's you. Ask another administrator for help.`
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
