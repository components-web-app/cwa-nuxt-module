// Tracks fetch chains and their resources' status, the displayed page and the route cache.
import { computed, watch, watchEffect } from 'vue'
import type { ComputedRef, WatchStopHandle } from 'vue'
import { consola as logger } from 'consola'
import { storeToRefs } from 'pinia'
import type Mercure from '../mercure/mercure'
import type ApiDocumentation from '../api-documentation'
import type { CwaFetcherStoreInterface, FetcherStore } from '../../storage/stores/fetcher/fetcher-store'
import type {
  AddFetchResourceEvent,
  FinishFetchEvent, ManifestErrorFetchEvent,
  ManifestSuccessFetchEvent,
  SetManifestIrisByDepthEvent,
  StartFetchEvent, StartFetchResponse,
} from '../../storage/stores/fetcher/actions'
import { FinishFetchManifestType } from '../../storage/stores/fetcher/actions'
import type { CwaResourcesStoreInterface, ResourcesStore } from '../../storage/stores/resources/resources-store'
import type { CwaResourceError } from '../../errors/cwa-resource-error'
import { createCwaResourceError } from '../../errors/cwa-resource-error'
import { CwaResourceTypes, getResourceTypeFromIri, isCwaResource } from '../../resources/resource-utils'
import type { CwaResource } from '../../resources/resource-utils'
import { CwaResourceApiStatuses } from '../../storage/stores/resources/state'
import type { CwaResourceApiStateSuccess } from '../../storage/stores/resources/state'
import type { CwaFetchRequestHeaders, CwaFetchResponse } from './fetcher'
import type { FetchAbortReason, FetchStatus, RouteCacheEntry } from '#cwa/storage/stores/fetcher/state'
import { clearError, useError } from 'nuxt/app'
import type { NuxtApp } from 'nuxt/app'

export interface FinishFetchResourceEvent {
  resource: string
  userProvidedIri?: string
  success: boolean
  token: string
  path: string
}

export interface FinishFetchResourceSuccessEvent extends FinishFetchResourceEvent {
  success: true
  fetchResponse: CwaFetchResponse | any
  headers: CwaFetchRequestHeaders
  noSave?: boolean
}

export interface FinishFetchResourceErrorEvent extends FinishFetchResourceEvent {
  success: false
  error?: CwaResourceError
}

export interface StartFetchResourceEvent extends AddFetchResourceEvent {
  noSave?: boolean
}

type _StartFetchEvent = Omit<StartFetchEvent, 'isCurrentSuccessResourcesResolved'>

function isClientErrorStatus(statusCode: number | undefined): boolean {
  return !!statusCode && statusCode >= 400 && statusCode < 500
}

export default class FetchStatusManager {
  private readonly mercure: Mercure
  private readonly apiDocumentation: ApiDocumentation
  private readonly _fetcherStore: CwaFetcherStoreInterface
  private readonly _resourcesStore: CwaResourcesStoreInterface

  private readonly routeCacheLimit: number
  private readonly nuxtApp: NuxtApp
  private readonly incompleteRender: { handler?: () => void } = {}
  private readonly backgroundFetchLastGoodStates = new Map<string, CwaResourceApiStateSuccess>()

  private readonly startStates = new Map<string, CwaResourceApiStateSuccess>()

  constructor(
    fetcherStoreDefinition: FetcherStore,
    mercure: Mercure,
    apiDocumentation: ApiDocumentation,
    resourcesStoreDefinition: ResourcesStore,
    routeCacheLimit: number | undefined,
    nuxtApp: NuxtApp,
  ) {
    this.mercure = mercure
    this.apiDocumentation = apiDocumentation
    this._fetcherStore = fetcherStoreDefinition.useStore()
    this._resourcesStore = resourcesStoreDefinition.useStore()
    this.routeCacheLimit = routeCacheLimit ?? 200
    this.nuxtApp = nuxtApp
  }

  public onIncompleteRender(handler: () => void) {
    this.incompleteRender.handler = handler
  }

  public async getFetchedCurrentResource(iri: string, timeout?: number): Promise<CwaResource | undefined> {
    const { current: { value: { byId: currentById } } } = storeToRefs(this.resourcesStore)
    const currentResource = currentById[iri]
    if (!currentResource) {
      return
    }

    timeout = timeout || 10000
    let stopWatch: WatchStopHandle
    const getResolvedResource = new Promise<CwaResource | undefined>((resolve) => {
      const tooLongTimeout = setTimeout(() => {
        logger.warn(`Timed out ${timeout}ms waiting to fetch current resource '${iri}' in pending API state.`)
        this.incompleteRender.handler?.()
        resolve(undefined)
      }, timeout)

      stopWatch = watchEffect(() => {
        if (currentResource.apiState.status !== CwaResourceApiStatuses.IN_PROGRESS) {
          clearTimeout(tooLongTimeout)
          resolve(currentResource.data)
        }
      })
    })
    const resolvedResource = await getResolvedResource
    // @ts-expect-error
    stopWatch()
    return resolvedResource || currentResource.data
  }

