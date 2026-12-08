import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { isCwaRoute } from '#cwa/resources/cwa-route'
import type { PageLoadStatus } from '#cwa/resources/resources'

export function cwaPageLoadPercent(progress: PageLoadStatus, route: Pick<RouteLocationNormalizedLoaded, 'matched' | 'meta'>): number | undefined {
  if (!isCwaRoute(route) || !progress.resources.length) {
    return
  }
  return progress.percent
}
