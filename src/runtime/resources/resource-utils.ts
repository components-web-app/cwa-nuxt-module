// Resource types, the CwaResource shape and helpers to read a resource's type and published state from its IRI.
import type { CwaCurrentResourceInterface } from '#cwa/storage/stores/resources/state'

export enum CwaResourceTypes {
  ROUTE = 'ROUTE',
  PAGE = 'PAGE',
  LAYOUT = 'LAYOUT',
  PAGE_DATA = 'PAGE_DATA',
  COMPONENT_GROUP = 'COMPONENT_GROUP',
  COMPONENT_POSITION = 'COMPONENT_POSITION',
  COMPONENT = 'COMPONENT',
}

export interface CwaResource {
  '@id': string
  '@type': string
  'publishedResource'?: string
  'draftResource'?: string
  'uiComponent'?: string
  'sortValue'?: number
  'componentGroup'?: string
  '_metadata': {
    adding?: {
      instantAdd: boolean
      endpoint: string
      isPublishable: boolean
    }
    persisted: boolean
    publishable?: {
      published: boolean
      publishedAt?: string | null
    }
    // added and used locally for new/temp position resources to mix in with persisted sort values calculated from resource data
    sortDisplayNumber?: number
    [key: string]: any
  }
  [key: string]: any
}

type TypeToPathPrefixMap = {
  [T in CwaResourceTypes]: string;
}

type TypeToAssociatedPropertiesMap = {
  [T in CwaResourceTypes]: Array<string>;
}

const resourceTypeToIriPrefix: TypeToPathPrefixMap = {
  [CwaResourceTypes.ROUTE]: '/_/routes/',
  [CwaResourceTypes.PAGE]: '/_/pages/',
  [CwaResourceTypes.PAGE_DATA]: '/page_data/',
  [CwaResourceTypes.LAYOUT]: '/_/layouts/',
  [CwaResourceTypes.COMPONENT_GROUP]: '/_/component_groups/',
  [CwaResourceTypes.COMPONENT_POSITION]: '/_/component_positions/',
  [CwaResourceTypes.COMPONENT]: '/component/',
}

export function normaliseApiPathPrefix(prefix?: string): string | undefined {
  return prefix?.replace(/\/+$/, '') || undefined
}

export class ResourceTypeFromIriCls {
  private pathPrefix: string | undefined

  setPathPrefix(prefix?: string) {
    this.pathPrefix = normaliseApiPathPrefix(prefix)
  }

  getPathPrefix() {
    return this.pathPrefix
  }

  _call(iri: string): CwaResourceTypes | undefined {
    const iriToCompare = this.pathPrefix && iri.startsWith(this.pathPrefix) ? iri.slice(this.pathPrefix.length) : iri
    for (const type of Object.values(CwaResourceTypes)) {
      const prefix: string = resourceTypeToIriPrefix[type]
      if (iriToCompare.startsWith(prefix) || iriToCompare === prefix.slice(0, -1)) {
        return type
      }
    }
  }
}

export const ResourceTypeFromIri = new ResourceTypeFromIriCls()
export const getResourceTypeFromIri = ResourceTypeFromIri._call.bind(ResourceTypeFromIri)

export function getPublishedResourceState(resource: Pick<CwaCurrentResourceInterface, 'data'>): undefined | boolean {
  const publishableMeta = resource.data?._metadata?.publishable
  return publishableMeta?.published
}

// todo: used in mercure, perhaps we should use the new resource store mapping though? This doesn't require any more fetches to have been made though..
export function getPublishedResourceIri(resourceData: CwaResource): string | null {
  const publishableMetadata = resourceData._metadata?.publishable
  const resourceIri = resourceData['@id']
  // not a publishable resource
  if (!publishableMetadata) {
    return resourceIri
  }
  if (publishableMetadata.published) {
    return resourceIri
  }
  return resourceData.publishedResource || null
}

export function isCwaResource(obj: any): obj is CwaResource {
  if (typeof obj !== 'object') {
    return false
  }
  return obj['@id'] !== undefined && obj['@type'] !== undefined && obj._metadata !== undefined && typeof obj._metadata === 'object'
}

export function isCwaResourceSame(resource1: CwaResource, resource2: CwaResource): boolean {
  const clearAndStringify = (obj: CwaResource): string => {
    const newObj: any = Object.assign({}, obj)
    delete newObj.publishedResource
    delete newObj.draftResource
    delete newObj.modifiedAt
    delete newObj['@context']
    // remove metadata, can include things specific to the resource such as published timestamps
    delete newObj._metadata
    if (getResourceTypeFromIri(newObj['@id']) === CwaResourceTypes.COMPONENT) {
      // remove componentPositions back-reference. If deleting a live resource when a draft is available, we'll receive an
      // update and the draft will now have a component position it didn't have before but is not necessary to know
      delete newObj.componentPositions
    }
    // remove null values
    Object.keys(newObj).forEach(k => newObj[k] === null && delete newObj[k])
    return JSON.stringify(newObj)
  }
  return clearAndStringify(resource1) === clearAndStringify(resource2)
}

export const parentResourceProperties: string[] = ['parentPage', 'parentPageData']

export const resourceTypeToAssociatedResourceProperties: TypeToAssociatedPropertiesMap = {
  [CwaResourceTypes.ROUTE]: ['pageData', 'page'],
  [CwaResourceTypes.PAGE]: ['layout', 'componentGroups', 'parentPage', 'parentPageData'],
  [CwaResourceTypes.PAGE_DATA]: ['page', 'parentPage', 'parentPageData'],
  [CwaResourceTypes.LAYOUT]: ['componentGroups'],
  [CwaResourceTypes.COMPONENT_GROUP]: ['componentPositions'],
  [CwaResourceTypes.COMPONENT_POSITION]: ['component'],
  // draft will always be fetched by default if exists and auth to do, so we just need to fetch the associated published resource - will only be returned if we have auth
  [CwaResourceTypes.COMPONENT]: ['componentGroups', 'publishedResource'],
}
