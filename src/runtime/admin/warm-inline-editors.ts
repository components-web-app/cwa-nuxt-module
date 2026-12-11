import { watch } from 'vue'
import type Cwa from '#cwa/cwa'
import { loadInlineEditor } from '#cwa/templates/components/core/ui/inline-editor-loader'

const warmed = new WeakSet<Cwa>()

function whenIdle(run: () => void) {
  typeof requestIdleCallback === 'function' ? requestIdleCallback(run) : setTimeout(run, 1)
}

export function warmInlineEditors($cwa: Cwa, load: () => Promise<unknown> = loadInlineEditor) {
  return watch(() => $cwa.auth.canEdit.value, (canEdit) => {
    if (!canEdit || warmed.has($cwa)) {
      return
    }
    warmed.add($cwa)
    whenIdle(() => {
      load().catch(() => undefined)
    })
  }, { immediate: true })
}
