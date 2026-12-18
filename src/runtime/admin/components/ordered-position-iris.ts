// Lists a group's saved positions in their order.
import type Cwa from '#cwa/cwa'
import { NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'

export function orderedPositionIris($cwa: Cwa, groupIri: string): string[] {
  return ($cwa.resources.getOrderedPositionsForGroup(groupIri, false) ?? []).filter(iri => !iri.endsWith(NEW_RESOURCE_IRI))
}
