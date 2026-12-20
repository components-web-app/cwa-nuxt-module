// Reads the security log with its filters and words its refusals.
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
  'personal_data_exported', 'user_forgotten',
  'impersonation_started', 'impersonation_ended',
  'access_denied',
] as const

export type AuditEvent = typeof AUDIT_EVENTS[number]

export const AUDIT_OUTCOMES = ['success', 'failure'] as const

export type AuditOutcome = typeof AUDIT_OUTCOMES[number]

export type AuditSource = 'console' | 'anonymous' | 'user' | 'assistant'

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

export interface AuditLogFilters {
  actor?: string
  event?: string
  target?: string
  outcome?: string
  from?: string
  to?: string
  after?: string
  before?: string
  page?: number
}

export type AuditLogFilterName = 'actor' | 'event' | 'target' | 'outcome' | 'dates' | 'page'

export type AuditLogRefusal
  = | { kind: 'signed-out' }
    | { kind: 'forbidden' }
    | { kind: 'bad-filter', filter?: AuditLogFilterName }
    | { kind: 'failed', status?: number }

type AuditLogApi = Pick<Cwa, 'cwaFetch'>

const PATH = '/_/audit_log_entries'
const TIMEOUT = 15000
const NAMED_FILTERS: [RegExp, AuditLogFilterName][] = [
  [/^createdAt\b/, 'dates'],
  [/^actor\b/, 'actor'],
  [/^event\b/, 'event'],
  [/^target\b/, 'target'],
  [/^outcome\b/, 'outcome'],
  [/^page\b/, 'page'],
]

export function isAuditEvent(value: unknown): value is AuditEvent {
  return AUDIT_EVENTS.includes(value as AuditEvent)
}

export function isAuditOutcome(value: unknown): value is AuditOutcome {
  return AUDIT_OUTCOMES.includes(value as AuditOutcome)
}

export function auditLogQuery(filters: AuditLogFilters) {
  const query: Record<string, string> = {}
  filters.actor && (query.actor = filters.actor)
  isAuditEvent(filters.event) && (query.event = filters.event)
  filters.target && (query.target = filters.target)
  isAuditOutcome(filters.outcome) && (query.outcome = filters.outcome)
  const after = filters.after ?? dayStartInstant(filters.from)
  const before = filters.before ?? dayEndInstant(filters.to)
  after && (query['createdAt[after]'] = after)
  before && (query['createdAt[before]'] = before)
  filters.page && filters.page > 1 && (query.page = String(Math.floor(filters.page)))
  return query
}

export async function readAuditLog($cwa: AuditLogApi, filters: AuditLogFilters) {
  const answer = await $cwa.cwaFetch.fetch<AuditLogPage>(PATH, { query: auditLogQuery(filters), timeout: TIMEOUT, cache: 'no-store' })
  if (!answer || !Array.isArray(answer.entries) || typeof answer.totalItems !== 'number') {
    throw new Error('The API did not answer with the security log')
  }
  return answer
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
