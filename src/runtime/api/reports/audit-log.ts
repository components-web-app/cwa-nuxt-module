// Reads the security log and its counts with their filters, and words their refusals.
import type { FetchError } from 'ofetch'
import type Cwa from '#cwa/cwa'
import { dayEndInstant, dayStartInstant } from '#cwa/resources/date-time-input'

export const AUDIT_EVENTS = [
  'sign_in', 'sign_out', 'sign_out_everywhere', 'session_refresh',
  'password_changed', 'password_reset_requested', 'password_reset_completed', 'email_address_change_requested', 'email_address_changed',
  'username_changed', 'user_created', 'user_enabled', 'user_disabled', 'user_deleted', 'user_roles_changed',
  'two_factor_enabled', 'two_factor_disabled', 'two_factor_reset', 'two_factor_locked', 'step_up',
  'assistant_connected', 'assistant_live_changes_enabled', 'assistant_live_changes_disabled', 'assistant_disconnected',
  'site_setting_changed',
  'sso_linked', 'sso_unlinked',
  'personal_data_exported', 'user_forgotten', 'audit_log_exported',
  'impersonation_started', 'impersonation_ended',
  'access_denied',
] as const

export type AuditEvent = typeof AUDIT_EVENTS[number]

export const AUDIT_OUTCOMES = ['success', 'failure'] as const

export type AuditOutcome = typeof AUDIT_OUTCOMES[number]

export const AUDIT_SOURCES = ['user', 'anonymous', 'assistant', 'console'] as const

export type AuditSource = typeof AUDIT_SOURCES[number]

export const AUDIT_FIELDS = ['event', 'outcome', 'source', 'actor', 'target', 'clientAddress', 'userAgent'] as const

export type AuditField = typeof AUDIT_FIELDS[number]

export type HiddenAuditField = `hide${Capitalize<AuditField>}`

export const MOST_VALUES = 20

export interface AuditLogEntry {
  id: string
  createdAt: string
  event: string
  outcome: string
  reason: string | null
  source?: AuditSource | string | null
  actor: { '@id': string | null, 'username': string | null } | null
  assistant: { id: string | null, name: string | null } | null
  target: { '@id': string | null, 'type': string | null, 'label'?: string | null } | null
  clientAddress: string | null
  userAgent: string | null
  attemptFingerprint: string | null
  impersonatedBy?: { '@id': string | null, 'label': string | null } | null
}

export interface AuditLogPage {
  totalItems: number
  itemsPerPage: number
  page: number
  entries: AuditLogEntry[]
}

export interface AuditLogValue {
  value: string | null
  count: number
  label?: string | null
}

export interface AuditLogBucket {
  from: string
  to: string
  success: number
  failure: number
  timedOut: number
}

export interface AuditLogCounts {
  totalItems: number
  failures: number
  timedOut: number
  from: string | null
  to: string | null
  buckets: AuditLogBucket[]
  values: Record<'event' | 'outcome' | 'source' | 'clientAddress' | 'actor', AuditLogValue[]>
}

export type AuditLogFilters = Partial<Record<AuditField | HiddenAuditField, string[]>> & {
  q?: string
  from?: string
  to?: string
  after?: string
  before?: string
  page?: number
  upTo?: string
  newerThan?: string
}

export type AuditLogFilterName = AuditField | 'q' | 'dates' | 'page'

export type AuditLogRefusal
  = | { kind: 'signed-out' }
    | { kind: 'forbidden' }
    | { kind: 'bad-filter', filter?: AuditLogFilterName }
    | { kind: 'failed', status?: number }

type AuditLogApi = Pick<Cwa, 'cwaFetch'>

