// Registry of on-page text editors per Cwa, and the bar status that opens a field's failed save or conflict.
import { shallowReactive } from 'vue'
import type { ResourceModelField } from '#cwa/resources/model-editors'
import { opensAsSheet, prefersReducedMotion } from '#cwa/templates/components/core/ui/sheet-media'
import type Cwa from '#cwa/cwa'

export interface InlineEditorKey {
  iri: () => string | undefined
  field: string
}

export interface InlineEditor {
  key: InlineEditorKey
  element: () => HTMLElement | null | undefined
  enabled: () => boolean
  focus: () => void
  model?: ResourceModelField<any>
  label?: string
  returnTo?: HTMLElement
}

type Owner = Pick<Cwa, 'services'>

interface EquivalenceSource extends Owner {
  resources: { isIriPublishableEquivalent: (a: string, b: string) => boolean }
}

export const INLINE_EDITOR_FLASH_MS = 600

export interface InlineEditors {
  editors: Set<InlineEditor>
  barStatus?: BarStatus
}

function inlineEditorsOf(owner: Owner): InlineEditors {
  return owner.services.get('inlineEditors', () => ({ editors: shallowReactive(new Set<InlineEditor>()) }))
}

function registry(owner: Owner) {
  return inlineEditorsOf(owner).editors
}

export function registerInlineEditor(owner: Owner, editor: InlineEditor) {
  const editors = registry(owner)
  editors.add(editor)
  return () => {
    editors.delete(editor)
  }
}

export function findInlineEditor(owner: EquivalenceSource, key: InlineEditorKey | undefined) {
  const iri = key?.iri()
  if (!key || !iri) {
    return undefined
  }
  for (const editor of registry(owner)) {
    const editorIri = editor.key.iri()
    if (editor.key.field === key.field && editorIri && editor.enabled() && editor.element()
      && (editorIri === iri || owner.resources.isIriPublishableEquivalent(editorIri, iri))) {
      return editor
    }
  }
  return undefined
}

export function editorHolding(owner: Owner, element: Element) {
  for (const editor of registry(owner)) {
    if (editor.element()?.contains(element)) {
      return editor
    }
  }
  return undefined
}

export function openInlineEditor(editor: InlineEditor, returnTo?: HTMLElement) {
  const element = editor.element()
  if (!element) {
    return
  }
  editor.returnTo = returnTo
  opensAsSheet() || element.scrollIntoView?.({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  editor.focus()
  element.animate?.([
    { outline: '1px solid var(--cwa-color-accent-fg)', outlineOffset: '2px' },
    { outline: '1px solid var(--cwa-color-accent-fg)', outlineOffset: '2px', offset: 0.8 },
    { outline: '1px solid transparent', outlineOffset: '2px' },
  ], { duration: INLINE_EDITOR_FLASH_MS })
}

export function returnFromInlineEditor(editor: InlineEditor) {
  const target = editor.returnTo
  editor.returnTo = undefined
  if (!target?.isConnected) {
    return false
  }
  target.focus()
  return true
}

export interface BarStatus {
  open: (field: string) => boolean
  showFirst: () => boolean
}

export function registerBarStatus(owner: Owner, status: BarStatus) {
  const slot = inlineEditorsOf(owner)
  slot.barStatus = status
  return () => {
    if (slot.barStatus === status) {
      slot.barStatus = undefined
    }
  }
}

export function openBarStatus(owner: Owner, field: string) {
  return inlineEditorsOf(owner).barStatus?.open(field) ?? false
}

export function showBarIssue(owner: Owner) {
  return inlineEditorsOf(owner).barStatus?.showFirst() ?? false
}
