import { onBeforeUnmount, onMounted, shallowRef, toValue, watchEffect } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { registerInlineEditor, returnFromInlineEditor } from '#cwa/admin/inline-editors'
import type { InlineEditor } from '#cwa/admin/inline-editors'
import { labelModelField } from '#cwa/resources/model-editors'
import type { ResourceModelField } from '#cwa/resources/model-editors'

export interface CwaInlineEditorOps {
  focus?: () => void
  enabled?: () => boolean
  label?: string
}

function isEditable(element: HTMLElement) {
  return element.getAttribute('contenteditable') === 'true' || element.getAttribute('contenteditable') === ''
}

export function focusAtEnd(element: HTMLElement) {
  element.focus({ preventScroll: true })
  const selection = window.getSelection?.()
  if (!selection || !element.isContentEditable) {
    return
  }
  const range = document.createRange()
  range.selectNodeContents(element)
  range.collapse(false)
  selection.removeAllRanges()
  selection.addRange(range)
}

export function useCwaInlineEditor(model: ResourceModelField<any>, element: MaybeRefOrGetter<HTMLElement | null | undefined>, ops: CwaInlineEditorOps = {}) {
  const $cwa = useCwa()
  const key = model.editorKey
  if (!key) {
    return
  }
  ops.label && labelModelField(key, ops.label)
  const target = () => toValue(element) ?? undefined
  const editor: InlineEditor = {
    key,
    element: target,
    enabled: ops.enabled ?? (() => true),
    model,
    label: ops.label,
    focus: () => {
      if (ops.focus) {
        ops.focus()
        return
      }
      const el = target()
      el && focusAtEnd(el)
    },
  }
  const unregister = registerInlineEditor($cwa, editor)
  let listeningOn: HTMLElement | undefined

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && returnFromInlineEditor(editor)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  function listen() {
    const el = target()
    if (el === listeningOn) {
      return
    }
    listeningOn?.removeEventListener('keydown', onKeydown)
    listeningOn = el
    el?.addEventListener('keydown', onKeydown)
  }

  onMounted(listen)
  const originalFocus = editor.focus
  editor.focus = () => {
    listen()
    originalFocus()
  }

  let named: { element: HTMLElement, added: string[] } | undefined

  function unname() {
    named?.added.forEach(attribute => named!.element.removeAttribute(attribute))
    named = undefined
  }

  const typeNames = shallowRef<Record<string, { name?: string }>>()

  function componentName() {
    const iri = key!.iri()
    const type = iri ? $cwa.resources.getResource(iri).value?.data?.['@type'] : undefined
    return type ? (typeNames.value?.[type]?.name ?? type) : undefined
  }

  const mutated = shallowRef(0)
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(() => mutated.value++) : undefined
  let observing: HTMLElement | undefined

  const stopNaming = watchEffect(() => {
    void mutated.value
    const el = target()
    if (el !== observing) {
      observer?.disconnect()
      el && observer?.observe(el, { attributes: true, attributeFilter: ['contenteditable'] })
      observing = el
    }
    const ours = named && named.element === el ? named.added : []
    const has = (attribute: string) => !!el?.hasAttribute(attribute) && !ours.includes(attribute)
    const editing = !!el && editor.enabled() && isEditable(el)
    const readOnly = !editing && el?.getAttribute('role') === 'textbox' && has('role')
    const wanted = !!ops.label && (editing || readOnly) && !has('aria-label') && !has('aria-labelledby')
    if (named && (named.element !== el || !wanted)) {
      unname()
    }
    if (!wanted) {
      return
    }
    if (!typeNames.value) {
      import('#build/cwa-config').then(({ resourcesConfig }) => {
        typeNames.value = resourcesConfig
      })
      return
    }
    const label = [ops.label, componentName()].filter(Boolean).join(', ')
    const values: Record<string, string> = editing ? { 'role': 'textbox', 'aria-multiline': 'true', 'aria-label': label } : { 'aria-label': label, 'aria-readonly': 'true' }
    const kept = ours.filter((attribute) => {
      attribute in values || el!.removeAttribute(attribute)
      return attribute in values
    })
    const added = Object.keys(values).filter(attribute => !el!.hasAttribute(attribute))
    added.forEach(attribute => el!.setAttribute(attribute, values[attribute]!))
    named = { element: el!, added: [...kept, ...added] }
  }, { flush: 'post' })

  onBeforeUnmount(() => {
    listeningOn?.removeEventListener('keydown', onKeydown)
    stopNaming()
    observer?.disconnect()
    unname()
    unregister()
  })
}
