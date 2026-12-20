// Turns security log entries into lines: days, folded repeats, periods and the raw text of each entry.
import type { AuditLogBucket, AuditLogEntry } from '#cwa/api/reports/audit-log'
import { entryResult } from '#cwa/admin/settings/audit-log-values'
import { groupByDay } from '#cwa/admin/settings/log-days'
import { formatLongDay, formatTime } from '#cwa/resources/date-time-input'

const FOLD_WITHIN = 10 * 60_000
const AROUND = 15 * 60_000
const HOUR = 60 * 60_000

export const LOG_PERIODS = [
  { value: '24h', label: '24 hours', length: 24 * HOUR },
  { value: '7d', label: '7 days', length: 7 * 24 * HOUR },
  { value: '30d', label: '30 days', length: 30 * 24 * HOUR },
]

export interface AuditLogLine {
  key: string
  entries: [AuditLogEntry, ...AuditLogEntry[]]
}

export interface AuditLogDay {
  label: string
  lines: AuditLogLine[]
}

function time(entry: AuditLogEntry) {
  return new Date(entry.createdAt).getTime()
}

function sameFailure(one: AuditLogEntry, other: AuditLogEntry) {
  const told = ({ id: _id, createdAt: _createdAt, ...rest }: AuditLogEntry) => JSON.stringify(rest)
  return entryResult(one) === 'failure' && told(one) === told(other) && Math.abs(time(one) - time(other)) <= FOLD_WITHIN
}

export function auditLogDays(entries: AuditLogEntry[], { fold = true }: { fold?: boolean } = {}): AuditLogDay[] {
  return groupByDay(entries, entry => entry.createdAt).map(({ label, entries }) => {
    const lines: AuditLogLine[] = []
    for (const entry of entries) {
      const last = lines.at(-1)
      if (fold && last && sameFailure(last.entries.at(-1)!, entry)) {
        last.entries.push(entry)
      }
      else {
        lines.push({ key: entry.id, entries: [entry] })
      }
    }
    return { label, lines }
  })
}

export function periodStart(period: string | undefined, now = Date.now()): string | undefined {
  const found = LOG_PERIODS.find(({ value }) => value === period)
  return found && new Date(now - found.length).toISOString()
}

export function aroundEntry(entry: AuditLogEntry): { after: string, before: string } {
  return { after: new Date(time(entry) - AROUND).toISOString(), before: new Date(time(entry) + AROUND).toISOString() }
}

export function betweenWords(after: string, before: string): string {
  const [from, to] = [formatLongDay(after), formatLongDay(before)]
  return `${from}, ${formatTime(after)} to ${from === to ? '' : `${to}, `}${formatTime(before)}`
}

export function bucketRange(buckets: AuditLogBucket[], index: number): { after: string, before: string } {
  const { from, to } = buckets[index]!
  const end = new Date(to).getTime() - (index < buckets.length - 1 ? 1 : 0)
  return { after: new Date(from).toISOString(), before: new Date(end).toISOString() }
}

function rawValue(value: string) {
  return /^[\w.:/@+-]+$/.test(value)
    ? value
    : JSON.stringify(value).replace(/[\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

export function rawLine(entry: AuditLogEntry): string {
  const { actor, assistant, target, impersonatedBy } = entry
  const values: [string, string | null | undefined][] = [
    ['outcome', entry.outcome],
    ['reason', entry.reason],
    ['source', entry.source],
    ['actor', actor && (actor.username ?? actor['@id'])],
    ['assistant', assistant && (assistant.name ?? assistant.id)],
    ['impersonatedBy', impersonatedBy && (impersonatedBy.label ?? impersonatedBy['@id'])],
    ['target', target && (target['@id'] ?? target.type)],
    ['targetLabel', target?.label],
    ['clientAddress', entry.clientAddress],
    ['userAgent', entry.userAgent],
    ['attemptFingerprint', entry.attemptFingerprint],
  ]
  return [rawValue(entry.createdAt), rawValue(entry.event), ...values.flatMap(([name, value]) => value ? [`${name}=${rawValue(value)}`] : [])].join(' ')
}
