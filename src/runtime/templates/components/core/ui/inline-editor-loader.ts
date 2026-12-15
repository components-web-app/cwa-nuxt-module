// Loads the in-page text editor once and shares it between every caller.
import { markRaw, shallowRef } from 'vue'
import type { Component } from 'vue'

const editor = shallowRef<Component>()
let loading: Promise<void> | undefined

export function inlineEditor() {
  return editor
}

export function loadInlineEditor() {
  loading ??= import('#cwa/templates/components/core/ui/InlineEdit.vue')
    .then(({ default: loaded }) => {
      editor.value = markRaw(loaded)
    })
    .catch(() => {
      loading = undefined
    })
  return loading
}
