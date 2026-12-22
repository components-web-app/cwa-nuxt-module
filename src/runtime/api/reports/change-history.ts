// Reads change history, previews and restores a version, and words the refusals.
import type { FetchError } from 'ofetch'
import type Cwa from '#cwa/cwa'
import { dayEndInstant, dayStartInstant } from '#cwa/resources/date-time-input'

export const CHANGE_KINDS = ['create', 'update', 'publish', 'schedule', 'move', 'reorder', 'restore', 'delete', 'bin', 'unbin'] as const

export type ChangeKind = typeof CHANGE_KINDS[number]

export type VersionSide = 'after' | 'before'

export interface ChangeHistoryEntry {
  '@id': string
  'id': string
  'resource': string
  'resourceType': string
  'kind': ChangeKind
  'label': string | null
  'user': { '@id': string | null, 'username': string | null } | null
  'agent': { id: string, name: string | null } | null
  'changeCount': number
  'createdAt': string
  'modifiedAt': string
  'before': Record<string, unknown> | null
  'after': Record<string, unknown> | null
  'restoredFrom': { id: string, createdAt: string, version?: VersionSide } | null
  'canRestore': boolean
}

export interface ChangeHistoryPage {
  totalItems: number
  itemsPerPage: number
  page: number
  entries: ChangeHistoryEntry[]
}

export type ChangeHistoryVersion = Omit<ChangeHistoryEntry, 'before' | 'after'>

export interface ChangeHistoryVersions extends Omit<ChangeHistoryPage, 'entries'> {
  maxAgeDays?: number
  entries: ChangeHistoryVersion[]
}

export interface ChangeHistoryFilters {
  q?: string
  kind?: string
  from?: string
  to?: string
  user?: string
  resource?: string
  page?: number
}

export interface RestoredField {
  now: unknown
  restored: unknown
  restorable?: false
  reason?: 'omitted' | 'removed' | 'not_kept'
}

export interface FilesNotRestored {
  restorable: false
  reason: 'not_kept'
  fields: string[]
}

export interface RestorePreview {
  changes: Record<string, RestoredField>
  result: 'draft' | 'live'
  files?: FilesNotRestored
}

export interface RestoreResult {
  result: 'draft' | 'live'
  entry: ChangeHistoryEntry | null
  resource: unknown
  files?: FilesNotRestored
}

export type RestoreRefusal
  = | { kind: 'gone' }
    | { kind: 'place-gone' }
    | { kind: 'race' }
    | { kind: 'address-reused' }
    | { kind: 'in-trash' }
    | { kind: 'conflict', detail?: string }
    | { kind: 'not-restorable' }
    | { kind: 'nothing-before' }
    | { kind: 'before-refused' }
    | { kind: 'refused', detail?: string }
    | { kind: 'unreachable' }

type HistoryApi = Pick<Cwa, 'cwaFetch'>

const PATH = '/_/change_history_entries'
const TIMEOUT = 15000
const CONFLICTS: Record<string, RestoreRefusal> = {
  gone: { kind: 'gone' },
  group_gone: { kind: 'place-gone' },
  changed: { kind: 'race' },
  address_reused: { kind: 'address-reused' },
  binned: { kind: 'in-trash' },
}

export function isChangeKind(value: unknown): value is ChangeKind {
  return CHANGE_KINDS.includes(value as ChangeKind)
}

export function changeHistoryQuery(filters: ChangeHistoryFilters) {
  const query: Record<string, string> = {}
  const q = filters.q?.trim()
  q && (query.q = q)
  isChangeKind(filters.kind) && (query.kind = filters.kind)
  const after = dayStartInstant(filters.from)
  const before = dayEndInstant(filters.to)
  after && (query['createdAt[after]'] = after)
  before && (query['createdAt[before]'] = before)
  filters.user && (query.user = filters.user)
  filters.resource && (query.resource = filters.resource)
  filters.page && filters.page > 1 && (query.page = String(Math.floor(filters.page)))
  return query
}

async function readPage<T extends ChangeHistoryVersions>($cwa: HistoryApi, query: Record<string, string>) {
  const answer = await $cwa.cwaFetch.fetch<T>(PATH, { query, timeout: TIMEOUT, cache: 'no-store' })
  if (!answer || !Array.isArray(answer.entries) || typeof answer.totalItems !== 'number') {
    throw new Error('The API did not answer with the change history')
  }
  return answer
}

export function readChangeHistory($cwa: HistoryApi, filters: ChangeHistoryFilters) {
  return readPage<ChangeHistoryPage>($cwa, changeHistoryQuery(filters))
}

export function readVersions($cwa: HistoryApi, resource: string, page: number, kind?: ChangeKind) {
  return readPage<ChangeHistoryVersions>($cwa, { ...changeHistoryQuery({ resource, page, kind }), values: 'false' })
}

export async function readVersion($cwa: HistoryApi, entry: Pick<ChangeHistoryEntry, '@id'>) {
  return await $cwa.cwaFetch.fetch<ChangeHistoryEntry>(entry['@id'], { timeout: TIMEOUT, cache: 'no-store' })
}

function versionQuery(version: VersionSide) {
  return version === 'before' ? { version } : undefined
}

export async function previewRestore($cwa: HistoryApi, entry: Pick<ChangeHistoryEntry, '@id'>, version: VersionSide = 'after') {
  const answer = await $cwa.cwaFetch.fetch<RestorePreview>(`${entry['@id']}/restore`, { query: versionQuery(version), timeout: TIMEOUT, cache: 'no-store' })
  if (!answer || typeof answer.changes !== 'object' || Array.isArray(answer.changes) || !['draft', 'live'].includes(answer.result)) {
    throw new Error('The API did not answer with what restoring would change')
  }
  return answer
}

export async function restoreVersion($cwa: HistoryApi, entry: Pick<ChangeHistoryEntry, '@id'>, version: VersionSide = 'after') {
  return await $cwa.cwaFetch.fetch<RestoreResult>(`${entry['@id']}/restore`, { method: 'POST', query: versionQuery(version), body: {}, retry: 0, timeout: TIMEOUT, withoutWriteHeaders: true })
}

export function restoreRefusal(error: unknown, version: VersionSide = 'after'): RestoreRefusal {
  const { statusCode, data } = (error ?? {}) as FetchError
  const detail = typeof data?.detail === 'string' && data.detail ? data.detail : undefined
  if (statusCode === 409) {
    const reason = typeof data?.reason === 'string' ? data.reason : undefined
    return (reason && Object.hasOwn(CONFLICTS, reason) && CONFLICTS[reason]) || { kind: 'conflict', detail }
  }
  if (statusCode === 422) {
    return { kind: version === 'before' ? 'nothing-before' : 'not-restorable' }
  }
  if (statusCode === 400 && version === 'before') {
    return { kind: 'before-refused' }
  }
  return statusCode ? { kind: 'refused', detail } : { kind: 'unreachable' }
}
