// useCwaEvents: listen to CWA events and wrap content actions, removed when the calling scope ends.
import { useCwa } from '#cwa/composables/cwa'
import type { CwaActionWrapper, CwaEventHandler } from '#cwa/events/cwa-events'
import type { CwaActionName, CwaEventName } from '#cwa/events/event-map'

export { CWA_PRIORITY, CwaActionRefused } from '#cwa/events/cwa-events'
export { CWA_EVENTS } from '#cwa/events/event-map'
export type { CwaAction, CwaActionName, CwaEventMap, CwaEventName } from '#cwa/events/event-map'

export function useCwaEvents() {
  const events = useCwa().events
  return {
    on: <N extends CwaEventName>(name: N, handler: CwaEventHandler<N>, options: { priority?: number } = {}) => events.on(name, handler, { ...options, scoped: true }),
    wrap: <A extends CwaActionName>(name: A, wrapper: CwaActionWrapper<A>, options: { priority?: number } = {}) => events.wrap(name, wrapper, { ...options, scoped: true }),
  }
}
