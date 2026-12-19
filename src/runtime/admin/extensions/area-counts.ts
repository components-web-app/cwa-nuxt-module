// Runs an extension's counts file while its admin area is open and adds up the counts of a set of pages.
import { consola } from 'consola'
import { computed, effectScope, onMounted, onScopeDispose, shallowRef, toValue } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { useNuxtApp } from '#app/nuxt'
import type { CwaExtensionCounts, CwaExtensionCountsModule } from '#cwa/build-shared/extension-areas'

export function useAreaCounts(load: (() => Promise<CwaExtensionCountsModule>) | undefined) {
  const nuxtApp = useNuxtApp()
  const scope = effectScope(true)
  const source = shallowRef<MaybeRefOrGetter<CwaExtensionCounts>>()
  const counts = computed(() => toValue(source.value) ?? {})

  onScopeDispose(() => scope.stop())

  onMounted(async () => {
    try {
      const module = await load?.()
      if (module && scope.active) {
        scope.run(() => nuxtApp.runWithContext(() => {
          source.value = module.default()
        }))
      }
    }
    catch (error) {
      consola.warn('An extension\'s admin page counts could not be loaded.', error)
    }
  })

  return (paths: string[]) => {
    const total = paths.reduce((sum, path) => sum + Math.max(0, Number(counts.value[path]) || 0), 0)
    return total || undefined
  }
}
