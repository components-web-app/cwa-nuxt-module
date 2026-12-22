// Starts and stops remote changes, presence and the re-read of a selection loaded before Mercure opened, for an admin with real-time on.
import { watch } from 'vue'
import type { WatchStopHandle } from 'vue'
import type { NuxtApp } from 'nuxt/app'
import type Cwa from '#cwa/cwa'
import type { CwaResourcesStoreInterface } from '#cwa/storage/stores/resources/resources-store'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type { CwaMercureStoreInterface } from '#cwa/storage/stores/mercure/mercure-store'
import type { MercureSink } from '#cwa/api/mercure/mercure-client'
import { RemoteChanges } from '#cwa/admin/realtime/remote-changes'
import { Presence } from '#cwa/admin/realtime/presence'
import type { RealtimeEvent } from '#cwa/admin/realtime/presence'
import { remoteRemovalNotice } from '#cwa/admin/realtime/remote-removal-notice'

export class RealtimeSession implements MercureSink {
  private remoteChanges?: RemoteChanges
  private presence?: Presence
  private stopReread?: WatchStopHandle

  constructor(
    private readonly $cwa: Cwa,
    private readonly store: CwaResourcesStoreInterface,
    private readonly nuxtApp: NuxtApp,
    private readonly mercureStore: CwaMercureStoreInterface,
  ) {}

  public start(connected: boolean) {
    if (!this.remoteChanges) {
      this.remoteChanges = new RemoteChanges(this.$cwa, this.store)
      this.remoteChanges.onRemoved(remoteRemovalNotice(this.$cwa, this.nuxtApp))
    }
    this.remoteChanges.connect()
    this.presence ??= new Presence(this.$cwa, this.store, this.nuxtApp.$router, this.remoteChanges.clientId)
    this.presence.start(connected)
    this.stopReread ??= watch(this.$cwa.admin.resourceStackManager.currentIri, (iri) => {
      iri && this.loadedBeforeOpen(iri) && this.$cwa.resourcesManager.rereadComponent(iri).catch(() => undefined)
    })
  }

  private loadedBeforeOpen(iri: string) {
    const openedAt = this.mercureStore.openedAt
    if (openedAt === undefined || getResourceTypeFromIri(iri) !== CwaResourceTypes.COMPONENT) {
      return false
    }
    return this.store.findAllPublishableIris(iri).some((loaded) => {
      const apiState = this.store.current.byId[loaded]?.apiState
      return apiState?.ssr === true || (!!apiState && 'fetchedAt' in apiState && apiState.fetchedAt <= openedAt)
    })
  }

  public stop() {
    this.stopReread?.()
    this.stopReread = undefined
    this.remoteChanges?.disconnect()
    this.remoteChanges = undefined
    this.presence?.stop()
  }

  public receive(resource: CwaResource, path: string | undefined, wentLive?: boolean) {
    return this.remoteChanges?.receive(resource, path, wentLive)
  }

  public isOwnEcho(resource: CwaResource) {
    return !!this.remoteChanges?.isOwnEcho(resource)
  }

  public receiveEvent(event: RealtimeEvent) {
    this.presence?.receive(event)
  }

  public paused() {
    this.presence?.paused()
  }

  public resumed() {
    this.presence?.resumed()
  }
}
