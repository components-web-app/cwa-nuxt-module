// Works out the IRI a route's primary fetch asks for: a named page or page data, or the route itself.
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { CwaResourceTypes, getResourceTypeFromIri, ResourceTypeFromIri } from './resource-utils'

export function primaryFetchIri(route: RouteLocationNormalizedLoaded): string {
  const fetch = route.meta.cwa?.fetch
  if (typeof fetch === 'object') {
    return fetch.iri
  }
  const routeParam = route.params.cwaPage0 || ''
  const iri = Array.isArray(routeParam) ? `/${routeParam.join('/')}` : routeParam
  const resourceType = iri ? getResourceTypeFromIri(iri) : undefined
  return resourceType === CwaResourceTypes.PAGE || resourceType === CwaResourceTypes.PAGE_DATA
    ? iri
    : `${ResourceTypeFromIri.getPathPrefix() || ''}/_/routes/${route.path}`
}
