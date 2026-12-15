// Shows only one admin bar, the header or the manager bar, on short screens.
import { computed, getCurrentScope, onScopeDispose, ref } from 'vue'
import type { Ref } from 'vue'
import type Cwa from '#cwa/cwa'

export const SHORT_SCREEN_QUERY = '(max-height: 25rem)'

export type AdminBar = 'header' | 'manager'

type OneBarHost = Pick<Cwa, 'services'> & {
  admin: { resourceStackManager: { showManager: Ref<boolean> } }
}

function shownBar($cwa: OneBarHost) {
  return $cwa.services.get('oneBar', () => ref<AdminBar>('manager'))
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
