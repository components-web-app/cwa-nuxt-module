// useCwaRealtime: a resource's real-time peers, and sending and hearing an app's own real-time events.
import { computed, getCurrentScope, onScopeDispose, toValue, watch } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { useCwa } from '#cwa/composables/public/cwa'
import { realtimeView } from '#cwa/resources/realtime-view'
import type { RealtimeEventHandler } from '#cwa/admin/realtime/presence'

export type { RealtimePeer, RealtimeEventHandler, RealtimeMessage } from '#cwa/admin/realtime/presence'

export type RealtimeEvents = Record<string, unknown>

function reserved(event: string) {
  if (event !== 'presence' && !event.startsWith('cwa:')) {
    return false
  }
  if (import.meta.env.DEV) {
    throw new Error(`"${event}" is reserved for CWA's own real-time events: give your event another name.`)
  }
  return true
}

export const useCwaRealtime = <Events extends object = RealtimeEvents>(iri: MaybeRefOrGetter<string | undefined>) => {
  const { view } = realtimeView(useCwa())
  return {
    peers: computed(() => {
      const on = toValue(iri)
      return on && view.value ? view.value.peers(on) : []
    }),
    send: <Event extends keyof Events & string>(event: Event, data: Events[Event]): boolean => {
      const on = toValue(iri)
      return !reserved(event) && !!on && !!view.value && view.value.send(on, event, data)
    },
    on: <Event extends keyof Events & string>(event: Event, handler: RealtimeEventHandler<Events[Event]>) => {
      if (reserved(event)) {
        return () => {}
      }
      let off: (() => void) | undefined
      const stopWatching = watch(view, (loaded) => {
        if (loaded && !off) {
          off = loaded.on(() => toValue(iri), event, handler as RealtimeEventHandler)
        }
      }, { immediate: true })
      const stop = () => {
        stopWatching()
        off?.()
        off = undefined
      }
      getCurrentScope() && onScopeDispose(stop)
      return stop
    },
  }
}
