// The dialog or page tab chosen by the URL hash.
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { DialogTab } from '#cwa/templates/components/core/ui/dialog-form'

export function useHashTab(tabs: [DialogTab, ...DialogTab[]], { queryPerTab = false }: { queryPerTab?: boolean } = {}) {
  const first = tabs[0].key

  function tabFromHash(hash: string) {
    const key = hash.replace(/^#/, '')
    return tabs.some(item => item.key === key) ? key : first
  }

  const router = useRouter()
  const route = router.currentRoute
  const shownTab = ref(tabFromHash(route.value.hash))

  watch(() => route.value.hash, (hash) => {
    shownTab.value = tabFromHash(hash)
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
