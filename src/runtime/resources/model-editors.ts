// Types for field models and the per-Cwa registry of model editors used for conflicts and labels.
import { shallowReactive } from 'vue'
import type Cwa from '#cwa/cwa'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type { FocusedPeer } from '#cwa/admin/realtime/presence'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'
import type { BusyReason } from '#cwa/resources/resources-manager'

export interface RemoteUser {
  id: string
  name?: string
  isSelf: boolean
}

export interface RemoteFieldChange<T = unknown> {
  user?: RemoteUser
  name: string
  value: T
  accept: () => void
  keep: () => Promise<void>
  /** @internal */
  fromPublish?: true
}

export function peerName(name: string | undefined, isSelf: boolean) {
  return isSelf ? 'You (other window)' : name || 'Someone'
}

export interface ResourceModelField<T = unknown> {
  field?: string
  model: { value: T | null | undefined }
  remoteChange: { readonly value: RemoteFieldChange<T> | undefined }
  focusedBy?: { readonly value: FocusedPeer[] }
  focusListeners?: {
    onFocusin: () => void
    onFocusout: (event: FocusEvent) => void
    onPointerdown: (event: PointerEvent) => void
  }
  blur?: () => void
  state?: { readonly value: CwaFieldState }
  readOnly?: { readonly value: boolean }
  busy?: { readonly value: BusyReason | false }
  retry?: () => Promise<void>
  reset?: () => Promise<void>
  invalid?: (message?: string) => void
  /** @internal */
  editorKey?: { iri: () => string | undefined, field: string }
}

export interface ModelEditor {
  iri: () => string | undefined
  field: () => string
  property: string
  localAt: (at: string) => unknown
  value: (resource: CwaResource) => unknown
  hasLocalChange: () => boolean
  hasUnsentChange: () => boolean
  localPatch: () => unknown
  discardLocal: () => void
  adopt: (value: unknown) => void
  handOver: (to: string | undefined) => void
  moveTo: (from: string, to: string) => void
  carryTo: (from: string, to: string) => void
  holdAt: (at: string, value: unknown) => void
  submit: () => Promise<void>
  conflict: (held?: { iri: string, change: RemoteFieldChange }) => void
}

const IGNORED_FIELDS = ['@id', '@context', '_metadata']
const VERSION_FIELDS = ['publishedAt', 'publishedResource', 'draftResource', 'componentPositions', 'componentGroups', 'createdAt', 'modifiedAt']

export function isSame(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function changedFieldsOf(current: CwaResource | undefined, remote: CwaResource) {
  const fields = new Set([...Object.keys(current ?? {}), ...Object.keys(remote)])
  return [...fields].filter(field => !IGNORED_FIELDS.includes(field) && !isSame(current?.[field], remote[field]))
}

export function changedContentOf(seen: CwaResource | undefined, current: CwaResource) {
  return changedFieldsOf(seen, current).filter(field => !VERSION_FIELDS.includes(field))
}

const labels = new WeakMap<object, string>()

export function labelModelField(key: object, label: string | undefined) {
  label ? labels.set(key, label) : labels.delete(key)
}

export function modelFieldLabel(key: object) {
  return labels.get(key)
}

function editorsOf($cwa: Cwa) {
  return $cwa.services.get('modelEditors', () => shallowReactive(new Set<ModelEditor>()))
}

export function registerModelEditor($cwa: Cwa, editor: ModelEditor) {
  const registered = editorsOf($cwa)
  registered.add(editor)
  return () => registered.delete(editor)
}

export function modelEditors($cwa: Cwa): ModelEditor[] {
  return [...editorsOf($cwa)]
}

function wentLiveDrafts($cwa: Cwa) {
  return $cwa.services.get('wentLiveDrafts', () => new Map<string, string>())
}

export function carryTypingToLive($cwa: Cwa, draftIri: string, liveIri: string) {
  wentLiveDrafts($cwa).set(draftIri, liveIri)
  editorsOf($cwa).forEach(editor => editor.carryTo(draftIri, liveIri))
}

export function forgetEditedIri($cwa: Cwa, iri: string) {
  wentLiveDrafts($cwa).delete(iri)
}

export function editedIri($cwa: Cwa, iri: string) {
  return wentLiveDrafts($cwa).get(iri) ?? iri
}

export function typedLocalValue($cwa: Cwa, property: string, at: string) {
  for (const editor of editorsOf($cwa)) {
    const value = editor.property === property ? editor.localAt(at) : undefined
    if (value !== undefined) {
      return value
    }
  }
  return undefined
}
