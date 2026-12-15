// Runs a callback once the app has hydrated, or at once if it already has.
import type { NuxtApp } from 'nuxt/app'

export function afterHydration(nuxtApp: NuxtApp, run: () => void) {
  if (nuxtApp.isHydrating) {
    nuxtApp.hooks.hookOnce('app:suspense:resolve', () => {
      run()
    })
    return
  }
  run()
}
