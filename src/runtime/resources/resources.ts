// The Resources service ($cwa.resources): computed reads of stored resources and the page on screen at each depth.
import { computed, inject, shallowRef } from 'vue'
import type { ComputedRef } from 'vue'
import type { CwaResourcesStoreInterface, ResourcesStore } from '../storage/stores/resources/resources-store'
import { CwaResourceApiStatuses, isNewResource, NEW_RESOURCE_IRI } from '../storage/stores/resources/state'
import type { CwaCurrentResourceInterface } from '../storage/stores/resources/state'
import type { CwaFetcherStoreInterface, FetcherStore } from '../storage/stores/fetcher/fetcher-store'
import type { FetchStatus, NestedJsonStructure } from '../storage/stores/fetcher/state'
import { findManifestNode, manifestDepthPath } from '../storage/stores/fetcher/manifest-utils'
import { encodePathHeader } from '../api/fetcher/path-header'
import {
  CwaResourceTypes,
  getResourceTypeFromIri,
} from './resource-utils'
import type { CwaResource } from './resource-utils'
import type { AddResourceEvent } from '#cwa/admin/resource-stack-manager'

export interface PageLoadStatus {
  resources: (string | undefined)[]
  total: number
  complete: number
  percent: number
}

export interface ViewedVersion {
  iri: string
  apply: (stored: CwaResource) => CwaResource
}

export class Resources {
  private readonly viewedVersion = shallowRef<ViewedVersion>()
  private readonly _resourcesStore: CwaResourcesStoreInterface
  private readonly _fetcherStore: CwaFetcherStoreInterface
  constructor(readonly resourcesStoreDefinition: ResourcesStore, readonly fetcherStoreDefinition: FetcherStore) {
    this._resourcesStore = resourcesStoreDefinition.useStore()
    this._fetcherStore = fetcherStoreDefinition.useStore()
  }

  public get currentIds() {
    return this.resourcesStore.current.currentIds
  }

  public get allIds() {
    return this.resourcesStore.current.allIds
  }

  public isIriPublishableEquivalent(oldIri: string, newIri: string) {
    return this.resourcesStore.isIriPublishableEquivalent(oldIri, newIri)
  }

  public findAllPublishableIris(iri: string) {
    return this.resourcesStore.findAllPublishableIris(iri)
  }

  public getResource(id: string) {
    return computed(() => {
      const stored = this.resourcesStore.getResource(id)
      const viewed = this.viewedVersion.value
      return viewed?.iri === id && stored?.data ? { ...stored, data: viewed.apply(stored.data) } : stored
    })
  }

  /** @internal */
  public get viewedIri() {
    return this.viewedVersion.value?.iri
  }

  /** @internal */
  public viewVersion(version: ViewedVersion | undefined) {
    this.viewedVersion.value = version
  }

  public getChildIris(iri: string, addResourceEvent: undefined | AddResourceEvent) {
    return this.resourcesStore.getChildIris(iri, addResourceEvent)
  }

  public get newResource() {
    return computed(() => this.resourcesStore.getResource(NEW_RESOURCE_IRI))
  }

  public getComponentGroupByReference(reference: string) {
    return this.resourcesStore.componentGroupByReference(reference)
  }

  public get currentResources() {
    return this.resourcesStore.current.currentIds.reduce((obj, id: string) => {
      const idResource = this.getResource(id).value
      if (idResource) {
        obj[id] = idResource
      }
      return obj
    }, {} as {
      [key: string]: CwaCurrentResourceInterface
    })
  }

  private get displayFetchStatus() {
    const fetchingToken = this.fetcherStore.primaryFetch.fetchingToken
    if (fetchingToken) {
      const fetchingStatus = this.fetcherStore.fetches[fetchingToken]
      if (fetchingStatus) {
        const irisByDepth = fetchingStatus.manifest?.irisByDepth
        const pageIri = irisByDepth?.[0]
          ? this.getPageIriFromDepthGroup(irisByDepth[0])
          : this.getPageIriByFetchStatus(fetchingStatus)
        if (pageIri && this.resourcesStore.current.currentIds.includes(pageIri)) {
          const pageResource = this.getResource(pageIri).value
          if (pageResource?.data && pageResource.apiState.status === CwaResourceApiStatuses.SUCCESS) {
            const layoutIri = this.getLayoutIriByFetchStatus(fetchingStatus)
            const layoutReady = !layoutIri || !!(this.getResource(layoutIri).value?.data)
            if (layoutReady) {
              if (irisByDepth?.[0]) {
                const pageDataIri = this.getPageDataIriFromDepthGroup(irisByDepth[0])
                if (pageDataIri && !this.getResource(pageDataIri).value?.data) {
                  return this.fetcherStore.resolvedDisplayFetchStatus
                }
              }
              return fetchingStatus
            }
          }
        }
      }
    }
    return this.fetcherStore.resolvedDisplayFetchStatus
  }

