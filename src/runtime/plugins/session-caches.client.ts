// Clears the configured browser caches when the session ends.
import type { ObjectPlugin } from '#app/nuxt'
import { defineNuxtPlugin } from '#imports'
import type Cwa from '#cwa/cwa'
import { clearSessionCaches } from '#cwa/plugins/clear-session-caches'
// @ts-ignore
import { options } from '#build/cwa-options'

export default defineNuxtPlugin({
  name: 'cwa-session-caches-plugin',
  enforce: 'post',
  dependsOn: ['cwa-plugin'] as unknown as ObjectPlugin['dependsOn'],
  setup(nuxtApp) {
    const names: string[] = options.auth?.clearCachesOnSessionEnd ?? []
    const $cwa = nuxtApp.$cwa as Cwa
    $cwa.events.on('cwa:auth:session:ended', () => clearSessionCaches(names))
  },
} as ObjectPlugin)
