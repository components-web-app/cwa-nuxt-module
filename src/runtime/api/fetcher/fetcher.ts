// Fetches routes, manifests and resources with their nested resources and request headers.
import type { LocationQuery, RouteLocationNormalizedLoaded, Router } from 'vue-router'
import type { FetchResponse } from 'ofetch'
import {
  CwaResourceTypes,
  getResourceTypeFromIri, ResourceTypeFromIri,
  resourceTypeToAssociatedResourceProperties,
} from '../../resources/resource-utils'
import type {
  CwaResource,
} from '../../resources/resource-utils'
import { FinishFetchManifestType } from '../../storage/stores/fetcher/actions'
import { createCwaResourceError } from '../../errors/cwa-resource-error'
import type { CwaResourcesStoreInterface, ResourcesStore } from '../../storage/stores/resources/resources-store'
import type { NestedJsonStructure } from '../../storage/stores/fetcher/state'
import { flattenManifestNode } from '../../storage/stores/fetcher/manifest-utils'
import type CwaFetch from './cwa-fetch'
import type FetchStatusManager from './fetch-status-manager'
import { isCwaRoute } from '../../resources/cwa-route'
import { primaryFetchIri } from '../../resources/primary-fetch-iri'
import preloadHeaders from './preload-headers'
import { mergeQueryIntoPath } from './query-utils'
import { encodePathHeader } from './path-header'

export interface FetchResourceEvent {
  path: string
  token?: string
  manifestPath?: string
  preload?: string[]
  shallowFetch?: boolean | 'noexist'
  noSave?: boolean
  isPrimary?: boolean
  iri?: string
  background?: boolean
  pageQuery?: LocationQuery
}

export interface FetchManifestEvent {
  manifestPath: string
  token: string
  routeChecked?: Promise<void>
  background?: boolean
  pageQuery?: LocationQuery
}

export interface FetchEvent {
  path: string
  noQuery?: boolean
  preload?: string[]
  background?: boolean
  primary?: boolean
}

export interface CwaFetchRequestHeaders {
  path?: string
  preload?: string
}

export type CwaFetchResponse = FetchResponse<CwaResource | undefined>

export interface CwaFetchResponseRaw {
  response: Promise<CwaFetchResponse>
  headers: CwaFetchRequestHeaders
}

interface FetchBatchEvent {
  paths: string[]
  token?: string
  noSave?: boolean
  shallowFetch?: boolean | 'noexist'
  background?: boolean
  pageQuery?: LocationQuery
}

interface FetchNestedResourcesEvent {
  resource: CwaResource
  token: string
  noSave: boolean
  onlyIfNoExist?: boolean
  background?: boolean
  pageQuery?: LocationQuery
}

export default class Fetcher {
  private readonly _store: CwaResourcesStoreInterface
  constructor(
    private readonly cwaFetch: CwaFetch,
    private fetchStatusManager: FetchStatusManager,
    private router: Router,
    resourcesStoreDefinition: ResourcesStore,
    private readonly isServer = false,
    private readonly followsRedirects: (route: CwaResource) => boolean = () => true,
  ) {
    this._store = resourcesStoreDefinition.useStore()
  }

  private reads = new AbortController()

  private waitingReads = 0

  /** @internal */
  public cancelReads(): boolean {
    if (!this.waitingReads) {
      return false
    }
    this.reads.abort()
    this.reads = new AbortController()
    return true
  }

  private isCancelledRead(error: unknown, reads: AbortController): boolean {
    return reads.signal.aborted && (error as { cause?: unknown } | undefined)?.cause === reads.signal.reason
  }

  public async fetchRoute(route: RouteLocationNormalizedLoaded): Promise<CwaResource | undefined> {
    if (!isCwaRoute(route)) {
      if (route.meta.cwa?.layout) {
        return await this.fetchResource({
          path: `${ResourceTypeFromIri.getPathPrefix() || ''}/_/layouts/${encodeURIComponent(route.meta.cwa.layout)}`,
          isPrimary: true,
          pageQuery: route.query,
        })
      }
      this.fetchStatusManager.clearPrimaryFetch()
      return
    }
    const iri = primaryFetchIri(route)
    const fetch = route.meta.cwa?.fetch
    const manifestPath = typeof fetch === 'object'
      ? fetch.manifestPath
      : `${ResourceTypeFromIri.getPathPrefix() || ''}/_/resource_manifest/${getResourceTypeFromIri(iri) === CwaResourceTypes.ROUTE ? route.path : iri.split('/').pop()}`

    return await this.fetchResource({
      path: iri,
      isPrimary: true,
      manifestPath,
      pageQuery: route.query,
    })
  }

  /** @internal */
  public get missingPage() {
    return this.fetchStatusManager.missingPage
  }

  /** @internal */
  public async reloadPage() {
    const resource = await this.fetchRoute(this.router.currentRoute.value)
    if (resource?.redirectPath && this.followsRedirects(resource)) {
      await this.router.replace(resource.redirectPath)
    }
  }

