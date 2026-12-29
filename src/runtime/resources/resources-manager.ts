// The ResourcesManager service ($cwa.resourcesManager): creates, updates, deletes and orders resources through the API.
import { carryTypingToLive, changedContentOf, editedIri, forgetEditedIri } from './model-editors'
import { computed, nextTick, reactive, ref, shallowReactive, watch } from 'vue'
import type { App, ComputedRef, Ref } from 'vue'
import type { FetchError } from 'ofetch'
import set from 'lodash-es/set'
import unset from 'lodash-es/unset'
import mergeWith from 'lodash-es/mergeWith'
import isArray from 'lodash-es/isArray'
import type { CwaResourcesStoreInterface, ResourcesStore } from '../storage/stores/resources/resources-store'
import type CwaFetch from '../api/fetcher/cwa-fetch'
import type FetchStatusManager from '../api/fetcher/fetch-status-manager'
import { encodePathHeader } from '../api/fetcher/path-header'
import type { DeleteResourceEvent, SaveNewResourceEvent, SaveResourceEvent } from '../storage/stores/resources/actions'
import type { CwaErrorStoreInterface, ErrorStore } from '../storage/stores/error/error-store'
import type { CwaErrorEvent } from '../storage/stores/error/state'
import {
  CwaResourceTypes,
  getPublishedResourceIri,
  getPublishedResourceState,
  getResourceTypeFromIri,
} from './resource-utils'
import type { CwaResource } from './resource-utils'
import { NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'
import { keyedQueue } from './keyed-queue'
import { createEditHolds, liveVersionKey } from './edit-holds'
import type { BusyReason } from './edit-holds'
import type Fetcher from '#cwa/api/fetcher/fetcher'
import type { AddResourceEvent, ResourceStackItem } from '#cwa/admin/resource-stack-manager'
import type Admin from '#cwa/admin/admin'
import { CwaEvents, unlessStopped } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'
import type { Resources } from '#cwa/resources/resources'

interface DeleteApiResourceEvent {
  iri?: string
  endpoint: string
  requestCompleteFn?: (resource?: CwaResource) => void | Promise<void>
  saveCompleteFn?: (resource?: CwaResource) => void | Promise<void>
  refreshEndpoints?: string[]
  /** @internal */
  reportErrors?: false
}

interface DataApiResourceEvent extends DeleteApiResourceEvent {
  data: any
  source?: string
  headers?: Record<string, string>
  onRequest?: (iri: string, done?: Promise<{ resource?: CwaResource, error?: FetchError<any> }>) => void
  /** @internal */
  retry?: () => unknown
  /** @internal */
  onHeld?: () => void
  /** @internal */
  onScreen?: true
}

export type ApiResourceEvent = DataApiResourceEvent | DeleteApiResourceEvent

type RequestHeaders = Record<string, string>

interface ComponentGroupOrder {
  componentGroup: string
  sortValues: Record<string, number>
}

interface RequestOptions {
  headers: RequestHeaders
  method: 'POST' | 'PATCH' | 'DELETE' | 'GET'
  body?: any
}

export type { BusyReason }

export type SendOutcome<T> = { ok: true, body: T | undefined } | { ok: false, error: FetchError<any> }

export class ResourcesManager {
  private readonly cwaFetch: CwaFetch
  private readonly fetchStatusManager: FetchStatusManager
  private readonly pendingUpdates = shallowReactive(new Map<string, Set<(keepConflict?: boolean) => unknown>>())
  private readonly groupWrites = keyedQueue<string>()
  private readonly versionedWrites = keyedQueue<string>()
  private readonly inFlight = shallowReactive(new Map<string, Set<Promise<void>>>())
  private readonly failedRequests = new Map<string, number>()
  private readonly editHolds = createEditHolds(liveVersionKey(iri => this.resourcesStore.getResource(iri)?.data))
  private requestsInProgress = reactive<{ [source: string]: { [id: string]: { event: ApiResourceEvent, args: [string, RequestOptions] } } }>({})
  private readonly reqCount = ref(0)
  private readonly _addResourceEvent: Ref<undefined | AddResourceEvent> = ref()
  private _requestCount?: ComputedRef<number>
  private readonly _resourcesStore: CwaResourcesStoreInterface
  private readonly _errorStore: CwaErrorStoreInterface
  private readonly preconditionFailedHandlers = new Set<(event: ApiResourceEvent, iri: string, resource: CwaResource) => boolean>()
  private readonly writeSucceededHandlers = new Set<(event: DataApiResourceEvent) => void>()

  constructor(
    cwaFetch: CwaFetch,
    resourcesStoreDefinition: ResourcesStore,
    fetchStatusManager: FetchStatusManager,
    errorStoreDefinition: ErrorStore,
    private readonly fetcher: Fetcher,
    private readonly admin: Admin,
    private readonly resources: Resources,
    private readonly vueApp: App,
  ) {
    this.cwaFetch = cwaFetch
    this._resourcesStore = resourcesStoreDefinition.useStore()
    this.fetchStatusManager = fetchStatusManager
    this._errorStore = errorStoreDefinition.useStore()
    watch(this.reqCount, (newValue) => {
      if (newValue >= 10000) {
        this.reqCount.value = 0
      }
    })
  }

  public mergeNewResources() {
    const { missingPage } = this.fetchStatusManager
    if (missingPage && this.resourcesStore.new.byId[missingPage]) {
      this.fetcher.reloadPage()
      return
    }
    this.resourcesStore.mergeNewResources()
    this.admin.redrawFocus()
  }

  public get requestCount() {
    if (this._requestCount) {
      return this._requestCount
    }
    this._requestCount = computed(() => Object.values(this.requestsInProgress).reduce((count, reqs) => count + Object.values(reqs).length, 0))
    return this._requestCount
  }

  public getWaitForRequestPromise(endpoint: string, property: string, source?: string) {
    const hasRequestConflict = () => {
      for (const sourceReqs of Object.values(this.requestsInProgress)) {
        for (const req of Object.values(sourceReqs)) {
          if (req.event.endpoint === endpoint) {
            if ('data' in req.event) {
              return req.event.data?.[property] && (!source || req.event.source !== source)
            }
            return true
          }
        }
      }
      return false
    }
    return new Promise<void>((resolve) => {
      if (!hasRequestConflict()) {
        resolve()
        return
      }
      const unwatch = watch(this.requestsInProgress, () => {
        if (hasRequestConflict()) {
          return
        }
        unwatch()
        resolve()
      })
    })
  }

  // @internal
  public registerPendingUpdate(iri: string, flush: (keepConflict?: boolean) => unknown) {
    const flushes = this.pendingUpdates.get(iri) ?? new Set()
    flushes.add(flush)
    this.pendingUpdates.set(iri, flushes)
    return () => {
      flushes.delete(flush)
      if (!flushes.size && this.pendingUpdates.get(iri) === flushes) {
        this.pendingUpdates.delete(iri)
      }
    }
  }

  // @internal
  public async flushPendingUpdates() {
    await Promise.all([...this.pendingUpdates.values()].flatMap(flushes => [...flushes]).map(flush => flush(false)))
  }

  /** @internal */
  public setFieldState(iri: string, field: string, state: CwaFieldState | undefined) {
    this.resourcesStore.setFieldState({ iri, field, state })
  }

  /** @internal */
  public isUpdating(iri: string) {
    return this.pendingUpdates.has(iri) || this.groupWrites.has(iri) || this.inFlight.has(iri)
  }

  // @internal
  public groupWritesSettled(groupIri: string) {
    return this.groupWrites.settled(groupIri)
  }

  /** @internal */
  public holdEdits(iri: string, reason: BusyReason) {
    return this.editHolds.hold(iri, reason)
  }

  private publishHeld(event: DataApiResourceEvent, release?: () => void) {
    release?.()
    event.onHeld?.()
  }

  /** @internal */
  public isBusy(iri: string): BusyReason | false {
    return this.editHolds.isBusy(iri)
  }

  private trackInFlight(iri: string) {
    let done!: () => void
    const request = new Promise<void>((resolve) => {
      done = resolve
    })
    const requests = this.inFlight.get(iri) ?? new Set()
    requests.add(request)
    this.inFlight.has(iri) || this.inFlight.set(iri, requests)
    return (failed = false) => {
      failed && this.failedRequests.set(iri, this.failuresOf(iri) + 1)
      done()
      requests.delete(request)
      if (!requests.size && this.inFlight.get(iri) === requests) {
        this.inFlight.delete(iri)
      }
    }
  }

  /** @internal */
  public trackSave(iri: string) {
    return this.trackInFlight(iri)
  }

  private failuresOf(iri: string) {
    return this.failedRequests.get(iri) ?? 0
  }

  /** @internal */
  public async settleUpdates(iri: string, keepConflict = true) {
    const failures = this.failuresOf(iri)
    await Promise.all([...(this.pendingUpdates.get(iri) ?? [])].map(flush => flush(keepConflict)))
    let requests: Set<Promise<void>> | undefined
    while ((requests = this.inFlight.get(iri))) {
      await Promise.all(requests)
    }
    return this.failuresOf(iri) === failures
  }

  /** @internal */
  public async settleEverything() {
    const settled = new Set<string>()
    let next: string[]
    while ((next = [...new Set([...this.pendingUpdates.keys(), ...this.inFlight.keys()])].filter(iri => !settled.has(iri))).length) {
      next.forEach(iri => settled.add(iri))
      await Promise.all(next.map(iri => this.settleUpdates(iri, false)))
    }
  }

  /** @internal */
  public async settleAll(iri: string) {
    const settled = new Set<string>()
    let next: string[]
    while ((next = this.resourcesStore.findAllPublishableIris(iri).filter(at => !settled.has(at))).length) {
      next.forEach(at => settled.add(at))
      await Promise.all(next.map(at => this.settleUpdates(at, false)))
    }
  }

  private async holdsFailedSave(iri: string) {
    const held = this.resourcesStore.findAllPublishableIris(iri)
      .map(at => [at, this.resourcesStore.getResource(at)?.fieldStates ?? {}] as const)
      .filter(([, states]) => Object.values(states).some(({ status }) => status === 'error' || status === 'conflict'))
    if (!held.length) {
      return false
    }
    const { holdsFailedSave } = await import('../admin/saving/field-states')
    const $cwa = this.vueApp.config.globalProperties.$cwa
    return held.some(([at, states]) => holdsFailedSave($cwa, at, states))
  }

  public createResource(event: DataApiResourceEvent) {
    const args: [string, RequestOptions] = [
      event.endpoint,
      { ...this.requestOptions('POST'), body: event.data },
    ]
    let error: FetchError<any> | undefined
    const request = this.doResourceRequest(event, args, undefined, undefined, (failure) => {
      error = failure
    })
    event.onRequest?.(event.endpoint, request.then(resource => ({ resource, error })))
    return request
  }

  private async confirm(action: 'delete' | 'discard', iri?: string) {
    const { confirmResourceAction } = await import('../admin/dialogs/resource-confirm')
    return confirmResourceAction(this.vueApp, action, iri)
  }

  private getEndpointForIri(iri: string) {
    const resource = this.resourcesStore.getResource(iri)?.data
    if (!resource) {
      return iri
    }
    const publishedState = getPublishedResourceState({ data: resource })
    if (publishedState === undefined) {
      return iri
    }
    return `${iri}?published=${publishedState}`
  }

  public async deleteResource(event: ApiResourceEvent, force = false) {
    if (!force && !await this.confirm('delete', event.endpoint)) {
      return false
    }
    return this.versioned(event, event.endpoint, () => this.doResourceRequest(event, [
      this.getEndpointForIri(event.endpoint),
      this.withVersion(this.requestOptions('DELETE'), event.endpoint),
    ]))
  }

  private versionOf(iri: string) {
    const version = this.resourcesStore.getResource(iri)?.data?._metadata?.version
    return typeof version === 'number' ? version : undefined
  }

  private withVersion(options: RequestOptions, iri: string) {
    const version = this.versionOf(iri)
    if (version !== undefined) {
      options.headers['If-Match'] = `"${version}"`
    }
    return options
  }

  private versioned<T>(event: ApiResourceEvent, iri: string, send: (waited: boolean) => Promise<T>): Promise<T> {
    if (('data' in event && event.data instanceof FormData) || this.versionOf(iri) === undefined) {
      return send(false)
    }
    const stored = this.resourcesStore.getResource(iri)?.data?.publishedResource
    return this.versionedWrites.run(typeof stored === 'string' ? stored : iri, send)
  }

  public removeResource(event: DeleteResourceEvent) {
    return this.resourcesStore.deleteResource(event)
  }

  public updateResource(event: DataApiResourceEvent): ReturnType<ResourcesManager['sendUpdate']> {
    return this.update(event)
  }

  private async update(event: DataApiResourceEvent, hold?: () => void): ReturnType<ResourcesManager['sendUpdate']> {
    if (hold || event.data instanceof FormData || !event.data || !('publishedAt' in event.data)) {
      return this.applyUpdate(event, hold)
    }
    const targetIri = (event.iri || event.endpoint).split('?')[0] as string
    const release = this.holdEdits(targetIri, 'publishing')
    try {
      const publishedAt = event.data.publishedAt
      if (!publishedAt) {
        return await this.applyUpdate(event, release)
      }
      const stored = this.resourcesStore.getResource(targetIri)?.data?.publishedResource
      const action = { name: 'publish' as const, iri: typeof stored === 'string' ? stored : targetIri, targetIri, ...(publishedAt !== 'now' ? { at: String(publishedAt) } : {}) }
      const published = await this.events.run(action, () => this.applyUpdate(event, release), { refused: result => !result }).catch(unlessStopped(undefined))
      if (published) {
        const { name: _name, ...told } = action
        this.events.tell('cwa:resource:published', told)
      }
      return published
    }
    finally {
      release()
    }
  }

  private async applyUpdate(event: DataApiResourceEvent, hold?: () => void): ReturnType<ResourcesManager['sendUpdate']> {
    const iri = (event.iri || event.endpoint).split('?')[0] as string

    if (!(event.data instanceof FormData) && event.data && 'publishedAt' in event.data) {
      if (!await this.settleUpdates(iri) || await this.holdsFailedSave(iri)) {
        this.publishHeld(event, hold)
        return
      }
      const $cwa = this.resourcesStore.getResource(iri)?.data ? undefined : this.vueApp.config.globalProperties.$cwa
      const draftNow = $cwa && this.resourcesStore.publishedToDraftIris[editedIri($cwa, iri)]
      if (draftNow) {
        const moved = this.holdEdits(draftNow, 'publishing')
        try {
          return await this.update({ ...event, endpoint: event.endpoint.replace(iri, draftNow) }, () => {
            moved()
            hold?.()
          })
        }
        finally {
          moved()
        }
      }
    }
    else {
      const liveIri = await this.fetchStatusManager.liveFor(iri)
      if (liveIri) {
        return this.update({ ...event, endpoint: event.endpoint.replace(iri, liveIri), ...(event.iri && { iri: liveIri }) }, hold)
      }
    }

    return this.versioned(event, iri, (waited) => {
      const draft = waited && !event.endpoint.includes('published=true') && this.resourcesStore.publishedToDraftIris[iri]
      return this.sendUpdate(draft ? { ...event, endpoint: event.endpoint.replace(iri, draft) } : event, undefined, hold)
    })
  }

  private async sendUpdate(event: DataApiResourceEvent, retryFailed?: (error?: FetchError<any>) => void, hold?: () => void): Promise<CwaResource | undefined> {
    const iri = (event.iri || event.endpoint).split('?')[0] as string
    const currentResource = this.resourcesStore.getResource(iri)?.data

    const reqOps = {
      ...this.requestOptions(event.data instanceof FormData ? 'POST' : 'PATCH'),
      body: event.data,
    }
    if (event.headers) {
      reqOps.headers = event.headers
    }
    event.data instanceof FormData || this.withVersion(reqOps, iri)
    const args: [string, RequestOptions] = [
      event.endpoint,
      reqOps,
    ]

    if (currentResource?._metadata?.persisted === false) {
      const newResource = mergeWith(currentResource, event.data, (_a, b) => {
        if (isArray(b) || b === null) {
          return b
        }
      })
      this.storeResource({
        resource: newResource,
      })
      event.onRequest?.(iri)
      return
    }

    const currentIsDraft = getPublishedResourceState({ data: currentResource }) === false
    const existingLiveIri = currentIsDraft && currentResource ? getPublishedResourceIri(currentResource) : null

    const publishedOverLiveResource = (response?: CwaResource) => {
      return !!response
        && response['@id'] === existingLiveIri
        && getPublishedResourceState({ data: response }) === true
    }

    const postRequestFn = async (response?: CwaResource) => {
      if (!publishedOverLiveResource(response)) {
        return
      }
      const positions = [
        ...(this.resourcesStore.getResource(existingLiveIri!)?.data?.componentPositions ?? []),
        ...(currentResource?.componentPositions ?? []),
      ]
      if (positions.length) {
        await this.refreshEndpoints([...new Set(positions)])
      }
    }

    const postSaveFn = (response?: CwaResource) => {
      if (publishedOverLiveResource(response)) {
        const $cwa = this.vueApp.config.globalProperties.$cwa
        $cwa && carryTypingToLive($cwa, iri, existingLiveIri!)
        this.removeResource({ resource: event.endpoint, noCascade: true })
        this.admin.resourceStackManager.followPublished(iri, existingLiveIri!)
      }
    }

    let error: FetchError<any> | undefined
    const mayBeGone = !retryFailed && !!existingLiveIri && !(event.data instanceof FormData)
    const gone = (failure: FetchError<any>) => mayBeGone && failure?.statusCode === 404
    const holding = mayBeGone ? this.trackInFlight(iri) : undefined
    const request = this.doResourceRequest(event, args, postRequestFn, postSaveFn, (failure) => {
      error = failure
      retryFailed?.(failure)
    }, gone)
      .then(resource => error && gone(error) ? this.sendToCurrentDraft(event, iri, existingLiveIri!, error, (failure) => { error = failure }, currentResource, hold) : resource)
      .finally(() => holding?.(!!error))
    event.onRequest?.(iri, request.then(resource => ({ resource, error })))
    const resource = await request

    const responseId = resource?.['@id']
    if (responseId && responseId !== iri) {
      this.admin.resourceStackManager.forcePublishedVersion.value = publishedOverLiveResource(resource) ? undefined : false
    }

    return resource
  }

  private async sendToCurrentDraft(event: DataApiResourceEvent, goneIri: string, liveIri: string, notFound: FetchError<any>, failed: (error?: FetchError<any>) => void, sentWith?: CwaResource, hold?: () => void): Promise<CwaResource | undefined> {
    const seen = this.resourcesStore.getResource(goneIri)?.data ?? sentWith
    const [live] = await this.fetcher.fetchBatch({ paths: [`${liveIri}?published=true`], shallowFetch: true })
    const draftIri = typeof live?.draftResource === 'string' ? live.draftResource : undefined
    const [draft] = draftIri ? await this.fetcher.fetchBatch({ paths: [draftIri], shallowFetch: true }) : []
    const publishing = 'publishedAt' in event.data
    const current = draft ?? live
    const unseen = publishing && (!current || !!changedContentOf(seen, current).length)
    const held = unseen && !!current && [...this.preconditionFailedHandlers].some(handler => handler(event, goneIri, current))
    const $cwa = this.vueApp.config.globalProperties.$cwa
    $cwa && carryTypingToLive($cwa, goneIri, liveIri)
    this.admin.resourceStackManager.followPublished(goneIri, liveIri)
    this.removeResource({ resource: goneIri })
    if (held) {
      this.publishHeld(event, hold)
      return
    }
    if (unseen) {
      event.reportErrors === false || this.errorStore.error(event, notFound)
      return
    }
    if (publishing && !draftIri) {
      return live
    }
    failed(undefined)
    const endpoint = draftIri ? event.endpoint.replace(goneIri, draftIri) : `${liveIri}?published=false`
    return this.sendUpdate({ ...event, endpoint, iri: undefined, onRequest: undefined }, failed)
  }

  /** @internal */
  public async refreshEndpoints(paths: string[]) {
    try {
      await this.fetcher.fetchBatch({ paths, shallowFetch: 'noexist' })
    }
    catch (err) {
      const fetchError = err as FetchError<any>
      if (fetchError?.statusCode !== 404) {
        throw err
      }
    }
  }

  private async doResourceRequest(event: ApiResourceEvent, args: [string, RequestOptions], postRequestFn?: (resource?: CwaResource) => void | Promise<void>, postSaveFn?: (resource?: CwaResource) => void | Promise<void>, onError?: (error: FetchError<any>) => void, retries?: (error: FetchError<any>) => boolean) {
    const source = 'source' in event ? event.source || 'unknown' : 'delete'
    const id = ++this.reqCount.value
    const eventIriOrEndpoint: string = (event.iri || event.endpoint)
    const iri = eventIriOrEndpoint.split('?')[0] as string

    set(this.requestsInProgress, [source, id], { event, args })
    const settled = this.trackInFlight(iri)
    let failed = false

    this.errorStore.removeByEndpoint(args[0])

    try {
      const resource = await this.cwaFetch.fetch<CwaResource>(...args)
      if (args[1].method === 'POST' && resource.componentPositions?.length) {
        await this.refreshEndpoints(resource.componentPositions)
      }
      if (event.refreshEndpoints?.length) {
        await this.refreshEndpoints(event.refreshEndpoints)
      }
      if (postRequestFn) {
        await postRequestFn(resource as CwaResource | undefined)
      }
      if (event.requestCompleteFn) {
        await event.requestCompleteFn(resource as CwaResource | undefined)
      }
      if ('data' in event) {
        this.storeResource({
          resource,
          ...(event.onScreen ? { onScreen: true } : {}),
        })
      }
      else {
        this.removeResource({
          resource: iri,
        })
      }
      if (postSaveFn) {
        await postSaveFn(resource as CwaResource | undefined)
      }
      if (event.saveCompleteFn) {
        await event.saveCompleteFn(resource as CwaResource | undefined)
      }
      if ('data' in event && !event.onRequest) {
        this.writeSucceededHandlers.forEach(handler => handler(event))
      }
      return resource
    }
    catch (err) {
      const error = err as FetchError<any>
      failed = !retries?.(error)
      if (failed && (error?.statusCode !== 412 || ![...this.preconditionFailedHandlers].some(handler => handler(event, iri, error.data))) && event.reportErrors !== false) {
        this.errorStore.error(event, error)
      }
      onError?.(error)
    }
    finally {
      unset(this.requestsInProgress, [source, id])
      settled(failed)
    }
  }

  /** @internal */
  public onPreconditionFailed(handler: (event: ApiResourceEvent, iri: string, resource: CwaResource) => boolean) {
    this.preconditionFailedHandlers.add(handler)
    return () => {
      this.preconditionFailedHandlers.delete(handler)
    }
  }

  /** @internal */
  public onWriteSucceeded(handler: (event: DataApiResourceEvent) => void) {
    this.writeSucceededHandlers.add(handler)
    return () => {
      this.writeSucceededHandlers.delete(handler)
    }
  }

  public addError(error: CwaErrorEvent) {
    this.errorStore.manual(error)
  }

  public get errors(): CwaErrorEvent[] {
    return this.errorStore.getErrors
  }

  public get hasErrors(): boolean {
    return this.errorStore.hasErrors
  }

  public removeError(id: number) {
    this.errorStore.removeById(id)
  }

  // @internal
  public storeResource(event: SaveResourceEvent | SaveNewResourceEvent) {
    return this.resourcesStore.saveResource(event)
  }

  private requestOptions(method: 'POST' | 'PATCH' | 'DELETE' | 'GET'): RequestOptions {
    const headers: {
      'accept': string
      'path'?: string
      'content-type'?: string
    } = {
      accept: 'application/ld+json,application/json',
    }
    if (this.fetchStatusManager.primaryFetchPath) {
      headers.path = encodePathHeader(this.fetchStatusManager.primaryFetchPath)
    }
    if (method !== 'GET') {
      headers['content-type'] = method === 'PATCH' ? 'application/merge-patch+json' : 'application/ld+json'
    }
    return {
      method,
      headers,
    }
  }

  public async initAddResource(targetIri: string, addAfter: null | boolean, resourceStack: ResourceStackItem[], pageDataProperty?: string) {
    type BaseEvent = {
      targetIri: string
      addAfter: null | boolean
    }
    const initEvent: BaseEvent = {
      targetIri,
      addAfter,
    }

    const findClosestResourceByType = (type: CwaResourceTypes): string | undefined => {
      for (const stackItem of resourceStack) {
        if (getResourceTypeFromIri(stackItem.iri) === type) {
          return stackItem.iri
        }
      }
    }

    const findClosestPositionFromGroupEvent = (event: BaseEvent): string | undefined => {
      const resource = this.resourcesStore.current.byId?.[event.targetIri]
      const positions = resource?.data?.componentPositions
      if (!positions || !positions.length) {
        return
      }
      if (event.addAfter === true) {
        return positions[positions.length - 1]
      }
      else if (event.addAfter === false) {
        return positions[0]
      }
    }

    const findClosestPosition = (event: BaseEvent): string | undefined => {
      if (getResourceTypeFromIri(event.targetIri) !== CwaResourceTypes.COMPONENT_GROUP) {
        return findClosestResourceByType(CwaResourceTypes.COMPONENT_POSITION)
      }
      return findClosestPositionFromGroupEvent(event)
    }

    const closestPosition = findClosestPosition(initEvent)
    const closestGroup = findClosestResourceByType(CwaResourceTypes.COMPONENT_GROUP)

    if (!await this.confirmDiscardAddingResource()) {
      return
    }

    this._addResourceEvent.value = {
      targetIri,
      addAfter,
      closest: {
        position: closestPosition,
        group: closestGroup,
      },
      pageDataProperty,
    }
  }

  public async setAddResourceEventResource(resourceType: string, endpoint: string, isPublishable: boolean, instantAdd: boolean, defaultData?: { [key: string]: any }) {
    if (!this._addResourceEvent.value) {
      return
    }
    this.resourcesStore.initNewResource(this._addResourceEvent.value, resourceType, endpoint, isPublishable, instantAdd, defaultData)

    await nextTick(() => {
      !instantAdd && this.admin.selectResource(NEW_RESOURCE_IRI)
    })
  }

  public clearAddResourceEventResource() {
    this.resourcesStore.resetNewResource()
  }

  public clearAddResource() {
    const $cwa = this.vueApp.config.globalProperties.$cwa
    $cwa && forgetEditedIri($cwa, NEW_RESOURCE_IRI)
    this._addResourceEvent.value = undefined
    this.clearAddResourceEventResource()
  }

  public get addResourceEvent() {
    return this._addResourceEvent
  }

  public async confirmDiscardAddingResource() {
    if (!this._addResourceEvent.value) {
      return true
    }
    if (!await this.confirm('discard')) {
      return false
    }
    this.clearAddResource()
    return true
  }

  async addResourceAction(publish?: boolean, retry?: () => unknown) {
    const release = this.holdEdits(NEW_RESOURCE_IRI, 'adding')
    try {
      const addEvent = this._addResourceEvent.value
      const action = { name: 'add' as const, iri: NEW_RESOURCE_IRI, targetIri: addEvent?.targetIri ?? NEW_RESOURCE_IRI }
      const added = await this.events.run(action, async () => {
        const created = await this.addResource(publish, retry)
        if (created) {
          action.iri = created['@id']
          const position = Array.isArray(created.componentPositions) ? created.componentPositions[0] : undefined
          action.targetIri = typeof position === 'string' ? position : action.targetIri
        }
        return created
      }, { refused: created => !created }).catch(unlessStopped(undefined))
      added && this.events.tell('cwa:resource:added', { iri: action.iri, targetIri: action.targetIri })
      return added
    }
    finally {
      release()
    }
  }

  private async addResource(publish?: boolean, retry?: () => unknown) {
    await this.settleUpdates(NEW_RESOURCE_IRI)
    const addEvent = this._addResourceEvent.value
    if (!addEvent || !this.resourcesStore.adding?.resource) {
      throw new Error('Cannot add resource. No addResource event is present')
    }

    const resource = this.resourcesStore.getResource(this.resourcesStore.adding.resource)?.data
    if (!resource) {
      throw new Error('Cannot add resource. No new resource exists in the store with data')
    }
    const addingMeta = resource._metadata.adding
    if (!addingMeta) {
      throw new Error('Cannot add resource. There was no adding metadata on the new resource in the store.')
    }

    const refreshEndpoints: string[] = []
    const groupIri = getResourceTypeFromIri(addEvent.targetIri) === CwaResourceTypes.COMPONENT_GROUP
      ? addEvent.targetIri
      : addEvent.closest.group

    if (addEvent.addAfter !== null) {
      addEvent.closest.group && refreshEndpoints.push(addEvent.closest.group)
      const anchor = this.findInsertAnchor(addEvent)

      const positionIri = this.resourcesStore.adding.position
      if (!positionIri) {
        Object.assign(resource, anchor)
      }
      else {
        const positionData = this.resourcesStore.getResource(positionIri)?.data
        if (!positionData) {
          throw new Error('Position resource being added not found')
        }

        const { sortValue: _sortValue, ...positionWithoutSortValue } = positionData
        const positionPostData: Omit<CwaResource, '@id' | '@type'> = {
          ...positionWithoutSortValue,
          '@id': undefined,
          '@type': undefined,
          'component': undefined,
          ...anchor,
        }

        resource.componentPositions = [
          positionPostData,
        ]
      }
    }
    else if (!addEvent.pageDataProperty) {
      const addingToIri = addEvent.targetIri
      if (getResourceTypeFromIri(addingToIri) !== CwaResourceTypes.COMPONENT_POSITION) {
        throw new Error('Cannot add to arbitrary IRIs. Only to component positions.')
      }
      resource.componentPositions = [addingToIri]
    }

    if (publish !== undefined) {
      resource.publishedAt = publish ? 'now' : null
    }

    const postData: Omit<CwaResource, '@id' | '@type'> = { ...resource, '@id': undefined, '@type': undefined }
    const requestCompleteFn = () => {
      this.clearAddResource()
    }
    const createResourceEvent = {
      endpoint: addingMeta.endpoint,
      data: postData,
      refreshEndpoints,
      requestCompleteFn,
      retry,
    }

    const newResource = groupIri && addEvent.addAfter !== null
      ? await this.queueComponentGroupWrite(groupIri, async () => {
          const created = await this.createResource(createResourceEvent)
          if (!created) {
            await this.refreshEndpoints([groupIri])
          }
          await this.refreshComponentGroupOrder(groupIri)
          return created
        })
      : await this.createResource(createResourceEvent)
    const $cwa = this.vueApp.config.globalProperties.$cwa
    newResource && $cwa && carryTypingToLive($cwa, NEW_RESOURCE_IRI, newResource['@id'])

    const pageDataIri = addEvent.pageDataProperty ? this.resources.pageDataIriOf(addEvent.targetIri).value : undefined
    if (newResource && addEvent.pageDataProperty && pageDataIri) {
      await this.updateResource({
        endpoint: pageDataIri,
        data: { [addEvent.pageDataProperty]: newResource['@id'] },
        refreshEndpoints: [addEvent.targetIri],
        requestCompleteFn,
      })
    }

    return newResource
  }

  private findInsertAnchor(addEvent: AddResourceEvent): { after?: string, before?: string } {
    if (getResourceTypeFromIri(addEvent.targetIri) === CwaResourceTypes.COMPONENT_GROUP) {
      if (addEvent.addAfter) {
        return {}
      }
      const firstPosition = this.resourcesStore.getOrderedPositionsForGroup(addEvent.targetIri, false)?.[0]
      return firstPosition ? { before: firstPosition } : {}
    }
    if (!addEvent.closest.position) {
      return {}
    }
    return addEvent.addAfter ? { after: addEvent.closest.position } : { before: addEvent.closest.position }
  }

  private get events(): CwaEvents {
    this.ownEvents ??= this.cwaFetch.events ?? new CwaEvents(CWA_EVENTS)
    return this.ownEvents
  }

  private ownEvents?: CwaEvents

  public queueComponentGroupWrite<T>(groupIri: string, write: () => Promise<T>): Promise<T> {
    return this.groupWrites.run(groupIri, () => write())
  }

  /** @internal */
  public async send<T>(endpoint: string, method: 'POST' | 'PATCH', body: unknown): Promise<SendOutcome<T>> {
    const event = { endpoint }
    const id = ++this.reqCount.value
    const args: [string, RequestOptions] = [endpoint, { ...this.requestOptions(method), body }]
    set(this.requestsInProgress, [endpoint, id], { event, args })
    const settled = this.trackInFlight(endpoint.split('?')[0] as string)
    this.errorStore.removeByEndpoint(endpoint)
    try {
      return { ok: true, body: await this.cwaFetch.fetch<T>(...args) }
    }
    catch (err) {
      const error = err as FetchError<any>
      this.errorStore.error(event, error)
      return { ok: false, error }
    }
    finally {
      unset(this.requestsInProgress, [endpoint, id])
      settled()
    }
  }

  public async orderComponentGroup(groupIri: string, positionIris: string[]): Promise<boolean> {
    const sent = await this.send<ComponentGroupOrder>(`${groupIri}/order`, 'PATCH', { componentPositions: positionIris })
    const order = sent.ok ? sent.body : undefined
    await (order ? this.reconcileOrder(groupIri, order) : this.refreshComponentGroupOrder(groupIri))
    return !!order
  }

  public async refreshComponentGroupOrder(groupIri: string): Promise<void> {
    const response = await this.cwaFetch.fetch<ComponentGroupOrder>(`${groupIri}/order`, this.requestOptions('GET')).catch(() => undefined)
    await this.reconcileOrder(groupIri, response)
  }

  private async reconcileOrder(groupIri: string, order: ComponentGroupOrder | undefined) {
    if (!order?.sortValues) {
      return
    }
    const returned = Object.keys(order.sortValues)
    for (const [positionIri, sortValue] of Object.entries(order.sortValues)) {
      const position = this.resourcesStore.getResource(positionIri)?.data
      if (position) {
        this.storeResource({ resource: { ...position, sortValue } })
      }
    }
    const held: string[] = (this.resourcesStore.getResource(groupIri)?.data?.componentPositions ?? [])
      .filter((iri: string) => !iri.endsWith(NEW_RESOURCE_IRI))
    const added = returned.filter(iri => !held.includes(iri))
    const removed = held.filter(iri => !returned.includes(iri))
    if (added.length || removed.length) {
      await this.refreshEndpoints([groupIri, ...added]).catch(() => undefined)
    }
  }

  private get resourcesStore(): CwaResourcesStoreInterface {
    return this._resourcesStore
  }

  private get errorStore(): CwaErrorStoreInterface {
    return this._errorStore
  }
}
