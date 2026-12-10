import { computed, getCurrentScope, onScopeDispose, ref } from 'vue'
import type { Ref } from 'vue'

export const SHORT_SCREEN_QUERY = '(max-height: 25rem)'

export type AdminBar = 'header' | 'manager'

interface OneBarHost {
  admin: { resourceStackManager: { showManager: Ref<boolean> } }
}

const shownBars = new WeakMap<OneBarHost, Ref<AdminBar>>()

function shownBar($cwa: OneBarHost) {
  let shown = shownBars.get($cwa)
  if (!shown) {
    shown = ref<AdminBar>('manager')
    shownBars.set($cwa, shown)
  }
  return shown
}

function shortScreen() {
  const short = ref(false)
  if (typeof window === 'undefined' || !window.matchMedia) {
    return short
  }
  const query = window.matchMedia(SHORT_SCREEN_QUERY)
  short.value = query.matches
  const update = (event: MediaQueryListEvent) => {
    short.value = event.matches
  }
  query.addEventListener('change', update)
  getCurrentScope() && onScopeDispose(() => query.removeEventListener('change', update))
  return short
}

export function useOneBar($cwa: OneBarHost) {
  const short = shortScreen()
  const shown = shownBar($cwa)
  const oneBar = computed(() => short.value && $cwa.admin.resourceStackManager.showManager.value)
  return {
    oneBar,
    headerTucked: computed(() => oneBar.value && shown.value === 'manager'),
    managerTucked: computed(() => oneBar.value && shown.value === 'header'),
    show(bar: AdminBar) {
      shown.value = bar
    },
  }
}
