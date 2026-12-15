// Turns edit mode on once, the first time an editor's site page has loaded.
import { watch } from 'vue'
import type Cwa from '#cwa/cwa'

export function startInEditMode($cwa: Cwa, onSitePage: () => boolean) {
  return watch(() => onSitePage() && $cwa.auth.canEdit.value && !$cwa.resources.isLoading.value, (ready) => {
    const start = $cwa.services.get('editModeStart', () => ({ started: false }))
    if (!ready || start.started) {
      return
    }
    start.started = true
    $cwa.admin.toggleEdit(true)
  }, { immediate: true })
}
