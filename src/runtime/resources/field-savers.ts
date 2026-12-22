// The per-Cwa registry of fields an outside saver holds, so the bar status finds their label, Retry and Reset, or Use theirs and Keep mine.
import type Cwa from '#cwa/cwa'
import type { RemoteFieldChange } from '#cwa/resources/model-editors'

type Owner = Pick<Cwa, 'services'>

interface EquivalenceSource extends Owner {
  resources: { isIriPublishableEquivalent: (a: string, b: string) => boolean }
}

export interface FieldSaverFailure {
  retry?: () => void
  reset: () => void
}

export interface FieldSaver {
  iri: () => string | undefined
  field: string
  label?: string
  failure?: FieldSaverFailure
  conflict?: RemoteFieldChange
}

function saversOf(owner: Owner) {
  return owner.services.get('fieldSavers', () => new Set<FieldSaver>())
}

export function registerFieldSaver(owner: Owner, saver: FieldSaver) {
  const savers = saversOf(owner)
  savers.add(saver)
  return () => {
    savers.delete(saver)
  }
}

function findFieldSaver(owner: EquivalenceSource, iri: string | undefined, field: string, holds: (saver: FieldSaver) => boolean) {
  if (!iri) {
    return undefined
  }
  for (const saver of saversOf(owner)) {
    const saverIri = saver.iri()
    if (saver.field === field && holds(saver) && saverIri && (saverIri === iri || owner.resources.isIriPublishableEquivalent(saverIri, iri))) {
      return saver
    }
  }
  return undefined
}

export function findFailedFieldSaver(owner: EquivalenceSource, iri: string | undefined, field: string) {
  return findFieldSaver(owner, iri, field, saver => !!saver.failure)
}

export function findConflictedFieldSaver(owner: EquivalenceSource, iri: string | undefined, field: string) {
  return findFieldSaver(owner, iri, field, saver => !!saver.conflict)
}
