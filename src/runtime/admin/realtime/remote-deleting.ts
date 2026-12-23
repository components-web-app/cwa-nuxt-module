// Tells other windows a component is being deleted, and holds its fields here while another window deletes it.
import { watch } from 'vue'
import type { WatchStopHandle } from 'vue'
import type Cwa from '#cwa/cwa'
import { realtimeView } from '#cwa/resources/realtime-view'

export const DELETING_EVENT = 'cwa:deleting'
export const REMOTE_DELETING_MS = 60_000

interface DeletingData {
  ended?: boolean
}

interface Held {
  release: () => void
  timer: ReturnType<typeof setTimeout>
  stop: WatchStopHandle
}

export function announceDeleting($cwa: Cwa, iri: string) {
  const published = $cwa.resources.findPublishedComponentIri(iri).value ?? iri
  const view = realtimeView($cwa).view.value
  view?.send(published, DELETING_EVENT, {})
  return () => {
    if ($cwa.resources.getResource(published).value?.data) {
      view?.send(published, DELETING_EVENT, { ended: true } satisfies DeletingData)
    }
  }
}

export class RemoteDeleting {
  private readonly held = new Map<string, Held>()

  constructor(private readonly $cwa: Cwa) {}

  public receive(iri: string | null | undefined, data: unknown) {
    if (!iri) {
      return
    }
    const stored = () => !!this.$cwa.resources.getResource(iri).value?.data
    if ((data as DeletingData | null)?.ended === true || !stored()) {
      this.clear(iri)
      return
    }
    if (this.held.has(iri)) {
      return
    }
    const release = this.$cwa.resourcesManager.holdEdits(iri, 'beingDeleted')
    const timer = setTimeout(() => this.clear(iri), REMOTE_DELETING_MS)
    const stop = watch(stored, present => present || this.clear(iri))
    this.held.set(iri, { release, timer, stop })
  }

  public clear(iri?: string) {
    for (const at of iri ? [iri] : [...this.held.keys()]) {
      const held = this.held.get(at)
      if (!held) {
        continue
      }
      this.held.delete(at)
      clearTimeout(held.timer)
      held.stop()
      held.release()
    }
  }
}
