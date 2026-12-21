// The base URL for one API request: the API's origin when the path already starts with the API's path prefix.
import { normaliseApiPathPrefix } from '../resources/resource-utils'

export function apiRequestBaseUrl(baseURL: string, request: string): string {
  const base = new URL(baseURL)
  const prefix = normaliseApiPathPrefix(base.pathname)
  return prefix && (request === prefix || request.startsWith(`${prefix}/`)) ? base.origin : baseURL
}