  public startFetch(event: _StartFetchEvent): StartFetchResponse {
    const outgoingFetchingToken = event.isPrimary ? this.fetcherStore.primaryFetch.fetchingToken : undefined
    if (event.isPrimary) {
      this.fetcherStore.resetIriDepths()
    }
    const startFetchStatus = this.fetcherStore.startFetch({ ...event, isCurrentSuccessResourcesResolved: this.isCurrentSuccessResourcesResolved })
    if (event.isPrimary) {
      if (
        startFetchStatus.continue
        && outgoingFetchingToken
        && outgoingFetchingToken !== startFetchStatus.token
        && this.fetchHasDisplayablePage(outgoingFetchingToken)
      ) {
        this.fetcherStore.setDisplayedToken(outgoingFetchingToken)
      }

      const cached = startFetchStatus.continue ? this.getCachedRoute(event.path) : undefined
      if (cached && this.fetcherStore.fetches[startFetchStatus.token]?.manifest) {
        this.setManifestIrisByDepth({ token: startFetchStatus.token, resourceIris: cached.resourceTree })
        this.fetcherStore.finishManifestFetch({ token: startFetchStatus.token, type: FinishFetchManifestType.SUCCESS })
        this.resourcesStore.resetCurrentResources(cached.resourceIris)
        this.fetcherStore.setDisplayedToken(startFetchStatus.token)
      }
      else {
        this.resourcesStore.resetCurrentResources(startFetchStatus.resources)
      }
    }
    return startFetchStatus
  }

  private getCachedRoute(path: string): RouteCacheEntry | undefined {
    const cached = this.fetcherStore.routeCache.get(path)
    if (!cached) {
      return undefined
    }
    const allResourcesPresent = cached.resourceIris.every(iri => !!this.resourcesStore.current.byId?.[iri]?.data)
    if (!allResourcesPresent) {
      return undefined
    }
    cached.lastAccessed = (new Date()).getTime()
    return cached
  }

  private fetchHasDisplayablePage(token: string): boolean {
    const irisByDepth = this.fetcherStore.fetches[token]?.manifest?.irisByDepth
    if (!irisByDepth?.length) {
      return false
    }
    return irisByDepth.every((depthGroup) => {
      const pageIri = depthGroup.find(iri => getResourceTypeFromIri(iri) === CwaResourceTypes.PAGE)
      return !!(pageIri && this.resourcesStore.current.byId?.[pageIri]?.data)
    })
  }

  public startFetchResource({ noSave, ...event }: StartFetchResourceEvent): boolean {
    const addedToFetcherResources = this.fetcherStore.addFetchResource(event)
    if (addedToFetcherResources) {
      const current = this.resourcesStore.current.byId?.[event.resource]
      if (current?.apiState.status === CwaResourceApiStatuses.SUCCESS) {
        const key = this.backgroundFetchKey(event.token, event.resource)
        this.startStates.set(key, { ...current.apiState })
        if (noSave) {
          this.backgroundFetchLastGoodStates.set(key, { ...current.apiState })
        }
      }
      this.resourcesStore.setResourceFetchStatus({ iri: event.resource, isComplete: false, path: event.path, headers: event.headers })
    }
    return addedToFetcherResources
  }

  private backgroundFetchKey(token: string, iri: string): string {
    return JSON.stringify([token, iri])
  }

  private takeBackgroundFetchLastGoodState(token: string, iri: string): CwaResourceApiStateSuccess | undefined {
    const key = this.backgroundFetchKey(token, iri)
    const lastGoodState = this.backgroundFetchLastGoodStates.get(key)
    this.backgroundFetchLastGoodStates.delete(key)
    return lastGoodState
  }

  /** @internal */
  public cancelFetchResource({ token, resource }: { token: string, resource: string }) {
    const key = this.backgroundFetchKey(token, resource)
    const startState = this.startStates.get(key)
    this.startStates.delete(key)
    this.backgroundFetchLastGoodStates.delete(key)
    if (this.fetcherStore.fetches[token]) {
      this.abortFetch(token)
    }
    if (startState) {
      this.resourcesStore.restoreResourceApiState({ iri: resource, apiState: startState })
    }
  }

