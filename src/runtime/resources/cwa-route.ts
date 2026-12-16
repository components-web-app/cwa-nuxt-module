// Tells whether a route is CWA content that loads a CWA page.
import type { RouteLocationNormalizedLoaded } from 'vue-router'

export function isCwaRoute(route: Pick<RouteLocationNormalizedLoaded, 'matched' | 'meta'>): boolean {
  return !route.matched.length || !!route.meta.cwa?.fetch
}
