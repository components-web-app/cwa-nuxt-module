// The Mercure EventSource client: subscribes, reconnects and applies resource updates.
import { consola as logger } from 'consola'
import { storeToRefs } from 'pinia'
import { computed, shallowRef, watch } from 'vue'
import type { ComputedRef } from 'vue'
import type { CwaMercureStoreInterface, MercureStore } from '../../storage/stores/mercure/mercure-store'
import type { CwaResourcesStoreInterface, ResourcesStore } from '../../storage/stores/resources/resources-store'
import type { CwaResource } from '../../resources/resource-utils'
import { CwaResourceTypes, getPublishedResourceIri, getResourceTypeFromIri, isCwaResourceSame } from '../../resources/resource-utils'
import { compareSortValues } from '../../resources/component-position-order'
import type { CwaFetcherStoreInterface, FetcherStore } from '../../storage/stores/fetcher/fetcher-store'
import type Fetcher from '../fetcher/fetcher'
import { encodePathHeader } from '../fetcher/path-header'
import type { RealtimeEvent } from '#cwa/admin/realtime/presence'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'
import { useProcess } from '#cwa/utils/process'

const HUB_SOURCE = '/_/site_config_parameters'
const CONTENT_PROPERTIES: Partial<Record<CwaResourceTypes, string[]>> = {
  [CwaResourceTypes.PAGE]: ['componentGroups'],
  [CwaResourceTypes.LAYOUT]: ['componentGroups'],
  [CwaResourceTypes.COMPONENT_GROUP]: ['componentPositions'],
  [CwaResourceTypes.COMPONENT_POSITION]: ['component'],
  [CwaResourceTypes.COMPONENT]: ['componentGroups', 'publishedResource'],
}
const REALTIME_EVENT_TYPE = 'CwaRealtimeEvent'
const AUDIT_LOG_UPDATE_TYPE = 'CwaAuditLogUpdate'
const RECONNECT_FIRST_MS = 2000
const RECONNECT_MAX_MS = 60000

function serverTime(value: unknown) {
  return typeof value === 'string' ? Date.parse(value.replace(/(\.\d{3})\d+/, '$1')) : Number.NaN
}

function isDelete(resource: CwaResource) {
  return Object.keys(resource).length === 1 && !!resource['@id']
}

function isEmptyPosition(position: CwaResource | undefined) {
  return !position || (!position.component && !position._metadata?.isDynamicPosition)
}

export interface MercureSink {
  receive: (resource: CwaResource, path: string | undefined, wentLive?: boolean) => unknown
  isOwnEcho: (resource: CwaResource) => boolean
  receiveEvent: (event: RealtimeEvent) => void
  paused: () => void
  resumed: () => void
}

interface MercureMessageInterface {
  event: MessageEvent
  data: CwaResource & { '@type'?: string }
}

export default class MercureClient {
  private eventSource?: EventSource
  private lastEventId?: string
  private onlineListenerAttached = false
  private reconnect?: { timer?: ReturnType<typeof setTimeout>, delay: number }
  private mercureMessageQueue: MercureMessageInterface[] = []
  private processing: Promise<void> = Promise.resolve()
  private fetcher?: Fetcher
  private sink?: MercureSink
  private asking = 0
  private received: Promise<void> = Promise.resolve()
  public readonly wentLive = new Map<string, string>()
  private readonly requestCount = shallowRef<ComputedRef<number>>()
  private readonly requestsInProgress: ComputedRef<boolean>
  private readonly _mercureStore: CwaMercureStoreInterface
  private readonly _resourcesStore: CwaResourcesStoreInterface
  private readonly _fetcherStore: CwaFetcherStoreInterface

  constructor(
    mercureStoreDefinition: MercureStore,
    resourcesStoreDefinition: ResourcesStore,
    fetcherStoreDefinition: FetcherStore,
    private readonly events = new CwaEvents(CWA_EVENTS),
    private readonly pushed: (iri: string) => void = () => {},
  ) {
    this._mercureStore = mercureStoreDefinition.useStore()
    this._resourcesStore = resourcesStoreDefinition.useStore()
    this._fetcherStore = fetcherStoreDefinition.useStore()
    const { currentResourcesApiStateIsPending } = storeToRefs(this._resourcesStore)
    this.requestsInProgress = computed(() => (this.requestCount.value?.value ?? 0) > 0 || currentResourcesApiStateIsPending.value)
  }

