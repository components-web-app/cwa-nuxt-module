// Starts and stops remote changes and presence together for an admin with real-time on.
import type { NuxtApp } from 'nuxt/app'
import type Cwa from '#cwa/cwa'
import type { CwaResourcesStoreInterface } from '#cwa/storage/stores/resources/resources-store'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type { MercureSink } from '#cwa/api/mercure/mercure-client'
import { RemoteChanges } from '#cwa/admin/realtime/remote-changes'
import { Presence } from '#cwa/admin/realtime/presence'
import type { RealtimeEvent } from '#cwa/admin/realtime/presence'
import { remoteRemovalNotice } from '#cwa/admin/realtime/remote-removal-notice'

export class RealtimeSession implements MercureSink {
  private remoteChanges?: RemoteChanges
  private presence?: Presence

  constructor(
    private readonly $cwa: Cwa,
    private readonly store: CwaResourcesStoreInterface,
    private readonly nuxtApp: NuxtApp,
  ) {}

  public start(connected: boolean) {
    if (!this.remoteChanges) {
      this.remoteChanges = new RemoteChanges(this.$cwa, this.store)
      this.remoteChanges.onRemoved(remoteRemovalNotice(this.$cwa, this.nuxtApp))
    }
    this.remoteChanges.connect()
    this.presence ??= new Presence(this.$cwa, this.store, this.nuxtApp.$router, this.remoteChanges.clientId)
    this.presence.start(connected)
  }

  public stop() {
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