  private get pageLoadResources() {
    const token = this.fetcherStore.primaryFetch.fetchingToken
    if (!token) {
      return
    }
    const fetchStatus = this.fetcherStore.fetches[token]
    if (!fetchStatus) {
      return
    }
    const type = this.getFetchStatusType(fetchStatus)
    if (!type) {
      return
    }

    const resources: (string | undefined)[] = [
      this.getLayoutIriByFetchStatus(fetchStatus),
      this.getPageIriByFetchStatus(fetchStatus),
    ]

    if (type === CwaResourceTypes.ROUTE || type === CwaResourceTypes.PAGE_DATA) {
      resources.push(fetchStatus.path)
    }

    if (type === CwaResourceTypes.ROUTE) {
      const routeResource = this.getResource(fetchStatus.path).value
      if (routeResource) {
        const pageDataIri = routeResource.data?.value?.pageData
        if (pageDataIri) {
          resources.push(pageDataIri)
        }
      }
    }

    return resources
  }

  public get pageLoadProgress(): ComputedRef<PageLoadStatus> {
    return computed<PageLoadStatus>(() => {
      const pageLoadResources = this.pageLoadResources
      if (!pageLoadResources) {
        return {
          resources: [],
          total: 0,
          complete: 0,
          percent: 100,
        }
      }

      const total = pageLoadResources.length
      let complete = 0
      for (const resourceIri of pageLoadResources) {
        if (!resourceIri) {
          continue
        }
        const resource = this.getResource(resourceIri).value
        if (resource?.apiState.status !== CwaResourceApiStatuses.IN_PROGRESS) {
          complete++
        }
      }

      const percent = complete ? Math.round((complete / total) * 100) : 0

      return {
        resources: pageLoadResources,
        total,
        complete,
        percent,
      }
    })
  }

  public isNewResource(iri: string): boolean {
    return isNewResource(iri)
  }

  public getResourceTypeFromIri(iri: string): CwaResourceTypes | undefined {
    return getResourceTypeFromIri(iri)
  }

  public isPageDataResource(iri: string) {
    return computed(() => {
      if (!this.pageData?.value?.data || !iri) {
        return false
      }
      if (getResourceTypeFromIri(iri) !== CwaResourceTypes.COMPONENT) {
        return false
      }
      const allIris = this.findAllPublishableIris(iri)
      for (const iri of allIris) {
        if (Object.values(this.pageData.value.data).includes(iri)) {
          return true
        }
      }
      return false
    })
  }

  private getFetchStatusType(fetchStatus?: FetchStatus): undefined | string {
    if (!fetchStatus) {
      return
    }
    const type = getResourceTypeFromIri(fetchStatus.path)
    if (!type) {
      return
    }
    return type
  }

  private getLayoutIriByFetchStatus(fetchStatus?: FetchStatus): string | undefined {
    if (fetchStatus?.path && this.getFetchStatusType(fetchStatus) === CwaResourceTypes.LAYOUT) {
      const apiState = this.getResource(fetchStatus.path).value?.apiState
      return apiState && 'responseIri' in apiState ? apiState.responseIri : undefined
    }
    const irisByDepth = fetchStatus?.manifest?.irisByDepth
    const pageIri = irisByDepth?.[0]
      ? this.getPageIriFromDepthGroup(irisByDepth[0])
      : this.getPageIriByFetchStatus(fetchStatus)
    if (!pageIri) {
      return
    }
    const pageResource = this.getResource(pageIri).value
    return pageResource?.data?.layout
  }

  private getPageIriFromDepthGroup(group: string[]): string | undefined {
    return group.find(iri => getResourceTypeFromIri(iri) === CwaResourceTypes.PAGE)
  }

  private getPageDataIriFromDepthGroup(group: string[]): string | undefined {
    return group.find(iri => getResourceTypeFromIri(iri) === CwaResourceTypes.PAGE_DATA)
  }

