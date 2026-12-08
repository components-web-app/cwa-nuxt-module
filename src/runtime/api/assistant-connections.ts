import type Cwa from '#cwa/cwa'

export interface AssistantAuthorizationRequest {
  id: string
  status: 'pending'
  clientName: string
  clientHost: string | null
  redirectHost: string
  permissions: string[]
  expiresAt: string
  csrfToken: string
}

export interface AssistantHostNotAllowed {
  id: string
  status: 'host_not_allowed'
  redirectHost: string
}

export interface AssistantAllowedHost {
  '@id': string | null
  'host': string
  'builtIn': boolean
}

export interface AssistantConnection {
  '@id': string
  'clientName': string
  'clientHost': string | null
  'redirectHost': string
  'permissions': string[]
  'createdAt': string
  'lastUsedAt': string | null
}

export interface AssistantConnections {
  endpoint: string
  csrfToken: string
  connections: AssistantConnection[]
  allowedHosts: AssistantAllowedHost[]
}

type AssistantApi = Pick<Cwa, 'cwaFetch'>

const TIMEOUT = 10000
const LOOPBACK_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]']

function requestPath(id: string) {
  return `/_/assistant_authorization_requests/${encodeURIComponent(id)}`
}

export function assistantRequestId(value: unknown) {
  return typeof value === 'string' && /^[\w-]+$/.test(value) ? value : undefined
}

export async function readAssistantRequest($cwa: AssistantApi, id: string) {
  const request = await $cwa.cwaFetch.fetch<AssistantAuthorizationRequest | AssistantHostNotAllowed>(requestPath(id), { timeout: TIMEOUT, cache: 'no-store' })
  const isPending = request?.status === 'pending' && !!request.csrfToken && Array.isArray(request.permissions)
  if (!request?.redirectHost || !(isPending || request.status === 'host_not_allowed')) {
    throw new Error('The API did not answer with an assistant authorization request')
  }
  return request
}

export async function decideAssistantRequest($cwa: AssistantApi, id: string, decision: { approved: boolean, csrfToken: string }) {
  const answer = await $cwa.cwaFetch.fetch<{ redirectUrl?: unknown }>(`${requestPath(id)}/decision`, { method: 'POST', body: decision, retry: 0, timeout: TIMEOUT })
  return answer?.redirectUrl
}

export async function readAssistantConnections($cwa: AssistantApi) {
  const answer = await $cwa.cwaFetch.fetch<AssistantConnections>('/_/assistant_connections', { timeout: TIMEOUT })
  if (!answer?.endpoint || !Array.isArray(answer.connections) || !Array.isArray(answer.allowedHosts)) {
    throw new Error('The API did not answer with assistant connections')
  }
  return answer
}

export async function disconnectAssistant($cwa: AssistantApi, connection: AssistantConnection) {
  await $cwa.cwaFetch.fetch(connection['@id'], { method: 'DELETE', timeout: TIMEOUT })
}

export async function addAllowedHost($cwa: AssistantApi, added: { host: string, csrfToken: string }) {
  return await $cwa.cwaFetch.fetch<AssistantAllowedHost>('/_/assistant_allowed_hosts', { method: 'POST', body: added, retry: 0, timeout: TIMEOUT })
}

export async function removeAllowedHost($cwa: AssistantApi, iri: string) {
  await $cwa.cwaFetch.fetch(iri, { method: 'DELETE', timeout: TIMEOUT })
}

export function isConnectedAt({ redirectHost }: AssistantConnection, host: string) {
  return redirectHost === host || redirectHost.replace(/:\d+$/, '') === host
}

function parseUrl(value: unknown) {
  try {
    return typeof value === 'string' ? new URL(value) : undefined
  }
  catch {
    return undefined
  }
}

export function isAppOnThisComputer(redirectHost: string) {
  const url = parseUrl(`http://${redirectHost}`)
  return !!url && LOOPBACK_HOSTNAMES.includes(url.hostname)
}

export function assistantRedirectTarget(redirectUrl: unknown, redirectHost: string) {
  const url = parseUrl(redirectUrl)
  if (!url || url.host !== redirectHost || url.username || url.password || url.hash) {
    return undefined
  }
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTNAMES.includes(url.hostname))
  return secure ? url.href : undefined
}
