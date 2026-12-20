// The dialog or page tab chosen by the URL hash.
import { computed, ref, toValue, watch } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { useRouter } from 'vue-router'
import type { DialogTab } from '#cwa/templates/components/core/ui/dialog-form'

export function useHashTab(tabs: MaybeRefOrGetter<[DialogTab, ...DialogTab[]]>, { queryPerTab = false }: { queryPerTab?: boolean } = {}) {
  const first = toValue(tabs)[0].key

  function tabFromHash(hash: string) {
    const key = hash.replace(/^#/, '')
    return toValue(tabs).some(item => item.key === key) ? key : first
  }

  const router = useRouter()
  const route = router.currentRoute
  const shownTab = ref(tabFromHash(route.value.hash))

  watch(() => tabFromHash(route.value.hash), (key) => {
    shownTab.value = key
  })

  return computed({
    get: () => shownTab.value,
    set: (key: string) => {
      shownTab.value = key
      const hash = key === first ? '' : `#${key}`
      hash !== route.value.hash && router.replace({ path: route.value.path, query: queryPerTab ? {} : route.value.query, hash })
    },
  })
}
