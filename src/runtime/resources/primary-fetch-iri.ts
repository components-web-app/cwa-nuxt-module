import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { CwaResourceTypes, getResourceTypeFromIri, ResourceTypeFromIri } from './resource-utils'

export function primaryFetchIri(route: RouteLocationNormalizedLoaded): string {
  if (route.meta.cwa?.fetch?.iri) {
    return route.meta.cwa.fetch.iri
  }
  const routeParam = route.params.cwaPage0 || ''
  const iri = Array.isArray(routeParam) ? `/${routeParam.join('/')}` : routeParam
  const resourceType = iri ? getResourceTypeFromIri(iri) : undefined
  return resourceType === CwaResourceTypes.PAGE || resourceType === CwaResourceTypes.PAGE_DATA
    ? iri
    : `${ResourceTypeFromIri.getPathPrefix() || ''}/_/routes/${route.path}`
}
