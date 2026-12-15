// Tells whether a response clears a cookie the request sent.
import type { Cookie } from 'set-cookie-parser'

function isCleared(cookie: Cookie, now: number) {
  return (cookie.maxAge !== undefined && cookie.maxAge <= 0) || (!!cookie.expires && cookie.expires.getTime() <= now)
}

export function clearsSentCookie(setCookies: Cookie[], cookieHeader: string | undefined, now = Date.now()) {
  if (!cookieHeader) {
    return false
  }
  const sent = new Set(cookieHeader.split(';').map(part => part.split('=')[0]!.trim()).filter(Boolean))
  return setCookies.some(cookie => sent.has(cookie.name) && isCleared(cookie, now))
}
