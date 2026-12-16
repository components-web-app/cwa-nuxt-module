// Loads the inline editor code when the browser is idle, for anyone who can edit.
import { watch } from 'vue'
import type Cwa from '#cwa/cwa'
import { loadInlineEditor } from '#cwa/templates/components/core/ui/inline-editor-loader'

function whenIdle(run: () => void) {
  typeof requestIdleCallback === 'function' ? requestIdleCallback(run) : setTimeout(run, 1)
}

export function warmInlineEditors($cwa: Cwa, load: () => Promise<unknown> = loadInlineEditor) {
  return watch(() => $cwa.auth.canEdit.value, (canEdit) => {
    const warm = $cwa.services.get('inlineEditorWarm', () => ({ warmed: false }))
    if (!canEdit || warm.warmed) {
      return
    }
    warm.warmed = true
    whenIdle(() => {
      load().catch(() => undefined)
    })
  }, { immediate: true })
}