  public setFetcher(fetcher: Fetcher) {
    this.fetcher = fetcher
  }

  public setRequestCount(requestCount: ComputedRef<number>) {
    this.requestCount.value = requestCount
  }

  public setSink(sink: MercureSink | undefined) {
    this.sink = sink
  }

  public init(forceRestart?: boolean): void {
    const { isServer } = useProcess()
    if (isServer) {
      logger.debug('Mercure can only initialise on the client side')
      return
    }

    if (!this.hubUrl) {
      if (this.fetcher?.missingPage) {
        this.findHub()
        return
      }
      logger.warn('Cannot initialize Mercure. Hub URL is not set.')
      this.closeMercure()
      return
    }

    if (!forceRestart && this.eventSource && this.eventSource.readyState === 1 && this.eventSource.url === this.hubUrl) {
      logger.debug(`Mercure already initialized '${this.hubUrl}'`)
      return
    }

    this.closeMercure()

    logger.info(`Initializing Mercure '${this.hubUrl}'`)
    const eventSource = this.eventSource = new EventSource(this.hubUrl, { withCredentials: true })
    eventSource.onmessage = (event: MessageEvent) => this.handleMercureMessage(event)
    eventSource.onerror = () => {
      this.handleConnectionLost()
      if (eventSource === this.eventSource && eventSource.readyState === 2) {
        this.reconnectLater()
      }
    }
    eventSource.onopen = () => this.handleConnectionOpen()
    this.listenForOnline()
  }

  public async findHub(source = HUB_SOURCE) {
    const response = await this.fetcher!.fetch({ path: source, noQuery: true, background: true }).response.catch(() => undefined)
    const link = response?.headers.get('link')
    link && this.events.tell('cwa:mercure:discovered', { link, answeredBy: response!.url })
    this.hub && this.init()
  }

  private save(resource: CwaResource, path: string | undefined, wentLive?: boolean) {
    if (isDelete(resource) && !this.resourcesStore.current.byId[resource['@id']]) {
      return
    }
    if (this.sink && resource['@id'] === this.fetcher?.missingPage) {
      this.fetcher.reloadPage()
      return
    }
    if (this.sink) {
      this.sink.receive(resource, path, wentLive)
      return
    }
    const unseen = this.isUnseenChange(resource)
    const group = this.resourcesStore.current.byId[resource['@id']]?.data?.componentGroup
    this.resourcesStore.saveResource({
      resource,
      path,
      isNew: true,
    })
    unseen && this.resourcesStore.mergeNewResource(resource['@id'])
    group && this.mergeUnseenOrder(group)
  }

  private mergeUnseenOrder(group: string) {
    const { current, new: waiting } = this.resourcesStore
    const positions: CwaResource[] = (current.byId[group]?.data?.componentPositions ?? [])
      .map((iri: string) => current.byId[iri]?.data)
      .filter((position: CwaResource | undefined) => !isEmptyPosition(position))
    const renumbered = new Map(positions.flatMap((position) => {
      const next = waiting.byId[position['@id']]?.resource
      return next && isCwaResourceSame({ ...position, sortValue: next.sortValue }, next) ? [[position['@id'], next.sortValue as number]] : []
    }))
    const orderBy = (sortValue: (position: CwaResource) => number | undefined) =>
      [...positions].sort((a, b) => compareSortValues(sortValue(a), a['@id'], sortValue(b), b['@id'])).map(position => position['@id']).join()
    if (orderBy(position => position.sortValue) === orderBy(position => renumbered.get(position['@id']) ?? position.sortValue)) {
      renumbered.forEach((_, iri) => this.resourcesStore.mergeNewResource(iri))
    }
  }

