// Route rules that stop other sites framing the admin, the sign-in path and the auth pages.
type RouteRules = Record<string, Record<string, unknown>>

const FRAME_HEADERS: Record<string, string> = {
  'Content-Security-Policy': 'frame-ancestors \'self\'',
  'X-Frame-Options': 'SAMEORIGIN',
}

export function framedPaths(loginPath: string): string[] {
  return ['/_cwa/**', loginPath, '/forgot-password', '/reset-password/**', '/verify-email/**', '/confirm-new-email/**']
}

function readPattern(pattern: string) {
  const segments = pattern.toLowerCase().split('/').filter(Boolean)
  const wildAt = segments.findIndex(segment => segment.includes('*') || segment.startsWith(':'))
  return wildAt === -1 ? { fixed: segments, wild: false } : { fixed: segments.slice(0, wildAt), wild: true }
}

function startsWith(segments: string[], prefix: string[]) {
  return prefix.length <= segments.length && prefix.every((segment, index) => segment === segments[index])
}

function overlap(a: string, b: string) {
  const first = readPattern(a)
  const second = readPattern(b)
  if (!first.wild && !second.wild) {
    return first.fixed.join('/') === second.fixed.join('/')
  }
  if (!first.wild) {
    return startsWith(first.fixed, second.fixed)
  }
  if (!second.wild) {
    return startsWith(second.fixed, first.fixed)
  }
  return startsWith(first.fixed, second.fixed) || startsWith(second.fixed, first.fixed)
}

function setsHeader(rule: Record<string, unknown> | undefined, name: string) {
  const headers = rule?.headers
  return !!headers && typeof headers === 'object' && Object.keys(headers).some(key => key.toLowerCase() === name.toLowerCase())
}

export function frameAncestorRouteRules(routeRules: RouteRules, appRules: RouteRules, paths: string[]) {
  for (const path of paths) {
    const owned = Object.entries(appRules).filter(([pattern]) => overlap(pattern, path))
    const headers = Object.fromEntries(Object.entries(FRAME_HEADERS).filter(([name]) => !owned.some(([, rule]) => setsHeader(rule, name))))
    if (!Object.keys(headers).length) {
      continue
    }
    const rule = routeRules[path] ?? {}
    routeRules[path] = { ...rule, headers: { ...(rule.headers as Record<string, string> | undefined), ...headers } }
  }
}
