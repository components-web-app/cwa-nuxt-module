import { withFieldState } from '#cwa/storage/stores/resources/field-state-map'
import type { CwaCurrentResourceInterface, CwaFieldState } from '#cwa/storage/stores/resources/state'

export function fakeSetFieldState(entryOf: (iri: string) => Partial<CwaCurrentResourceInterface> | undefined) {
  return (iri: string, field: string, state: CwaFieldState | undefined) => {
    const entry = entryOf(iri)
    const next = entry && withFieldState(entry.fieldStates, field, state)
    if (entry && next !== entry.fieldStates) {
      entry.fieldStates = next
    }
  }
}
