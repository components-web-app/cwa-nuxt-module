// Loads the presence view once per Cwa for an admin who can edit with real-time on.
import { shallowRef, watch } from 'vue'
import type { ShallowRef } from 'vue'
import type Cwa from '#cwa/cwa'
import type { usePresence } from '#cwa/admin/realtime/presence'
import { useProcess } from '#cwa/composables/process'

export type RealtimeView = ReturnType<typeof usePresence>

export interface RealtimeLoader {
  view: ShallowRef<RealtimeView | undefined>
  load: () => Promise<RealtimeView | undefined>
}

export function realtimeView($cwa: Cwa): RealtimeLoader {
  return $cwa.services.get('realtimeView', () => {
    const view = shallowRef<RealtimeView>()
    let loading: Promise<RealtimeView | undefined> | undefined
    const load = () => {
      if (!loading && $cwa.realtimeConfig?.enabled !== false && $cwa.auth.canEdit.value) {
        loading = import('#cwa/admin/realtime/presence').then(({ usePresence }) => (view.value = usePresence($cwa)))
      }
      return loading ?? Promise.resolve(undefined)
    }
    if (!useProcess().isServer) {
      watch(() => $cwa.auth.canEdit.value, load, { immediate: true })
    }
    return { view, load }
  })
}
