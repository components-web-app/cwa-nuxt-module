// Says whether the site page on a route has loaded, so View site can return to it.
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import type Cwa from '#cwa/cwa'
import { isCwaRoute } from '#cwa/resources/cwa-route'
import { primaryFetchIri } from '#cwa/resources/primary-fetch-iri'
import { CwaResourceApiStatuses } from '#cwa/storage/stores/resources/state'

export function sitePageLoaded($cwa: Cwa, route: RouteLocationNormalizedLoaded) {
  if (!isCwaRoute(route)) {
    return true
  }
  const resource = $cwa.resources.getResource(primaryFetchIri(route)).value
  return resource?.apiState.status === CwaResourceApiStatuses.SUCCESS
    && !(resource.data?.redirectPath && $cwa.followsRedirect(resource.data))
}
