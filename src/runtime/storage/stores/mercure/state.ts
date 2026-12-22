// State of the Mercure store: the hub URL, whether the event stream is connected, and when it first opened.
import { ref } from 'vue'
import type { Ref } from 'vue'

export interface CwaMercureStateInterface {
  hub: Ref<string | null>
  connected: Ref<boolean | undefined>
  openedAt: Ref<number | undefined>
}

export default function (): CwaMercureStateInterface {
  return {
    hub: ref(null),
    connected: ref(undefined),
    openedAt: ref(undefined),
  }
}
