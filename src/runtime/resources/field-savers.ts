// The per-Cwa registry of fields an outside saver holds, so the bar status finds their label, Retry and Reset.
import type Cwa from '#cwa/cwa'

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

export function findFailedFieldSaver(owner: EquivalenceSource, iri: string | undefined, field: string) {
  if (!iri) {
    return undefined
  }
  for (const saver of saversOf(owner)) {
    const saverIri = saver.iri()
    if (saver.field === field && saver.failure && saverIri && (saverIri === iri || owner.resources.isIriPublishableEquivalent(saverIri, iri))) {
      return saver
    }
  }
  return undefined
}
