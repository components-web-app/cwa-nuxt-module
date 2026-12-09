import { describe, expect, test } from 'vitest'
import { frameAncestorRouteRules, framedPaths } from './frame-ancestors'

type Rules = Record<string, Record<string, unknown>>

const refused = { 'Content-Security-Policy': 'frame-ancestors \'self\'', 'X-Frame-Options': 'SAMEORIGIN' }

function rulesFor(appRules: Rules, loginPath = '/login') {
  const routeRules: Rules = structuredClone(appRules)
  frameAncestorRouteRules(routeRules, appRules, framedPaths(loginPath))
  return routeRules
}

describe('framedPaths', () => {
  test('are the admin, the sign-in path and the other auth pages, never a site page', () => {
    expect(framedPaths('/sign-in')).toEqual([
      '/_cwa/**',
      '/sign-in',
      '/forgot-password',
      '/reset-password/**',
      '/verify-email/**',
      '/confirm-new-email/**',
    ])
  })
})

describe('frameAncestorRouteRules', () => {
  test('refuses framing by another site on every framed path, and on nothing else', () => {
    expect(rulesFor({ '/blog/**': { robots: true } }, '/sign-in')).toEqual({
      '/blog/**': { robots: true },
      '/_cwa/**': { headers: refused },
      '/sign-in': { headers: refused },
      '/forgot-password': { headers: refused },
      '/reset-password/**': { headers: refused },
      '/verify-email/**': { headers: refused },
      '/confirm-new-email/**': { headers: refused },
    })
  })

  test('keeps an app\'s other rule keys and headers for the same path', () => {
    const rules = rulesFor({ '/login': { appMiddleware: { 'cwa-login': false }, headers: { 'Referrer-Policy': 'no-referrer' } } })

    expect(rules['/login']).toEqual({ appMiddleware: { 'cwa-login': false }, headers: { 'Referrer-Policy': 'no-referrer', ...refused } })
  })

  test('leaves a header the app sets for the same path to the app, whatever its case', () => {
    const rules = rulesFor({ '/login': { headers: { 'x-frame-options': 'DENY' } } })

    expect(rules['/login']).toEqual({ headers: { 'x-frame-options': 'DENY', 'Content-Security-Policy': refused['Content-Security-Policy'] } })
  })

  test('never adds frame-ancestors to the policy an app sets for the same path', () => {
    const policy = 'default-src \'self\''
    const rules = rulesFor({ '/login': { headers: { 'Content-Security-Policy': policy } } })

    expect(rules['/login']).toEqual({ headers: { 'Content-Security-Policy': policy, 'X-Frame-Options': 'SAMEORIGIN' } })
  })

  test('never replaces a full policy an app sets for every page with frame-ancestors alone', () => {
    const policy = 'default-src \'self\'; frame-ancestors \'none\''
    const rules = rulesFor({ '/**': { headers: { 'content-security-policy': policy } } })

    expect(rules['/**']).toEqual({ headers: { 'content-security-policy': policy } })
    expect(rules['/_cwa/**']).toEqual({ headers: { 'X-Frame-Options': 'SAMEORIGIN' } })
    expect(rules['/login']).toEqual({ headers: { 'X-Frame-Options': 'SAMEORIGIN' } })
  })

  test('leaves a header to the app when its rule for a page inside a framed path sets it', () => {
    const rules = rulesFor({ '/_cwa/settings': { headers: { 'Content-Security-Policy': 'frame-ancestors https://partner.example' } } })

    expect(rules['/_cwa/**']).toEqual({ headers: { 'X-Frame-Options': 'SAMEORIGIN' } })
    expect(rules['/login']).toEqual({ headers: refused })
  })

  test('leaves a header to the app when its rule covers a framed path through a wildcard', () => {
    const rules = rulesFor({ '/reset-password/*/**': { headers: { 'Content-Security-Policy': 'frame-ancestors \'none\'' } } })

    expect(rules['/reset-password/**']).toEqual({ headers: { 'X-Frame-Options': 'SAMEORIGIN' } })
    expect(rules['/verify-email/**']).toEqual({ headers: refused })
  })

  test('leaves a header to the app when its rule covers a framed path through a parameter', () => {
    const rules = rulesFor({ '/:lang/**': { headers: { 'Content-Security-Policy': 'default-src \'self\'' } } })

    expect(rules['/login']).toEqual({ headers: { 'X-Frame-Options': 'SAMEORIGIN' } })
  })

  test('still refuses framing when an app sets the header only on paths that never meet a framed one', () => {
    const rules = rulesFor({
      '/embed/**': { headers: { 'Content-Security-Policy': 'frame-ancestors *' } },
      '/_cwa-like': { headers: { 'X-Frame-Options': 'ALLOW' } },
      '/login/help': { headers: { 'X-Frame-Options': 'ALLOW' } },
    })

    expect(rules['/_cwa/**']).toEqual({ headers: refused })
    expect(rules['/login']).toEqual({ headers: refused })
  })

  test('adds nothing when the app sets both headers for every page', () => {
    const appRules = { '/**': { headers: { 'Content-Security-Policy': 'default-src \'self\'', 'X-Frame-Options': 'DENY' } } }

    expect(rulesFor(appRules)).toEqual(appRules)
  })
})