  public finishFetchResource(event: FinishFetchResourceSuccessEvent | FinishFetchResourceErrorEvent): CwaResource | undefined {
    this.startStates.delete(this.backgroundFetchKey(event.token, event.resource))
    const lastGoodState = this.takeBackgroundFetchLastGoodState(event.token, event.resource)

    if (
      this.resourcesStore.current.byId?.[event.resource]?.apiState.status === CwaResourceApiStatuses.SUCCESS
      && this.resourcesStore.current.byId?.[event.resource]?.apiState.path === event.path
    ) {
      return this.resourcesStore.current.byId?.[event.resource]?.data
    }

    const isCurrent = this.fetcherStore.isCurrentFetchingToken(event.token)
    const fetchStatus = this.fetcherStore.fetches[event.token]

    if (fetchStatus?.abort || !isCurrent) {
      return
    }

    const isPrimaryResource = this.finishFetchShowError(fetchStatus, event.resource)
    const isPrimaryLayout = isPrimaryResource && getResourceTypeFromIri(event.resource) === CwaResourceTypes.LAYOUT
    const showErrorPage = isPrimaryResource && !isPrimaryLayout

    const setFinalResourceFetchError = (error: CwaResourceError | undefined) => {
      if (isPrimaryLayout) {
        logger.warn(`[CWA] The layout '${event.resource}' this page names could not be loaded, so the default layout is shown.`, error)
      }
      if (isPrimaryResource || !isClientErrorStatus(error?.statusCode)) {
        this.incompleteRender.handler?.()
      }
      this.resourcesStore.setResourceFetchError({
        iri: event.resource,
        error,
        isCurrent,
        showErrorPage,
        nuxtApp: this.nuxtApp,
      })
      showErrorPage && error?.statusCode === 404 && this.mercure.connectForMissingPage()
    }

    if (!event.success) {
      if (lastGoodState && !isClientErrorStatus(event.error?.statusCode) && this.resourcesStore.current.byId?.[event.resource]?.data) {
        logger.warn(`[CWA] A background re-fetch of '${event.resource}' failed. Keeping the last loaded data.`, event.error)
        this.resourcesStore.restoreResourceApiState({ iri: event.resource, apiState: lastGoodState })
        return
      }
      setFinalResourceFetchError(event.error)
      return
    }

    const cwaResource = event.fetchResponse._data

    if (!isCwaResource(cwaResource)) {
      const error = createCwaResourceError(new Error(`Not Saved. The response was not a valid CWA Resource. (${event.resource})`))
      setFinalResourceFetchError(error)
      logger.error('[CWA FETCH ERROR: Not a valid CWA resource]', event.resource, cwaResource)
      return
    }

    if (this.finishFetchShowError(fetchStatus, event.resource)) {
      this.nuxtApp.runWithContext(() => {
        const currentError = useError()
        if (currentError.value?.error) clearError()
      })
    }

    this.mercure.observeExpiry(event.resource, event.fetchResponse.headers)
    const linkHeader = event.fetchResponse.headers.get('link')
    if (linkHeader) {
      this.mercure.setMercureHubFromLinkHeader(linkHeader)
      this.apiDocumentation.setDocsPathFromLinkHeader(linkHeader)
    }

    if (!event.noSave) {
      if (event.userProvidedIri) {
        cwaResource['@id'] = event.userProvidedIri
      }
      logger.debug(`Save resource with ID '${cwaResource['@id']}'`, cwaResource)
      this.resourcesStore.saveResource({
        resource: cwaResource,
      })
    }

    this.resourcesStore.setResourceFetchStatus({
      responseIri: cwaResource['@id'],
      iri: event.resource,
      isComplete: true,
      headers: event.headers,
      path: event.path,
    })

    return cwaResource
  }

  public async finishFetch(event: FinishFetchEvent): Promise<void> {
    await this.waitForFetchChainToComplete(event.token)
    this.fetcherStore.finishFetch(event)
    this.enforceRouteCacheLimit()
  }

  private enforceRouteCacheLimit(): void {
    const routeCache = this.fetcherStore.routeCache
    if (this.routeCacheLimit <= 0 || routeCache.size <= this.routeCacheLimit) {
      return
    }
    const protectedPaths = this.activeRoutePaths()
    const evictionQueue = [...routeCache.entries()]
      .filter(([path]) => !protectedPaths.has(path))
      .sort((a, b) => a[1].lastAccessed - b[1].lastAccessed)

    const protectedIris = new Set([
      ...this.resourcesStore.current.currentIds,
      ...Object.values(this.fetcherStore.fetches).flatMap(fetchStatus => fetchStatus.resources),
    ])

    while (routeCache.size > this.routeCacheLimit && evictionQueue.length) {
      const [path] = evictionQueue.shift()!
      this.resourcesStore.evictResources(this.fetcherStore.uncacheRoute(path).filter(iri => !protectedIris.has(iri)))
    }
  }

