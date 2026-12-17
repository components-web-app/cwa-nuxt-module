// Lists the unpublished drafts on the page on screen, and a component started but not added yet.
import { NEW_RESOURCE_IRI } from '../../storage/stores/resources/state'

interface Counted {
  data?: { _metadata?: { publishable?: { published?: boolean } } }
}

export function unpublishedIris(resources: Record<string, Counted>, adding: boolean) {
  const drafts = Object.entries(resources).filter(([iri, resource]) => iri !== NEW_RESOURCE_IRI && resource.data?._metadata?.publishable?.published === false).map(([iri]) => iri)
  return adding ? [...drafts, NEW_RESOURCE_IRI] : drafts
}