  public pageIriAtDepth(depth?: number): ComputedRef<string | undefined> {
    const d = depth ?? inject<number>('cwa-page-own-depth', 0)
    return computed(() => {
      const fetchStatus = this.displayFetchStatus
      const irisByDepth = fetchStatus?.manifest?.irisByDepth
      if (irisByDepth?.[d]) {
        return this.getPageIriFromDepthGroup(irisByDepth[d])
      }
      if (d === 0) {
        return this.getPageIriByFetchStatus(fetchStatus)
      }
      return undefined
    })
  }

  public pageDataIriOf(iri: string): ComputedRef<string | undefined> {
    return this.pageDataIriAtDepth(this.fetcherStore.iriDepths[iri] ?? 0)
  }

  public positionComponentIri(positionIri: string, depth?: number): ComputedRef<string | undefined> {
    const d = depth ?? inject<number>('cwa-page-own-depth', 0)
    return computed(() => {
      const position = this.getResource(positionIri).value
      const storedComponent = position?.data?.component
      if (!position?.data?._metadata?.isDynamicPosition) {
        return storedComponent
      }
      const manifest = this.displayFetchStatus?.manifest
      const tree = manifest?.resourceTree?.[d]
      const irisAtDepth = manifest?.irisByDepth?.[d]
      const positionNode = tree ? findManifestNode(tree, positionIri) : undefined
      if (!positionNode || !irisAtDepth) {
        return storedComponent
      }
      const storedHeaders = position.apiState && 'headers' in position.apiState ? position.apiState.headers : undefined
      if (storedHeaders?.path === encodePathHeader(manifestDepthPath(irisAtDepth))) {
        return storedComponent
      }
      return positionNode.children[0]?.iri
    })
  }

  public pageDataIriAtDepth(depth?: number): ComputedRef<string | undefined> {
    const d = depth ?? inject<number>('cwa-page-own-depth', 0)
    return computed(() => {
      const fetchStatus = this.displayFetchStatus
      const irisByDepth = fetchStatus?.manifest?.irisByDepth
      if (irisByDepth?.[d]) {
        return this.getPageDataIriFromDepthGroup(irisByDepth[d])
      }
      if (d === 0 && !irisByDepth) {
        return this.getPageDataIriByFetchStatus(fetchStatus)
      }
      return undefined
    })
  }

  public pageAtDepth(depth?: number): ComputedRef<CwaCurrentResourceInterface | undefined> {
    const iriRef = this.pageIriAtDepth(depth)
    return computed(() => {
      const iri = iriRef.value
      return iri ? this.getResource(iri).value : undefined
    })
  }

  public pageDataAtDepth(depth?: number): ComputedRef<CwaCurrentResourceInterface | undefined> {
    const iriRef = this.pageDataIriAtDepth(depth)
    return computed(() => {
      const iri = iriRef.value
      return iri ? this.getResource(iri).value : undefined
    })
  }

  public get depthCount(): ComputedRef<number> {
    return computed(() => {
      return this.displayFetchStatus?.manifest?.irisByDepth?.length ?? 1
    })
  }

  private getPageIriByFetchStatus(fetchStatus?: FetchStatus): string | undefined {
    const type = this.getFetchStatusType(fetchStatus)
    if (!type) {
      return
    }
    if (!fetchStatus?.path) {
      return
    }

    const successResource = this.getResource(fetchStatus.path).value
    if (!successResource) {
      if (type === CwaResourceTypes.PAGE) {
        return fetchStatus.path
      }
      return
    }

    if (type === CwaResourceTypes.PAGE) {
      if (!('iri' in successResource.apiState)) {
        return fetchStatus.path
      }
      return successResource.apiState.responseIri || successResource.apiState.iri || fetchStatus.path
    }

    switch (type) {
      case CwaResourceTypes.PAGE_DATA: {
        return successResource.data?.page
      }
      case CwaResourceTypes.ROUTE: {
        const pageData = successResource.data?.pageData
        if (pageData) {
          const pageDataResource = this.getResource(pageData).value
          return pageDataResource?.data?.page
        }
        return successResource.data?.page
      }
    }
  }

  private getPageDataIriByFetchStatus(fetchStatus?: FetchStatus) {
    const type = this.getFetchStatusType(fetchStatus)
    if (!type) {
      return
    }
    if (!fetchStatus?.path) {
      return
    }
    if (type === CwaResourceTypes.PAGE_DATA) {
      return fetchStatus.path
    }
    const successResource = this.getResource(fetchStatus.path).value
    return type === CwaResourceTypes.ROUTE ? successResource?.data?.pageData : undefined
  }

