// Loads and starts the real-time session while Mercure has a hub and the user can edit.
import { watch } from 'vue'
import type { NuxtApp } from 'nuxt/app'
import type Cwa from '#cwa/cwa'
import type { CwaMercureStoreInterface } from '#cwa/storage/stores/mercure/mercure-store'
import type { CwaResourcesStoreInterface } from '#cwa/storage/stores/resources/resources-store'
import type { MercureSink } from '#cwa/api/mercure/mercure-client'
import type { RealtimeSession } from '#cwa/admin/realtime/realtime-session'

export interface RealtimeStartOptions {
  $cwa: Cwa
  nuxtApp: NuxtApp
  resourcesStore: CwaResourcesStoreInterface
  mercureStore: CwaMercureStoreInterface
  setSink: (sink: MercureSink | undefined) => void
}

export function watchRealtime({ $cwa, nuxtApp, resourcesStore, mercureStore, setSink }: RealtimeStartOptions) {
  let session: RealtimeSession | undefined
  const allowed = () => !!mercureStore.hub && $cwa.realtimeConfig?.enabled !== false && $cwa.auth.canEdit.value
  return watch(allowed, async (on) => {
    if (!on) {
      setSink(undefined)
      session?.stop()
      return
    }
    const { RealtimeSession } = await import('#cwa/admin/realtime/realtime-session')
    if (!allowed()) {
      return
    }
    session ??= new RealtimeSession($cwa, resourcesStore, nuxtApp, mercureStore)
    session.start(mercureStore.connected !== false)
    setSink(session)
  }, { immediate: true })
}
