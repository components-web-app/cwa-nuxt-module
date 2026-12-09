import type { FetchError } from 'ofetch'
import type Cwa from '#cwa/cwa'
import type { CwaConfirmFactor, CwaConfirmTwoFactor } from '#cwa/composables/cwa-confirm'
import { formatWait, retryAfterSeconds } from './retry-after'
import { stepUpRefusal } from './two-factor'

export interface AssistantAuthorizationRequest {
  id: string
  status: 'pending'
  clientName: string
  clientHost: string | null
  redirectHost: string
  redirectUri: string
  permissions: string[]
  liveChangesOffered: boolean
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
  'redirectUri': string
  'permissions': string[]
  'liveChanges': boolean
  'createdAt': string
  'lastUsedAt': string | null
}

export interface AssistantConnections {
  endpoint: string
  csrfToken: string
  liveChangesOffered: boolean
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

export interface AssistantDecision {
  approved: boolean
  csrfToken: string
  liveChanges?: true
  password?: string
  twoFactorCode?: CwaConfirmFactor
}

export type LiveChangesRefusal = { password: string } | { twoFactor: CwaConfirmTwoFactor } | { unavailable: true } | { cannotPublish: true }

export const LIVE_CHANGES_PERMISSION = 'content:live'

export function liveChangesConfirm(assistant: string) {
  return {
    title: `Let ${assistant} make live changes?`,
    lines: [
      { text: 'Visitors see what it changes straight away. It can publish, schedule, make hidden pages live, move, reorder and add components on live pages, and edit components that have no draft.' },
      { text: 'It can never delete anything.' },
      { text: 'Only turn this on for an assistant you trust.', emphasis: 'strong' as const },
    ],
    keep: 'Keep it off',
    go: 'Turn on live changes',
    tone: 'danger' as const,
  }
}

export async function decideAssistantRequest($cwa: AssistantApi, id: string, decision: AssistantDecision) {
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

export async function setAssistantLiveChanges($cwa: AssistantApi, connection: AssistantConnection, change: { csrfToken: string, liveChanges: boolean, password?: string, twoFactorCode?: CwaConfirmFactor }) {
  const answer = await $cwa.cwaFetch.fetch<AssistantConnection>(connection['@id'], { method: 'PATCH', body: change, retry: 0, timeout: TIMEOUT })
  if (answer?.['@id'] !== connection['@id'] || typeof answer.liveChanges !== 'boolean' || !Array.isArray(answer.permissions)) {
    throw new Error('The API did not answer with the assistant connection')
  }
  return answer
}

export function liveChangesRefusal(error: unknown): LiveChangesRefusal | undefined {
  const { statusCode, data } = error as FetchError
  const stepUp = stepUpRefusal(error)
  if (stepUp?.twoFactor) {
    return { twoFactor: stepUp.twoFactor }
  }
  if (statusCode === 429) {
    const seconds = retryAfterSeconds(error as FetchError)
    return { password: seconds ? `Too many password attempts. Try again in ${formatWait(seconds)}.` : 'Too many password attempts. Try again later.' }
  }
  if (statusCode === 403 && data?.reason === 'cannot_publish') {
    return { cannotPublish: true }
  }
  if (statusCode !== 422 || !Array.isArray(data?.violations)) {
    return undefined
  }
  const violations: { propertyPath?: unknown, message?: unknown }[] = data.violations.filter(Boolean)
  const password = violations.find(({ propertyPath }) => propertyPath === 'password')
  if (password) {
    return { password: typeof password.message === 'string' && password.message ? password.message : 'Enter your current password.' }
  }
  return violations.some(({ propertyPath }) => propertyPath === 'liveChanges') ? { unavailable: true } : undefined
}

export async function addAllowedHost($cwa: AssistantApi, added: { host: string, csrfToken: string }) {
  return await $cwa.cwaFetch.fetch<AssistantAllowedHost>('/_/assistant_allowed_hosts', { method: 'POST', body: added, retry: 0, timeout: TIMEOUT })
}

export async function removeAllowedHost($cwa: AssistantApi, iri: string) {
  await $cwa.cwaFetch.fetch(iri, { method: 'DELETE', timeout: TIMEOUT })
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
