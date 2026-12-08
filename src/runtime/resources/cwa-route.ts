import type { RouteLocationNormalizedLoaded } from 'vue-router'

export function isCwaRoute(route: Pick<RouteLocationNormalizedLoaded, 'matched' | 'meta'>): boolean {
  return !route.matched.length || !!route.meta.cwa?.fetch
}
