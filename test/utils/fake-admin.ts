import mitt from 'mitt'
import { vi } from 'vitest'
import type { ReorderEvent } from '#cwa/admin/admin'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

type Commands = { selectResource: string, reorder: ReorderEvent, redrawFocus: undefined }

export function fakeAdmin(events = new CwaEvents(CWA_EVENTS)) {
  const commands = mitt<Commands>()
  const listener = <K extends keyof Commands>(name: K) => vi.fn((handler: (value: Commands[K]) => void) => {
    commands.on(name, handler)
    return () => commands.off(name, handler)
  })
  const admin = {
    selectResource: vi.fn((iri: string) => commands.emit('selectResource', iri)),
    reorder: vi.fn((event: ReorderEvent) => commands.emit('reorder', event)),
    redrawFocus: vi.fn(() => commands.emit('redrawFocus')),
    componentMounted: vi.fn((iri: string, manageable = false) => events.tell('cwa:admin:component:mounted', { iri, manageable })),
    componentUpdated: vi.fn((iri: string) => events.tell('cwa:admin:component:updated', { iri })),
    onSelectResource: listener('selectResource'),
    onReorder: listener('reorder'),
    onRedrawFocus: listener('redrawFocus'),
  }
  return { admin, events }
}