  public async fetchResource({ path, token, manifestPath, preload, shallowFetch, noSave, isPrimary, iri: userProvidedIri, background, pageQuery }: FetchResourceEvent): Promise<CwaResource | undefined> {
    const iri = (userProvidedIri || path.split('?')[0]) as string
    const startFetchResult = this.fetchStatusManager.startFetch({
      path,
      token,
      isPrimary,
      manifestPath,
    })

    if (!startFetchResult.continue) {
      return this.fetchStatusManager.getFetchedCurrentResource(path)
    }

    let manifestPromise: Promise<void> | undefined
    let releaseManifest: (() => void) | undefined
    if (manifestPath) {
      const routeChecked = this.isServer && isPrimary && getResourceTypeFromIri(iri) === CwaResourceTypes.ROUTE
        ? new Promise<void>((resolve) => {
            releaseManifest = resolve
          })
        : undefined
      manifestPromise = this.fetchManifest({ token: startFetchResult.token, manifestPath, routeChecked, background, pageQuery })
    }

    const fetchEvent = {
      path,
      preload,
    }

    const continueToFetchResource = this.fetchStatusManager.startFetchResource({
      resource: iri,
      token: startFetchResult.token,
      path: path,
      headers: this.createRequestHeaders(fetchEvent),
      noSave,
    })

    if (!continueToFetchResource) {
      releaseManifest?.()
      return this.fetchStatusManager.getFetchedCurrentResource(path)
    }

    const finishFetchResourceEvent = {
      resource: iri,
      userProvidedIri,
      token: startFetchResult.token,
    }
    let cwaFetchRaw: CwaFetchResponseRaw
    let resource: CwaResource | undefined
    const reads = this.reads
    try {
      const collectionIri = path.split('?')[0] as string
      const knownQueryParameters = this.fetchStatusManager.getCollectionQueryParameters(collectionIri) !== undefined
      cwaFetchRaw = this.fetch({ ...fetchEvent, background, ...(isPrimary ? { primary: true } : {}) }, pageQuery)
      let fetchResponse = await cwaFetchRaw.response
      const queryParameters = fetchResponse?._data?._metadata?.collection?.queryParameters
      if (Array.isArray(queryParameters)) {
        this.fetchStatusManager.setCollectionQueryParameters(collectionIri, queryParameters)
        if (!knownQueryParameters && this.requestPath(path, pageQuery) !== path) {
          cwaFetchRaw = this.fetch({ ...fetchEvent, background, ...(isPrimary ? { primary: true } : {}) }, pageQuery)
          fetchResponse = await cwaFetchRaw.response
        }
      }
      resource = this.fetchStatusManager.finishFetchResource({
        ...finishFetchResourceEvent,
        success: true,
        fetchResponse,
        headers: cwaFetchRaw.headers,
        noSave,
        path: path,
      })
    }
    catch (error: any) {
      if (this.isCancelledRead(error, reads)) {
        this.fetchStatusManager.cancelFetchResource(finishFetchResourceEvent)
      }
      else {
        this.fetchStatusManager.finishFetchResource({
          ...finishFetchResourceEvent,
          success: false,
          error: createCwaResourceError(error),
          path: path,
        })
      }
    }

    const doRedirect = this.fetchStatusManager.primaryFetchPath === path
      && getResourceTypeFromIri(iri) === CwaResourceTypes.ROUTE
      && resource?.redirectPath
      && this.followsRedirects(resource)

    if (doRedirect) {
      this.fetchStatusManager.abortFetch(startFetchResult.token, 'redirect')
    }
    releaseManifest?.()
    if (!doRedirect && resource && shallowFetch !== true) {
      if (manifestPromise) {
        await manifestPromise
      }
      await this.fetchAssociatedResources({ resource, token: startFetchResult.token, noSave: !!noSave, onlyIfNoExist: shallowFetch === 'noexist', background, pageQuery })
    }

    if (!token) {
      await this.fetchStatusManager.finishFetch({
        token: startFetchResult.token,
      })
    }
    return resource
  }

  private async fetchManifest(event: FetchManifestEvent): Promise<void> {
    try {
      const result = this.fetch({
        path: event.manifestPath,
        background: event.background,
      })
      const response = await result.response
      await event.routeChecked
      const resourceTree: NestedJsonStructure[] = response._data?.resource_iris || []
      if (this.fetchStatusManager.isCurrentFetchingToken(event.token)) {
        this.fetchStatusManager.setManifestIrisByDepth({ token: event.token, resourceIris: resourceTree })
        const flatPaths = resourceTree.flatMap(flattenManifestNode)
        if (flatPaths.length) {
          await this.fetchBatch({ paths: flatPaths, token: event.token, background: event.background, pageQuery: event.pageQuery })
        }
      }
      this.fetchStatusManager.finishManifestFetch({
        type: FinishFetchManifestType.SUCCESS,
        token: event.token,
      })
    }
    catch (error: any) {
      this.fetchStatusManager.finishManifestFetch({
        type: FinishFetchManifestType.ERROR,
        token: event.token,
        error: createCwaResourceError(error),
      })
    }
  }

