// Reads a single sign-on landing's query and keeps the provider chosen in session storage.
import { SSO_SIGN_IN_KEY } from './auth'

export const SSO_LANDING_KEYS = ['two_factor', 'two_factor_methods', 'trusted_device_days', 'two_factor_enrolment', 'sso_error', 'sso_linked', 'sso_reauthenticated'] as const

const PROVIDER_KEY = 'cwa_sso_provider'

export interface SsoLanding {
  step?: 'code' | 'setup'
  methods?: string[]
  trustedDeviceDays?: number
  error?: string
}

function single(value: unknown) {
  return typeof value === 'string' ? value : Array.isArray(value) && typeof value[0] === 'string' ? value[0] : undefined
}

export function ssoLanding(query: Record<string, unknown> | undefined): SsoLanding {
  if (single(query?.two_factor) === '1') {
    const days = single(query?.trusted_device_days)
    return {
      step: 'code',
      methods: (single(query?.two_factor_methods) ?? '').split(',').filter(Boolean),
      trustedDeviceDays: days && /^\d+$/.test(days) ? Number(days) : undefined,
    }
  }
  if (single(query?.two_factor_enrolment) === '1') {
    return { step: 'setup' }
  }
  return { error: single(query?.sso_error) }
}

export function rememberSsoProvider(name: string) {
  try {
    sessionStorage.setItem(PROVIDER_KEY, name)
  }
  catch {
    return undefined
  }
}

export function rememberSsoSignIn(provider: { id: string, name: string }) {
  rememberSsoProvider(provider.name)
  try {
    sessionStorage.setItem(SSO_SIGN_IN_KEY, JSON.stringify({ provider: provider.id, name: provider.name, at: Date.now() }))
  }
  catch {
    return undefined
  }
}

export function forgetSsoSignIn() {
  try {
    sessionStorage.removeItem(SSO_SIGN_IN_KEY)
  }
  catch {
    return undefined
  }
}

export function recalledSsoProvider() {
  try {
    return sessionStorage.getItem(PROVIDER_KEY) || undefined
  }
  catch {
    return undefined
  }
}

export function ssoSignInError(code: string, provider?: string) {
  const name = provider ?? 'the provider'
  const account = provider ? `that ${provider} account` : 'that account'
  switch (code) {
    case 'cancelled':
      return `Signing in with ${name} was cancelled.`
    case 'invalid_state':
      return `Signing in with ${name} took too long, or was started in another browser. Try again.`
    case 'provider_error':
      return `${provider ?? 'The provider'} couldn't sign you in just now. Try again, or sign in with your password.`
    case 'account_disabled':
      return 'Your account is disabled, so you can\'t sign in. Contact the site\'s administrator.'
    case 'email_not_verified':
      return 'Your email address isn\'t verified yet. Open the link in the email we sent you, then try again.'
    case 'too_many_requests':
      return 'Too many sign-in attempts from this network. Wait a few minutes, then try again.'
    case 'unknown_account':
      return `No account here is linked to ${account}. Sign in with your password, then link it in My profile.`
    case 'link_required':
      return `An administrator must link ${provider ? `a ${provider} account` : 'an account'} themselves, while signed in, before signing in with it. Sign in with your password, then link ${provider ?? 'it'} in My profile.`
    default:
      return `Signing in with ${name} didn't work. Try again, or sign in with your password.`
  }
}