  private activeRoutePaths(): Set<string> {
    const paths = new Set<string>()
    const { fetchingToken, successToken, displayedToken } = this.fetcherStore.primaryFetch
    for (const token of [fetchingToken, successToken, displayedToken]) {
      const path = token ? this.fetcherStore.fetches[token]?.path : undefined
      if (path) {
        paths.add(path)
      }
    }
    return paths
  }

  private finishFetchShowError(fetchStatus: FetchStatus | undefined, eventResource: string) {
    return !!fetchStatus?.isPrimary && fetchStatus?.path === eventResource
  }

  private computedFetchChainComplete(token: string): ComputedRef<boolean> {
    return computed(() => {
      const resolvingResponse = this.fetcherStore.isFetchResolving(token)
      if (resolvingResponse.resolving) {
        return false
      }

      if (resolvingResponse.fetchStatus?.abort) {
        return true
      }

      const resources = resolvingResponse.fetchStatus?.resources
      if (!resources) {
        return false
      }

      return !this.resourcesStore.resourcesApiStateIsPending(resources)
    })
  }

  private async waitForFetchChainToComplete(token: string): Promise<void> {
    let fetchChainCompletePromiseResolver: () => void
    const fetchChainCompletePromise = new Promise<void>((resolve) => {
      fetchChainCompletePromiseResolver = resolve
    })

    const computedFetchChainComplete = this.computedFetchChainComplete(token)

    const callback = (isFetchChainComplete: boolean | undefined) => {
      if (isFetchChainComplete === true) {
        fetchChainCompletePromiseResolver()
      }
    }
    const stopWatch = watch(computedFetchChainComplete, callback, {
      immediate: true,
    })
    await fetchChainCompletePromise
    stopWatch()
  }

  public setManifestIrisByDepth(event: SetManifestIrisByDepthEvent): void {
    this.fetcherStore.setManifestIrisByDepth(event)
  }

  public getDepthForIri(iri: string): number | undefined {
    return this.fetcherStore.iriDepths[iri]
  }

  public getPathForDepth(depth: number): string | undefined {
    return this.fetcherStore.depthPaths[depth]
  }

  public registerIriDepth(iri: string, depth: number): void {
    this.fetcherStore.registerIriDepth({ iri, depth })
  }

  public liveFor(iri: string) {
    return this.mercure.liveFor(iri)
  }

  public getCollectionQueryParameters(iri: string): string[] | undefined {
    return this.fetcherStore.collectionQueryParameters[iri]
  }

  public setCollectionQueryParameters(iri: string, queryParameters: string[]): void {
    this.fetcherStore.setCollectionQueryParameters({ iri, queryParameters })
  }

  public finishManifestFetch(event: ManifestSuccessFetchEvent | ManifestErrorFetchEvent): void {
    this.fetcherStore.finishManifestFetch(event)
  }

  public isCurrentFetchingToken(token: string) {
    return this.fetcherStore.isCurrentFetchingToken(token)
  }

  public abortFetch(token: string, reason?: FetchAbortReason) {
    return this.fetcherStore.abortFetch({ token, reason })
  }

  // todo: test
  public clearPrimaryFetch() {
    this.fetcherStore.primaryFetch.successToken = undefined
    this.fetcherStore.primaryFetch.fetchingToken = undefined
    this.fetcherStore.primaryFetch.displayedToken = undefined
  }

  public get primaryFetchPath(): string | undefined {
    return this.fetcherStore.primaryFetchPath
  }

  public get missingPage(): string | undefined {
    const iri = this.primaryFetchPath
    const apiState = iri ? this.resourcesStore.current.byId?.[iri]?.apiState : undefined
    return apiState?.status === CwaResourceApiStatuses.ERROR && apiState.error?.statusCode === 404 ? iri : undefined
  }

  public get isCurrentSuccessResourcesResolved(): boolean {
    const successFetchStatus = this.fetcherStore.resolvedSuccessFetchStatus
    if (!successFetchStatus) {
      return false
    }
    return this.resourcesStore.isFetchStatusResourcesResolved(successFetchStatus)
  }

  private get fetcherStore(): CwaFetcherStoreInterface {
    return this._fetcherStore
  }

  private get resourcesStore(): CwaResourcesStoreInterface {
    return this._resourcesStore
  }
}
