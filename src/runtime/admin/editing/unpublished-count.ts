// Lists the unpublished drafts on the page on screen, and a component started but not added yet, and which are in the layout.
import { isNewResource, NEW_RESOURCE_IRI } from '../../storage/stores/resources/state'

interface Counted {
  data?: { _metadata?: { publishable?: { published?: boolean } } }
}

export function unpublishedIris(resources: Record<string, Counted>, adding: boolean) {
  const drafts = Object.entries(resources).filter(([iri, resource]) => !isNewResource(iri) && resource.data?._metadata?.publishable?.published === false).map(([iri]) => iri)
  return adding ? [...drafts, NEW_RESOURCE_IRI] : drafts
}

export function irisWithin(iri: string | undefined, childIris: (iri: string) => string[]) {
  const found = new Set<string>()
  const waiting = iri ? [iri] : []
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    if (!found.has(next)) {
      found.add(next)
      waiting.push(...childIris(next))
    }
  }
  return found
}
