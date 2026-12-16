import { shallowReactive } from 'vue'
import type Cwa from '#cwa/cwa'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type { FocusedPeer } from '#cwa/admin/presence'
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
  moveTo: (from: string, to: string) => void
  submit: () => Promise<void>
  conflict: (held?: { iri: string, change: RemoteFieldChange }) => void
}

const editors = new WeakMap<Cwa, Set<ModelEditor>>()
const labels = new WeakMap<object, string>()

export function labelModelField(key: object, label: string | undefined) {
  label ? labels.set(key, label) : labels.delete(key)
}

export function modelFieldLabel(key: object) {
  return labels.get(key)
}

export function registerModelEditor($cwa: Cwa, editor: ModelEditor) {
  let registered = editors.get($cwa)
  if (!registered) {
    registered = shallowReactive(new Set<ModelEditor>())
    editors.set($cwa, registered)
  }
  registered.add(editor)
  return () => registered.delete(editor)
}

export function modelEditors($cwa: Cwa): ModelEditor[] {
  return [...(editors.get($cwa) ?? [])]
}

export function typedLocalValue($cwa: Cwa, property: string, at: string) {
  for (const editor of editors.get($cwa) ?? []) {
    const value = editor.property === property ? editor.localAt(at) : undefined
    if (value !== undefined) {
      return value
    }
  }
  return undefined
}