  private isUnseenChange(resource: CwaResource) {
    const iri = resource['@id']
    const type = getResourceTypeFromIri(iri)
    const stored = this.resourcesStore.current.byId[iri]?.data
    if (type === CwaResourceTypes.COMPONENT_POSITION) {
      return isEmptyPosition(stored) && isEmptyPosition(resource)
    }
    if (type !== CwaResourceTypes.COMPONENT_GROUP || !stored || isDelete(resource)) {
      return false
    }
    const { current, new: waiting } = this.resourcesStore
    const before = (stored.componentPositions ?? []).filter((position: string) => !isEmptyPosition(current.byId[position]?.data))
    const after = (resource.componentPositions ?? []).filter((position: string) => !isEmptyPosition(waiting.byId[position]?.resource ?? current.byId[position]?.data))
    return before.join() === after.join()
  }

  private isOlderThanStored(resource: CwaResource) {
    const stored = this.resourcesStore.current.byId[resource['@id']]?.data?._metadata
    const version = resource._metadata?.version
    if (typeof version === 'number' && typeof stored?.version === 'number') {
      return version < stored.version
    }
    return serverTime(resource._metadata?.lastWrite?.at) < serverTime(stored?.lastWrite?.at)
  }

  private listenForOnline() {
    if (this.onlineListenerAttached || typeof window === 'undefined') {
      return
    }
    this.onlineListenerAttached = true
    window.addEventListener('online', () => {
      if (this.mercureStore.connected === false) {
        this.revalidateCurrentResources()
      }
    })
  }

  private handleConnectionLost() {
    if (this.mercureStore.connected === false) {
      return
    }
    this.mercureStore.connected = false
    this.sink?.paused()
    logger.warn('Mercure connection lost. Resources will be revalidated when it returns.')
  }

  private reconnectLater() {
    const delay = Math.min((this.reconnect?.delay ?? RECONNECT_FIRST_MS / 2) * 2, RECONNECT_MAX_MS)
    this.reconnect = { delay, timer: setTimeout(() => this.init(true), delay) }
  }

  private handleConnectionOpen() {
    this.reconnect = undefined
    const isReconnect = this.mercureStore.connected === false
    this.mercureStore.connected = true
    if (!isReconnect) {
      return
    }
    this.sink?.resumed()
    logger.info('Mercure reconnected. Revalidating current resources.')
    this.revalidateCurrentResources()
  }

  private revalidateCurrentResources() {
    return this.revalidate([...this.resourcesStore.current.currentIds])
  }

  public revalidate(iris: string[]) {
    const run = async () => {
      if (!iris.length || !this.fetcher) {
        return
      }
      const path = this._fetcherStore.primaryFetchPath
      const depthPaths = this.requestDepthPaths(iris)
      const resources = await this.fetch(iris)
      for (const resource of resources) {
        this.save(resource, depthPaths[resource['@id']] ?? path)
      }
      for (const iri of iris) {
        const liveIri = this.resourcesStore.current.byId[iri]?.data?.publishedResource
        if (typeof liveIri === 'string' && resources.some(resource => resource['@id'] === liveIri)) {
          this.wentLive.set(iri, liveIri)
          this.save({ '@id': iri } as CwaResource, depthPaths[iri] ?? path, true)
        }
      }
    }

    if (!this.requestsInProgress.value) {
      return run()
    }
    return new Promise<void>((resolve) => {
      const unwatch = watch(this.requestsInProgress, (inProgress) => {
        if (!inProgress) {
          unwatch()
          run().then(resolve, resolve)
        }
      })
    })
  }

  public closeMercure() {
    clearTimeout(this.reconnect?.timer)
    if (this.eventSource) {
      this.eventSource.close()
      logger.info('Mercure Event Source Closed')
    }
    else {
      logger.warn('No Mercure Event Source exists to close')
    }
  }

