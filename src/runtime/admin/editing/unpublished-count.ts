// Counts the unpublished drafts on the page on screen, and a component started but not added yet.
import { NEW_RESOURCE_IRI } from '../../storage/stores/resources/state'

interface Counted {
  data?: { _metadata?: { publishable?: { published?: boolean } } }
}

export function unpublishedCount(resources: Record<string, Counted>, adding: boolean) {
  const drafts = Object.entries(resources).filter(([iri, resource]) => iri !== NEW_RESOURCE_IRI && resource.data?._metadata?.publishable?.published === false)
  return drafts.length + (adding ? 1 : 0)
}