  public get pageDataIri() {
    return computed(() => this.getPageDataIriByFetchStatus(this.displayFetchStatus))
  }

  public get pageData(): ComputedRef<CwaCurrentResourceInterface | undefined> {
    return computed(() => {
      const pageDataIri = this.pageDataIri.value
      if (!pageDataIri) {
        return
      }
      return this.getResource(pageDataIri).value
    })
  }

  public get pageIri(): ComputedRef<string | undefined> {
    return computed(() => this.getPageIriByFetchStatus(this.displayFetchStatus))
  }

  public get page(): ComputedRef<CwaCurrentResourceInterface | undefined> {
    return computed(() => {
      const pageIri = this.pageIri.value
      if (!pageIri) {
        return
      }
      return this.getResource(pageIri).value
    })
  }

  public get displayResourceTree(): NestedJsonStructure[] | undefined {
    return this.displayFetchStatus?.manifest?.resourceTree
  }

  public get displayPageIri() {
    return computed(() => {
      if (this.isDataPage.value) {
        return this.pageDataIri.value
      }
      return this.pageIri.value
    })
  }

  public get displayPage(): ComputedRef<CwaCurrentResourceInterface | undefined> {
    return computed(() => {
      const displayPageIri = this.displayPageIri.value
      if (!displayPageIri) {
        return
      }
      return this.getResource(displayPageIri).value
    })
  }

  public get layoutIri(): ComputedRef<string | undefined> {
    return computed(() => this.getLayoutIriByFetchStatus(this.displayFetchStatus))
  }

  public get layout(): ComputedRef<CwaCurrentResourceInterface | undefined> {
    return computed(() => {
      const layoutIri = this.layoutIri.value
      if (!layoutIri) {
        return
      }
      return this.getResource(layoutIri).value
    })
  }

  public findPublishedComponentIri(iri: string) {
    return computed(() => {
      return this.resourcesStore.findPublishedComponentIri(iri)
    })
  }

  public findDraftComponentIri(iri: string) {
    return computed(() => {
      return this.resourcesStore.findDraftComponentIri(iri)
    })
  }

  public get getOrderedPositionsForGroup() {
    return this.resourcesStore.getOrderedPositionsForGroup
  }

  public get getPositionSortDisplayNumber() {
    return this.resourcesStore.getPositionSortDisplayNumber
  }

  public getRefreshEndpointsForDelete(iri: string): string[] {
    const refreshEndpoints: string[] = []

    // todo: this is very eager, is there a better way to know if the component is in page data?
    if (this.pageDataIri.value) {
      refreshEndpoints.push(this.pageDataIri.value)
    }

    const allIris = this.resourcesStore.findAllPublishableIris(iri)

    for (const checkIri of allIris) {
      const componentPositions = this.resourcesStore.current.positionsByComponent[checkIri]
      if (!componentPositions) {
        continue
      }
      refreshEndpoints.push(...componentPositions)

      for (const posIri of componentPositions) {
        const positionResource = this.getResource(posIri).value
        if (positionResource?.data?.componentGroup) {
          refreshEndpoints.push(positionResource.data.componentGroup)
        }
      }
    }
    return refreshEndpoints
  }

  public get isLoading(): ComputedRef<boolean> {
    return computed(() => {
      return !this.fetcherStore.fetchesResolved || !!this.resourceLoadStatus.pending
    })
  }

  public get resourceLoadStatus() {
    return this.resourcesStore.resourceLoadStatus
  }

  private get fetcherStore(): CwaFetcherStoreInterface {
    return this._fetcherStore
  }

  private get resourcesStore(): CwaResourcesStoreInterface {
    return this._resourcesStore
  }

  public get usesPageTemplate() {
    return computed(() => !!this.page?.value?.data?.isTemplate)
  }

  public get isDataPage() {
    return computed(() => {
      return this.usesPageTemplate.value && !!this.pageDataIri.value
    })
  }

  public get isDynamicPage() {
    return computed(() => {
      return this.usesPageTemplate.value && !this.pageDataIri.value
    })
  }

  public get hasNewResources() {
    return this.resourcesStore.hasNewResources
  }

  public getPendingResource(iri: string): { resource: CwaResource, path?: string } | undefined {
    return this.resourcesStore.new.byId[iri]
  }
}
