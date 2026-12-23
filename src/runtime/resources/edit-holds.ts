// Edits held on a resource while an action on it runs, keyed so that a draft and its live version are held as one.
import { shallowReactive } from 'vue'

export type BusyReason = 'publishing' | 'deleting' | 'adding' | 'beingDeleted'

export interface EditHolds {
  hold(iri: string, reason: BusyReason): () => void
  isBusy(iri: string): BusyReason | false
}

export function liveVersionKey(dataOf: (iri: string) => { publishedResource?: unknown } | undefined) {
  return (iri: string) => {
    const published = dataOf(iri)?.publishedResource
    return typeof published === 'string' ? published : iri
  }
}

export function createEditHolds(keyOf: (iri: string) => string = iri => iri): EditHolds {
  const holds = shallowReactive(new Map<string, { reason: BusyReason }[]>())
  return {
    hold(iri, reason) {
      const key = keyOf(iri)
      const token = { reason }
      holds.set(key, [...(holds.get(key) ?? []), token])
      return () => {
        const left = (holds.get(key) ?? []).filter(held => held !== token)
        left.length ? holds.set(key, left) : holds.delete(key)
      }
    },
    isBusy(iri) {
      const held = holds.get(keyOf(iri)) ?? []
      return (held.find(({ reason }) => reason !== 'beingDeleted') ?? held[0])?.reason ?? false
    },
  }
}
