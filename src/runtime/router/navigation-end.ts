// After each navigation, clears the CWA page on leaving CWA content, or fetches it again after a failed one.
import { NavigationFailureType, isNavigationFailure } from 'vue-router'
import type { Router } from 'vue-router'
import type Cwa from '#cwa/cwa'
import { isCwaRoute } from '#cwa/resources/cwa-route'
import { primaryFetchIri } from '#cwa/resources/primary-fetch-iri'

export function keepPageOnScreen(router: Router, $cwa: Pick<Cwa, 'clearPrimaryFetch' | 'fetchRoute' | 'primaryFetchPath'>) {
  router.afterEach((to, _from, failure) => {
    if (!failure) {
      !isCwaRoute(to) && !to.meta.cwa?.layout && $cwa.clearPrimaryFetch()
      return
    }
    const shown = router.currentRoute.value
    if (shown.meta.cwa?.fetch && !isNavigationFailure(failure, NavigationFailureType.cancelled) && $cwa.primaryFetchPath !== primaryFetchIri(shown)) {
      $cwa.fetchRoute(shown)
    }
  })
}