  private fetchAssociatedResources({ resource, token, noSave, onlyIfNoExist, background, pageQuery }: FetchNestedResourcesEvent): undefined | Promise<(CwaResource | undefined)[]> {
    const iri = resource['@id']
    const type = getResourceTypeFromIri(iri)
    if (!type) {
      return
    }
    let nestedIris = []
    const associatedPropertiesToFetch = resourceTypeToAssociatedResourceProperties[type]
    for (const prop of associatedPropertiesToFetch) {
      let propIris = resource[prop]
      if (!propIris) {
        continue
      }
      if (Array.isArray(propIris)) {
        for (const value of propIris) {
          const iri = typeof value === 'string' ? value : value?.['@id']
          if (iri) nestedIris.push(iri)
        }
      }
      else {
        // todo test - otherwise client-side auth will get the draft instead
        if (prop === 'publishedResource') {
          propIris += '?published=true'
        }
        nestedIris.push(propIris)
      }
    }

    if (onlyIfNoExist) {
      nestedIris = nestedIris.filter(iri => !this.resourcesStore.current.currentIds.includes(iri))
      if (!nestedIris.length) {
        return
      }
    }

    const parentDepth = this.fetchStatusManager.getDepthForIri(iri)
    if (parentDepth !== undefined) {
      for (const nestedIri of nestedIris) {
        this.fetchStatusManager.registerIriDepth(nestedIri, parentDepth)
      }
    }

    return this.fetchBatch({ paths: nestedIris, token, noSave, background, pageQuery })
  }

  public fetchBatch({ paths, token, noSave, shallowFetch, background, pageQuery }: FetchBatchEvent): Promise<(CwaResource | undefined)[]> {
    const promises = []
    for (const path of paths) {
      const pathPromise: Promise<(CwaResource | undefined)> = new Promise((resolve) => {
        this.fetchResource({ path, token, noSave, shallowFetch, background, pageQuery })
          .then((resource: CwaResource | undefined) => {
            resolve(resource)
          })
          .catch(() => {
            resolve(undefined)
          })
      })
      promises.push(pathPromise)
    }
    return Promise.all(promises)
  }

  public fetch(event: FetchEvent, pageQuery?: LocationQuery): CwaFetchResponseRaw {
    const url = event.noQuery ? event.path : this.requestPath(event.path, pageQuery)
    const headers = this.createRequestHeaders(event)
    const signal = this.isServer ? undefined : this.reads.signal
    const response = this.cwaFetch.fetch.raw<any>(url, {
      headers,
      ...(event.background ? { background: true } : {}),
      ...(event.primary ? { primary: true } : {}),
      ...(signal ? { signal } : {}),
    })
    if (signal) {
      this.waitingReads++
      const settled = () => {
        this.waitingReads--
      }
      Promise.resolve(response).then(settled, settled)
    }
    return {
      response,
      headers,
    }
  }

  private requestPath(path: string, pageQuery = this.router.currentRoute.value?.query): string {
    const queryParameters = this.fetchStatusManager.getCollectionQueryParameters(path.split('?')[0] as string)
    if (!queryParameters?.length || !pageQuery) {
      return path
    }
    return mergeQueryIntoPath(path, Object.fromEntries(Object.entries(pageQuery).filter(([key]) => queryParameters.includes(key))))
  }

  private createRequestHeaders(event: FetchEvent): Record<string, string> {
    let preload = event.preload
    if (!preload) {
      const resourceType = getResourceTypeFromIri(event.path)
      if (resourceType) {
        preload = preloadHeaders[resourceType]
      }
    }
    const requestHeaders: Record<string, string> = {}
    if (this.fetchStatusManager.primaryFetchPath) {
      const prefix = ResourceTypeFromIri.getPathPrefix() || ''
      const routePathPrefix = `${prefix}/_/routes/`

      const iri = event.path.split('?')[0] ?? event.path
      const depth = this.fetchStatusManager.getDepthForIri(iri)
      const depthPath = depth !== undefined ? this.fetchStatusManager.getPathForDepth(depth) : undefined

      if (depthPath !== undefined) {
        requestHeaders.path = depthPath
      }
      else {
        // todo: test we replace the /_/routes prefix
        const primaryFetchPath = this.fetchStatusManager.primaryFetchPath
        if (primaryFetchPath.indexOf(routePathPrefix) === 0) {
          requestHeaders.path = primaryFetchPath.substring(routePathPrefix.length)
        }
        else {
          requestHeaders.path = primaryFetchPath
        }
      }
      requestHeaders.path = encodePathHeader(requestHeaders.path)!
    }
    if (preload) {
      requestHeaders.preload = preload.join(',')
    }
    return requestHeaders
  }

  private get resourcesStore() {
    return this._store
  }
}
