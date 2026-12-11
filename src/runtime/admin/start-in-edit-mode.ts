import { watch } from 'vue'
import type Cwa from '#cwa/cwa'

const started = new WeakSet<Cwa>()

export function startInEditMode($cwa: Cwa, onSitePage: () => boolean) {
  return watch(() => onSitePage() && $cwa.auth.canEdit.value && !$cwa.resources.isLoading.value, (ready) => {
    if (!ready || started.has($cwa)) {
      return
    }
    started.add($cwa)
    $cwa.admin.toggleEdit(true)
  }, { immediate: true })
}
