import { describe, expect, test } from 'vitest'
import { parse } from 'set-cookie-parser'
import { clearsSentCookie } from './cleared-cookies'

const NOW = Date.parse('2026-12-09T12:00:00Z')

describe('clearsSentCookie', () => {
  test.each([
    ['Max-Age=0', 'api_components=; Path=/; Max-Age=0'],
    ['an expiry in the past', 'api_components=x.x.x; Path=/; Expires=Thu, 01 Jan 1970 00:00:01 GMT'],
  ])('a response clearing a cookie the request carried, by %s, clears it', (_, header) => {
    expect(clearsSentCookie(parse([header]), 'cwa_auth=1; api_components=jwt', NOW)).toBe(true)
  })

  test('clearing a cookie the request never carried clears nothing, so the page after the one redirect never redirects again', () => {
    expect(clearsSentCookie(parse(['api_components=; Path=/; Max-Age=0']), 'cwa_auth=1', NOW)).toBe(false)
    expect(clearsSentCookie(parse(['api_components=; Path=/; Max-Age=0']), undefined, NOW)).toBe(false)
  })

  test('setting a cookie the request carried to a new live value is not clearing it, so a refreshed cookie never loops', () => {
    expect(clearsSentCookie(parse(['api_components=new; Path=/; Max-Age=3600']), 'api_components=old', NOW)).toBe(false)
    expect(clearsSentCookie(parse(['api_components=new; Path=/; Expires=Thu, 10 Dec 2026 00:00:00 GMT']), 'api_components=old', NOW)).toBe(false)
  })

  test('a cookie whose name only starts the same is not the one sent', () => {
    expect(clearsSentCookie(parse(['api=; Max-Age=0']), 'api_components=jwt', NOW)).toBe(false)
  })
})
