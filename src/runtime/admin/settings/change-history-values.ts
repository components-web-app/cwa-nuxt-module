// Words and display values for change history entries and their field changes.
import type { ChangeHistoryEntry, ChangeKind } from '#cwa/api/reports/change-history'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import { pageDataNames } from '#cwa/admin/pages/page-data-names'
import { capitalise } from '#cwa/utils/text'
import { resourcesConfig } from '#build/cwa-config'
import { assistantAuthor } from '#cwa/admin/settings/assistant-author'
import { humanise, isDeletedUser } from '#cwa/admin/settings/log-words'

export type HistoryValue
  = | { kind: 'empty' }
    | { kind: 'text', text: string, html?: true }
    | { kind: 'date', text: string, value: string }
    | { kind: 'iri', iri: string }
    | { kind: 'omitted', bytes?: number }
    | { kind: 'list', items: HistoryValue[] }
    | { kind: 'json', text: string }

export const KIND_WORDS: Record<ChangeKind, string> = {
  create: 'Created',
  update: 'Edited',
  publish: 'Published',
  schedule: 'Scheduled',
  move: 'Moved',
  reorder: 'Reordered',
  restore: 'Restored',
  delete: 'Deleted',
  bin: 'Moved to Trash',
  unbin: 'Restored from Trash',
}

const OMITTED = '@omitted'
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const IRI = /^\/[^\s<>"]+$/
const HTML = /<[a-z!/][^>]*>/i
const BLOCK_END = /<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/blockquote|\/pre|\/ul|\/ol)\b[^>]*>/gi

export function htmlText(html: string): string {
  const parsed = new DOMParser().parseFromString(html.replace(BLOCK_END, '$&\n'), 'text/html')
  return (parsed.body.textContent ?? '')
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

function isOmitted(value: object): value is Record<typeof OMITTED, { bytes?: unknown }> {
  const keys = Object.keys(value)
  return keys.length === 1 && keys[0] === OMITTED
}

export function describeHistoryValue(value: unknown): HistoryValue {
  if (value === null || value === undefined || value === '') {
    return { kind: 'empty' }
  }
  if (typeof value === 'boolean') {
    return { kind: 'text', text: value ? 'On' : 'Off' }
  }
  if (typeof value === 'number') {
    return { kind: 'text', text: String(value) }
  }
  if (typeof value === 'string') {
    if (DATE_TIME.test(value) && formatDateTime(value)) {
      return { kind: 'date', text: formatDateTime(value), value }
    }
    if (IRI.test(value)) {
      return { kind: 'iri', iri: value }
    }
    return HTML.test(value) ? { kind: 'text', text: htmlText(value), html: true } : { kind: 'text', text: value }
  }
  if (Array.isArray(value)) {
    return { kind: 'list', items: value.map(describeHistoryValue) }
  }
  if (typeof value === 'object' && isOmitted(value)) {
    const bytes = value[OMITTED]?.bytes
    return { kind: 'omitted', bytes: typeof bytes === 'number' ? bytes : undefined }
  }
  return { kind: 'json', text: JSON.stringify(value, null, 2) }
}

export function fieldLabel(field: string): string {
  return field === 'componentPositions' ? 'Order' : humanise(field)
}

export function sizeText(bytes?: number): string {
  if (!bytes) {
    return 'Too large to keep in the history'
  }
  const size = bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `Too large to keep in the history (${size})`
}

export function entryTitle(entry: Pick<ChangeHistoryEntry, 'label' | 'resourceType' | 'resource'>): string {
  const label = entry.label?.trim()
  if (label) {
    return label
  }
  switch (getResourceTypeFromIri(entry.resource)) {
    case CwaResourceTypes.PAGE_DATA:
      return `Page data (${capitalise(pageDataNames(entry.resourceType).singular)})`
    case CwaResourceTypes.COMPONENT:
      return `Component (${resourcesConfig[entry.resourceType]?.name || humanise(entry.resourceType)})`
    default:
      return humanise(entry.resourceType)
  }
}

export function entryAuthor(entry: Pick<ChangeHistoryEntry, 'user' | 'agent'>): string | undefined {
  const username = isDeletedUser(entry.user?.username) ? 'a deleted user' : entry.user?.username || undefined
  return entry.agent ? assistantAuthor(entry.agent.name, username) : username
}

export function restoredFromText(restoredFrom: NonNullable<ChangeHistoryEntry['restoredFrom']>): string {
  const date = formatDateTime(restoredFrom.createdAt)
  return restoredFrom.version === 'before' ? `before ${date}` : date
}

export function entryByline(entry: Pick<ChangeHistoryEntry, 'kind' | 'user' | 'agent' | 'restoredFrom'>): string {
  const author = entryAuthor(entry)
  const done = entry.restoredFrom ? `Restored from ${restoredFromText(entry.restoredFrom)}` : KIND_WORDS[entry.kind]
  return author ? `${done} by ${author}` : done
}

export function entryLine(entry: Pick<ChangeHistoryEntry, 'kind' | 'user' | 'agent' | 'restoredFrom' | 'label' | 'resourceType' | 'resource'>): { title: string, text: string } {
  const author = entryAuthor(entry)
  return {
    title: KIND_WORDS[entry.kind],
    text: [entryTitle(entry), entry.restoredFrom && `from ${restoredFromText(entry.restoredFrom)}`, author && `by ${author}`].filter(Boolean).join(' · '),
  }
}

export function changedFields(entry: Pick<ChangeHistoryEntry, 'before' | 'after'>): string[] {
  return [...new Set([...Object.keys(entry.before ?? {}), ...Object.keys(entry.after ?? {})])].sort((a, b) => a.localeCompare(b))
}