  private handleMercureMessage(event: MessageEvent) {
    const mercureMessage: MercureMessageInterface = {
      event,
      data: JSON.parse(event.data),
    }

    if (!this.asking && !this.events.listens('cwa:mercure:received')) {
      this.receive(mercureMessage)
      return
    }
    this.asking++
    this.received = this.received
      .then(() => this.events.ask('cwa:mercure:received', { message: mercureMessage.data }))
      .then((answer) => {
        answer !== true && this.receive(mercureMessage)
      })
      .catch(error => logger.error('A Mercure message could not be applied', error))
      .finally(() => {
        this.asking--
      })
  }

  private receive(mercureMessage: MercureMessageInterface) {
    if (mercureMessage.data?.['@type'] === REALTIME_EVENT_TYPE) {
      this.sink?.receiveEvent(mercureMessage.data as RealtimeEvent)
      return
    }
    if (mercureMessage.data?.['@type'] === AUDIT_LOG_UPDATE_TYPE) {
      return
    }
    if (mercureMessage.data && this.sink?.isOwnEcho(mercureMessage.data)) {
      return
    }
    if (mercureMessage.data?._metadata?.deleted === true) {
      mercureMessage.data = { '@id': mercureMessage.data['@id'] } as CwaResource
    }

    if (!this.isMessageForCurrentResource(mercureMessage)) {
      return
    }
    this.pushed(mercureMessage.data['@id'])

    this.addMercureMessageToQueue(mercureMessage)

    if (!this.requestsInProgress.value) {
      this.processMessageQueue()
    }
    else {
      const unwatch = watch(this.requestsInProgress, (inProgress) => {
        if (!inProgress) {
          this.processMessageQueue()
          unwatch()
        }
      })
    }
  }

  private isMessageForCurrentResource(mercureMessage: MercureMessageInterface): boolean {
    const currentResources = this.resourcesStore.current.currentIds
    const mercureMessageResource = mercureMessage.data
    if (!mercureMessageResource || !('@id' in mercureMessageResource)) {
      return false
    }
    if (!currentResources.includes(mercureMessageResource['@id'])) {
      const publishedIri = getPublishedResourceIri(mercureMessageResource)
      if (!publishedIri || !currentResources.includes(publishedIri)) {
        return false
      }
    }
    return true
  }

  private addMercureMessageToQueue(mercureMessage: MercureMessageInterface) {
    this.mercureMessageQueue = [
      ...this.mercureMessageQueue.filter((existingMessage: MercureMessageInterface) => {
        return existingMessage.data['@id'] !== mercureMessage.data['@id']
      }),
      mercureMessage,
    ]
  }

  private processMessageQueue() {
    this.processing = this.processing.then(() => this.processMessages()).catch(error => logger.error('Could not apply the Mercure updates', error))
    return this.processing
  }

  private async processMessages() {
    const messages = this.mercureMessageQueue
    this.mercureMessageQueue = []
    const path = this._fetcherStore.primaryFetchPath
    const resourceActions = this.collectResourceActions(messages)
    const depthPaths = this.requestDepthPaths(resourceActions.toFetch)
    const fetchedResources = await this.fetch(resourceActions.toFetch)
    const samePage = () => this._fetcherStore.primaryFetchPath === path
    const unheld = await this.fetchUnheldContent([...resourceActions.toSave, ...fetchedResources], depthPaths, samePage)
    const updated = [...resourceActions.toSave, ...fetchedResources]
    const toSave = samePage() ? [...unheld, ...updated] : updated.filter(resource => this.resourcesStore.current.currentIds.includes(resource['@id']))
    for (const resource of toSave) {
      this.save(resource, depthPaths[resource['@id']] ?? path)
    }
  }

  private requestDepthPaths(iris: string[]): Record<string, string | undefined> {
    const { iriDepths, depthPaths } = this._fetcherStore
    return Object.fromEntries(iris.map((iri) => {
      const depth = iriDepths[iri]
      return [iri, depth === undefined ? undefined : encodePathHeader(depthPaths[depth])]
    }))
  }