export const AUDIT_LOG_PATH = '/_/audit_log_entries'
const TIMEOUT = 15000
const NAMED_FILTERS: [RegExp, AuditLogFilterName][] = [
  [/^createdAt\b/, 'dates'],
  [/^page\b/, 'page'],
  [/^q\b/, 'q'],
  ...AUDIT_FIELDS.map((field): [RegExp, AuditLogFilterName] => [new RegExp(`^(?:not\\[)?${field}\\b`), field]),
]
const KNOWN: Partial<Record<AuditField, readonly string[]>> = { event: AUDIT_EVENTS, outcome: AUDIT_OUTCOMES, source: AUDIT_SOURCES }

export function hiddenField(field: AuditField) {
  return `hide${field.charAt(0).toUpperCase()}${field.slice(1)}` as HiddenAuditField
}

export function auditFieldValues(field: AuditField, values: readonly string[] | undefined): string[] | undefined {
  const known = KNOWN[field]
  const taken = [...new Set(values)].filter(value => value && (!known || known.includes(value))).slice(-MOST_VALUES)
  return taken.length ? taken : undefined
}

export function auditLogQuery(filters: AuditLogFilters) {
  const query: Record<string, string | string[]> = {}
  for (const field of AUDIT_FIELDS) {
    for (const [name, values] of [[field, filters[field]], [`not[${field}]`, filters[hiddenField(field)]]] as const) {
      const taken = auditFieldValues(field, values)
      taken && (taken.length > 1 ? query[`${name}[]`] = taken : query[name] = taken[0]!)
    }
  }
  filters.q && (query.q = filters.q)
  const after = filters.after ?? dayStartInstant(filters.from)
  const before = filters.before ?? dayEndInstant(filters.to)
  after && (query['createdAt[after]'] = after)
  before && (query['createdAt[before]'] = before)
  filters.newerThan && (query.newerThan = filters.newerThan)
  filters.upTo && (query.upTo = filters.upTo)
  filters.page && filters.page > 1 && (query.page = String(Math.floor(filters.page)))
  return query
}

export async function readAuditLog($cwa: AuditLogApi, filters: AuditLogFilters, { background = false }: { background?: boolean } = {}) {
  const answer = await $cwa.cwaFetch.fetch<AuditLogPage>(AUDIT_LOG_PATH, { query: auditLogQuery(filters), timeout: TIMEOUT, cache: 'no-store', ...(background && { background, retry: 0 }) })
  if (!answer || !Array.isArray(answer.entries) || typeof answer.totalItems !== 'number') {
    throw new Error('The API did not answer with the security log')
  }
  return answer
}

export async function readAuditLogCounts($cwa: AuditLogApi, { page: _page, ...filters }: AuditLogFilters, buckets: number) {
  const answer = await $cwa.cwaFetch.fetch<AuditLogCounts>(`${AUDIT_LOG_PATH}/counts`, { query: { ...auditLogQuery(filters), buckets: String(buckets) }, timeout: TIMEOUT, cache: 'no-store' })
  if (!answer || !Array.isArray(answer.buckets) || !answer.values) {
    throw new Error('The API did not answer with the security log\'s counts')
  }
  return answer
}

export function isUnknownPlace(error: unknown) {
  const { statusCode, data } = (error ?? {}) as FetchError
  return statusCode === 400 && data?.parameter === 'upTo'
}

function namedFilter(text: unknown): AuditLogFilterName | undefined {
  const trimmed = typeof text === 'string' ? text.trim() : ''
  return NAMED_FILTERS.find(([pattern]) => pattern.test(trimmed))?.[1]
}

export function auditLogRefusal(error: unknown): AuditLogRefusal {
  const { statusCode, data } = (error ?? {}) as FetchError
  if (statusCode === 401) {
    return { kind: 'signed-out' }
  }
  if (statusCode === 403) {
    return { kind: 'forbidden' }
  }
  if (statusCode === 400) {
    const filter = namedFilter(data?.parameter) ?? namedFilter(data?.detail)
    return filter ? { kind: 'bad-filter', filter } : { kind: 'bad-filter' }
  }
  return statusCode ? { kind: 'failed', status: statusCode } : { kind: 'failed' }
}
