// Holds the Mercure hub and loads the Mercure client in the browser after hydration.
import { consola as logger } from 'consola'
import { storeToRefs } from 'pinia'
import type { ComputedRef } from 'vue'
import type { NuxtApp } from 'nuxt/app'
import type { CwaMercureStoreInterface, MercureStore } from '../../storage/stores/mercure/mercure-store'
import type { CwaResourcesStoreInterface, ResourcesStore } from '../../storage/stores/resources/resources-store'
import type { CwaFetcherStoreInterface, FetcherStore } from '../../storage/stores/fetcher/fetcher-store'
import { lazyImport } from '../../utils/lazy-import'
import { afterHydration } from '../../utils/after-hydration'
import type Fetcher from '../fetcher/fetcher'
import type { MercureSink } from './mercure-client'
import type { GoLiveHeaders } from './go-live'
import { useProcess } from '#cwa/utils/process'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

export default class Mercure {
  private fetcher?: Fetcher
  private requestCount?: ComputedRef<number>
  private sink?: MercureSink
  private readonly mercureStore: CwaMercureStoreInterface
  private readonly resourcesStore: CwaResourcesStoreInterface
  private readonly fetcherStore: CwaFetcherStoreInterface
  private readonly client = lazyImport(() => import('./mercure-client').then(({ default: MercureClient }) => {
    const client = new MercureClient(this.mercureStoreDefinition, this.resourcesStoreDefinition, this.fetcherStoreDefinition, this.events, iri => this.goLive.loaded?.pushed(iri))
    this.fetcher && client.setFetcher(this.fetcher)
    this.requestCount && client.setRequestCount(this.requestCount)
    client.setSink(this.sink)
    return client
  }))

  private readonly goLive = lazyImport(() => import('./go-live').then(({ GoLive }) => new GoLive({
    revalidate: iris => this.client.load().then(client => client.revalidate(iris)),
    onScreen: iri => this.resourcesStore.current.currentIds.includes(iri),
  })))

  constructor(
    private readonly mercureStoreDefinition: MercureStore,
    private readonly resourcesStoreDefinition: ResourcesStore,
    private readonly fetcherStoreDefinition: FetcherStore,
    private readonly nuxtApp: NuxtApp,
    private readonly events = new CwaEvents(CWA_EVENTS),
  ) {
    events.on('cwa:mercure:discovered', ({ link, answeredBy }) => this.setMercureHubFromLinkHeader(link, answeredBy))
    this.mercureStore = mercureStoreDefinition.useStore()
    this.resourcesStore = resourcesStoreDefinition.useStore()
    this.fetcherStore = fetcherStoreDefinition.useStore()
  }

  public setFetcher(fetcher: Fetcher) {
    this.fetcher = fetcher
    this.client.loaded?.setFetcher(fetcher)
  }

  public setRequestCount(requestCount: ComputedRef<number>) {
    this.requestCount = requestCount
    this.client.loaded?.setRequestCount(requestCount)
  }

  public setSink(sink: MercureSink | undefined) {
    this.sink = sink
    this.client.loaded?.setSink(sink)
  }

  public setMercureHubFromLinkHeader(linkHeader: string, answeredBy?: string) {
    if (this.mercureStore.hub) {
      return
    }

    const matches = linkHeader.match(/<([^>]+)>;\s+rel="mercure".*/)
    if (!matches?.[1]) {
      logger.debug('No Mercure rel in link header.')
      return
    }

    const { hub } = storeToRefs(this.mercureStore)
    hub.value = answeredBy ? new URL(matches[1], answeredBy).href : matches[1]
    logger.debug('Mercure hub set', this.mercureStore.hub)
  }

  public observeExpiry(iri: string, headers: GoLiveHeaders) {
    const expires = headers.get('expires')
    if (useProcess().isServer) {
      const date = headers.get('date')
      if (expires && date && Date.parse(expires) > Date.parse(date)) {
        this.fetcherStore.goLive[iri] = expires
      }
      return
    }
    const receivedAt = Date.now()
    if (expires || this.goLive.loaded) {
      this.goLive.load().then(goLive => goLive.observe(iri, headers, receivedAt))
    }
  }

  public liveFor(iri: string): Promise<string | undefined> | undefined {
    const known = this.client.loaded?.wentLive.get(iri)
    if (known) {
      return Promise.resolve(known)
    }
    if (!this.resourcesStore.current.byId[iri]?.data?.publishedResource || !this.goLive.loaded?.hasGoneLive(iri)) {
      return
    }
    return this.client.load().then(client => client.revalidate([iri]).then(() => client.wentLive.get(iri)))
  }

  public connectForMissingPage() {
    !this.mercureStore.hub && !useProcess().isServer && this.init()
  }

  public connect(source: string) {
    !this.mercureStore.hub && !useProcess().isServer && this.client.load()
      .then(client => client.findHub(source))
      .catch(error => logger.error('Could not load the Mercure client', error))
  }

  public init(forceRestart?: boolean): void {
    const { isServer } = useProcess()
    const scheduled = this.fetcherStore.goLive
    if (!isServer && Object.keys(scheduled).length) {
      const carried = { ...scheduled }
      Object.keys(carried).forEach(iri => delete scheduled[iri])
      this.goLive.load().then(goLive => goLive.hydrate(carried))
    }
    if (isServer) {
      logger.debug('Mercure can only initialise on the client side')
      return
    }

    afterHydration(this.nuxtApp, () => {
      this.client.load()
        .then(client => client.init(forceRestart))
        .catch(error => logger.error('Could not load the Mercure client', error))
    })
  }
}
