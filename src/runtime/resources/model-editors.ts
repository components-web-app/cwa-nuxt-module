// Types for field models and the per-Cwa registry of model editors used for conflicts and labels.
import { shallowReactive } from 'vue'
import type Cwa from '#cwa/cwa'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type { FocusedPeer } from '#cwa/admin/realtime/presence'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'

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
  submit: () => Promise<void>
  conflict: (held?: { iri: string, change: RemoteFieldChange }) => void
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
