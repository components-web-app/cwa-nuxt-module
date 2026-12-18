// Finds the nearest page or page data up the parents that has a route, loading each one it needs.
import { computed, watch } from 'vue'
import { useCwa } from '#cwa/composables/cwa'

export function useRoutedAncestor(firstIri: () => string | undefined) {
  const $cwa = useCwa()
  const ancestry = computed(() => {
    const seen = new Set<string>()
    let iri = firstIri()
    while (iri && !seen.has(iri)) {
      seen.add(iri)
      const data = $cwa.resources.getResource(iri).value?.data
      if (!data) {
        return { unloaded: iri }
      }
      if (data.route) {
        return { route: data.route as string }
      }
      iri = data.parentPage || data.parentPageData || undefined
    }
    return {}
  })

  watch(() => ancestry.value.unloaded, (iri) => {
    iri && $cwa.fetchResource({ path: iri, shallowFetch: true })
  }, { immediate: true })

  return computed(() => ancestry.value.route)
}
