// Holds a field model's conflicting remote change and reports it to the field's save state.
import { computed, shallowRef } from 'vue'
import type { Ref } from 'vue'
import type { RemoteFieldChange } from '#cwa/resources/model-editors'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'

export interface HeldFieldChange<T = unknown> {
  iri: string
  change: RemoteFieldChange<T>
}

export function useFieldConflict<T>(iri: Ref<string | undefined>, report: (at: string, held: CwaFieldState['held']) => void) {
  const heldChange = shallowRef<HeldFieldChange<T>>()
  const remoteChange = computed(() => heldChange.value?.iri === iri.value ? heldChange.value?.change : undefined)

  function conflict(held?: HeldFieldChange) {
    const previous = heldChange.value
    heldChange.value = held as HeldFieldChange<T> | undefined
    previous && report(previous.iri, undefined)
    held && report(held.iri, {
      ...(held.change.user && { user: { id: held.change.user.id, name: held.change.name } }),
      value: held.change.value,
    })
  }

  return { remoteChange, isHeld: () => !!heldChange.value, conflict }
}
