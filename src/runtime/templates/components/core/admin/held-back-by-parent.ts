// Says whether the nearest routed ancestor's route holds back a page that is public without a route.
import { computed, ref, watch } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { getRouteLiveState, routePublicationFromResource } from '#cwa/templates/components/core/admin/route-publication'
import { useRoutedAncestor } from './routed-ancestor'

export function useHeldBackByParent(page: () => Record<string, any> | undefined) {
  const $cwa = useCwa()
  const loadedRoute = ref<string>()
  const ancestorRoute = useRoutedAncestor(() => {
    const data = page()
    return data?.isReachableWithoutRoute && !data.route ? data.parentPage || data.parentPageData || undefined : undefined
  })

  watch(ancestorRoute, async (iri) => {
    loadedRoute.value = undefined
    if (iri && await $cwa.fetchResource({ path: iri, shallowFetch: true }) && iri === ancestorRoute.value) {
      loadedRoute.value = iri
    }
  }, { immediate: true })

  return computed(() => {
    const route = loadedRoute.value ? $cwa.resources.getResource(loadedRoute.value).value?.data : undefined
    const state = route ? getRouteLiveState(routePublicationFromResource(route)) : 'live'
    return state === 'live' ? false : state === 'ended' ? 'ended' as const : 'not-live' as const
  })
}
