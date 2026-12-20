// The security log's filters: reading them from the query, shortcuts, and the query changes that narrow or hide.
import type { LocationQuery } from 'vue-router'
import { AUDIT_FIELDS, auditFieldValues, hiddenField } from '#cwa/api/reports/audit-log'
import type { AuditEvent, AuditField, AuditLogFilterName, AuditLogFilters, HiddenAuditField } from '#cwa/api/reports/audit-log'
import { LOG_PERIODS, periodStart } from '#cwa/admin/settings/audit-log-lines'
import { queryValue, queryValues } from '#cwa/admin/settings/query-filtered-list'

export type SecurityLogFilters = AuditLogFilters & { period?: string }
export type SecurityLogPatch = { [K in AuditField | HiddenAuditField]?: string[] }

export const FILTER_KEYS = [...AUDIT_FIELDS, ...AUDIT_FIELDS.map(hiddenField), 'q', 'from', 'to', 'period', 'after', 'before'] as const

export const NO_DATES = { period: undefined, from: undefined, to: undefined, after: undefined, before: undefined }

const FILTER_NAMES: Record<AuditLogFilterName, string> = {
  actor: 'Person',
  event: 'Event',
  outcome: 'Result',
  source: 'Done through',
  target: 'Item',
  clientAddress: 'IP address',
  userAgent: 'Browser',
  q: 'Search',
  dates: 'Dates',
  page: 'Page',
}
export function refusedFilterWords(filter?: AuditLogFilterName) {
  return filter ? `The API refused the ${FILTER_NAMES[filter]} filter. Change it, or clear the filters.` : 'The API refused these filters. Change them, or clear the filters.'
}

export interface SecurityLogShortcut {
  label: string
  event: AuditEvent[]
  outcome?: string[]
}

export const SHORTCUTS: SecurityLogShortcut[] = [
  { label: 'Failed sign-ins', event: ['sign_in'], outcome: ['failure'] },
  { label: 'Changes to users', event: ['user_created', 'username_changed', 'user_enabled', 'user_disabled', 'user_deleted', 'user_forgotten', 'user_roles_changed'] },
  { label: 'Two-factor', event: ['two_factor_enabled', 'two_factor_disabled', 'two_factor_reset', 'two_factor_locked', 'step_up'] },
  { label: 'Assistants', event: ['assistant_connected', 'assistant_live_changes_enabled', 'assistant_live_changes_disabled', 'assistant_disconnected'] },
  { label: 'Refused access', event: ['access_denied'] },
]

function instant(value: string | undefined) {
  const date = new Date(value ?? '')
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

export function filtersFromQuery(query: LocationQuery): SecurityLogFilters {
  const fields: AuditLogFilters = {}
  for (const field of AUDIT_FIELDS) {
    fields[field] = auditFieldValues(field, queryValues(query, field))
    fields[hiddenField(field)] = auditFieldValues(field, queryValues(query, hiddenField(field)))
  }
  return {
    ...fields,
    q: queryValue(query, 'q'),
    from: queryValue(query, 'from'),
    to: queryValue(query, 'to'),
    period: LOG_PERIODS.find(({ value }) => value === queryValue(query, 'period'))?.value,
    after: instant(queryValue(query, 'after')),
    before: instant(queryValue(query, 'before')),
    upTo: queryValue(query, 'upTo'),
  }
}

export function apiFilters({ period, ...filters }: SecurityLogFilters): AuditLogFilters {
  return { ...filters, after: filters.after ?? periodStart(period) }
}

function without(values: string[] | undefined, value: string) {
  return (values ?? []).filter(other => other !== value)
}

export function onlyValue(filters: SecurityLogFilters, field: AuditField, value: string): SecurityLogPatch {
  return { [field]: [value], [hiddenField(field)]: without(filters[hiddenField(field)], value) }
}

export function hideValue(filters: SecurityLogFilters, field: AuditField, value: string): SecurityLogPatch {
  return { [field]: without(filters[field], value), [hiddenField(field)]: [...without(filters[hiddenField(field)], value), value] }
}

export function toggleValue(filters: SecurityLogFilters, field: AuditField, value: string): SecurityLogPatch {
  return filters[field]?.includes(value)
    ? { [field]: without(filters[field], value) }
    : { [field]: [...filters[field] ?? [], value], [hiddenField(field)]: without(filters[hiddenField(field)], value) }
}

export function showValue(filters: SecurityLogFilters, field: AuditField, value: string): SecurityLogPatch {
  return { [hiddenField(field)]: without(filters[hiddenField(field)], value) }
}

function sameValues(one: string[] = [], other: string[] = []) {
  return one.length === other.length && one.every(value => other.includes(value))
}

export function activeShortcut(filters: SecurityLogFilters): SecurityLogShortcut | undefined {
  return SHORTCUTS.find(({ event, outcome }) => sameValues(filters.event, event) && sameValues(filters.outcome, outcome))
}