  private collectResourceActions(messages: MercureMessageInterface[]) {
    const toSave = []
    const toFetch: string[] = []
    for (const message of messages) {
      this.lastEventId = message.event.lastEventId

      if (!this.isMessageForCurrentResource(message) || this.isOlderThanStored(message.data)) {
        continue
      }

      const deleted = isDelete(message.data)
      if (!deleted && (message.data['@type'] === 'ComponentPosition' || this._fetcherStore.collectionQueryParameters[message.data['@id']]?.length)) {
        toFetch.push(message.data['@id'])
        continue
      }

      if (!deleted && getResourceTypeFromIri(message.data['@id']) === CwaResourceTypes.PAGE_DATA) {
        toFetch.push(...this.positionsBoundToChangedPageData(message.data))
      }

      toSave.push(message.data)
    }
    return {
      toSave,
      toFetch: [...new Set(toFetch)],
    }
  }

  private async fetchUnheldContent(resources: CwaResource[], depthPaths: Record<string, string | undefined>, samePage: () => boolean) {
    const fetched: CwaResource[] = []
    const asked = new Set<string>()
    let parents = resources
    while (parents.length && samePage()) {
      const iris = this.unheldContentOf(parents).filter(iri => !asked.has(iri))
      iris.forEach(iri => asked.add(iri))
      Object.assign(depthPaths, this.requestDepthPaths(iris))
      parents = await this.fetch(iris)
      fetched.unshift(...parents)
    }
    return fetched
  }

  private unheldContentOf(resources: CwaResource[]) {
    const { iriDepths } = this._fetcherStore
    const unheld = new Set<string>()
    for (const resource of resources) {
      const type = getResourceTypeFromIri(resource['@id'])
      for (const property of (type && CONTENT_PROPERTIES[type]) || []) {
        for (const iri of [resource[property]].flat()) {
          if (typeof iri !== 'string' || this.resourcesStore.current.byId[iri]?.data) {
            continue
          }
          const depth = iriDepths[resource['@id']]
          depth !== undefined && this._fetcherStore.registerIriDepth({ iri, depth })
          unheld.add(property === 'publishedResource' ? `${iri}?published=true` : iri)
        }
      }
    }
    return [...unheld]
  }

  private positionsBoundToChangedPageData(pageData: CwaResource) {
    const stored = this.resourcesStore.current.byId[pageData['@id']]?.data
    const changed = (property: string) => property in pageData && pageData[property] !== stored?.[property]
    const isComponentIri = (value: unknown) => typeof value === 'string' && getResourceTypeFromIri(value) === CwaResourceTypes.COMPONENT
    const anyComponentChanged = Object.keys(pageData).some(property => changed(property) && (isComponentIri(pageData[property]) || isComponentIri(stored?.[property])))
    return this.resourcesStore.current.currentIds.filter((iri) => {
      const position = this.resourcesStore.current.byId[iri]?.data
      if (position?.pageDataProperty) {
        return changed(position.pageDataProperty)
      }
      return !!position?._metadata?.isDynamicPosition && anyComponentChanged
    })
  }

  private async fetch(paths: string[]) {
    const resources: CwaResource[] = []
    if (paths.length) {
      if (!this.fetcher) {
        throw new Error('Mercure cannot fetch resources. Fetcher is not set.')
      }

      const fetchPromises = []
      for (const path of paths) {
        const fetchPromise = this.fetcher.fetchResource({
          path,
          noSave: true,
          shallowFetch: true,
          background: true,
        })
        fetchPromises.push(fetchPromise)
      }

      await Promise.all(fetchPromises).then((responses) => {
        for (const resource of responses) {
          if (!resource) {
            continue
          }
          resources.push(resource)
        }
      })
    }

    return resources
  }

  private get hubUrl(): string | undefined {
    if (!this.hub) {
      return
    }
    const hub = new URL(this.hub)
    hub.searchParams.append('match', '*')
    if (this.lastEventId) {
      hub.searchParams.append('last_event_id', this.lastEventId)
    }
    return hub.toString()
  }

  private get hub() {
    return this.mercureStore.hub
  }

  private get mercureStore(): CwaMercureStoreInterface {
    return this._mercureStore
  }

  private get resourcesStore(): CwaResourcesStoreInterface {
    return this._resourcesStore
  }
}
