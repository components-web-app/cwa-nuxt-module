// The base URL for one API request, and whether the address it is sent to is on the API's own origin.
import { withBase } from 'ufo'
import { normaliseApiPathPrefix } from '../resources/resource-utils'

export function requestAddress(request: string | Request | URL): string {
  return typeof request === 'string' ? request : request instanceof URL ? request.href : request.url
}

export function apiRequestBaseUrl(baseURL: string, request: string): string {
  const base = new URL(baseURL)
  const prefix = normaliseApiPathPrefix(base.pathname)
  return prefix && (request === prefix || request.startsWith(`${prefix}/`)) ? base.origin : baseURL
}

export function sentToOrigin(request: string, baseURL: string, origin: string): boolean {
  try {
    return new URL(withBase(request, baseURL)).origin === origin
  }
  catch {
    return false
  }
}
