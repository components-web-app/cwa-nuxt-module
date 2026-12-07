import type { RouteLocationNormalizedLoaded } from 'vue-router'
import type Cwa from '#cwa/cwa'
import { primaryFetchIri } from '#cwa/resources/primary-fetch-iri'
import { CwaResourceApiStatuses } from '#cwa/storage/stores/resources/state'

export function sitePageLoaded($cwa: Cwa, route: RouteLocationNormalizedLoaded) {
  if (route.meta.cwa?.disabled === true) {
    return true
  }
  const resource = $cwa.resources.getResource(primaryFetchIri(route)).value
  return resource?.apiState.status === CwaResourceApiStatuses.SUCCESS
    && !(resource.data?.redirectPath && $cwa.followsRedirect(resource.data))
}
