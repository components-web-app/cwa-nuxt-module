// Accepts a sign-in redirect only when it is a plain internal path, else falls back to home.
const DEFAULT_LOGIN_REDIRECT = '/'

export function resolveRedirectTarget(target: unknown): string {
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//') || target.startsWith('/\\')) {
    return DEFAULT_LOGIN_REDIRECT
  }
  return target
}
