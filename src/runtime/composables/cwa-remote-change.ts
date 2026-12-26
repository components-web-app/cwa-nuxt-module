// onRemoteChange: calls a handler when another admin changes a resource, for users who can edit.
import { getCurrentScope, onScopeDispose, toValue, watch } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { useProcess } from '#cwa/utils/process'
import type { RemoteChangeHandler } from '#cwa/admin/realtime/remote-changes'

export type { RemoteChangeHandler } from '#cwa/admin/realtime/remote-changes'
export type { RemoteChangeEvent } from '#cwa/events/event-map'

export const onRemoteChange = (iri: MaybeRefOrGetter<string | undefined>, handler: RemoteChangeHandler) => {
  const $cwa = useCwa()
  let stopped = false
  let unsubscribe: (() => void) | undefined

  const stopWatching = useProcess().isServer
    ? undefined
    : watch(() => $cwa.auth.canEdit.value, async (canEdit) => {
        if (!canEdit || unsubscribe) {
          return
        }
        const { subscribeToRemoteChanges } = await import('#cwa/admin/realtime/remote-changes')
        if (!stopped && !unsubscribe) {
          unsubscribe = subscribeToRemoteChanges($cwa, () => toValue(iri), handler)
        }
      }, { immediate: true })

  const stop = () => {
    stopped = true
    stopWatching?.()
    unsubscribe?.()
  }
  getCurrentScope() && onScopeDispose(stop)
  return stop
}
