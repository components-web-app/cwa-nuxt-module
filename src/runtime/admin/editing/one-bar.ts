// Shows only one admin bar, the header or the manager bar, on short screens and phones.
import { computed, ref } from 'vue'
import type { Ref } from 'vue'
import type Cwa from '#cwa/cwa'
import { matching, SHEET_QUERY } from '#cwa/templates/components/core/ui/sheet-media'

export const SHORT_SCREEN_QUERY = '(max-height: 25rem)'

export type AdminBar = 'header' | 'manager'

type OneBarHost = Pick<Cwa, 'services'> & {
  admin: { resourceStackManager: { showManager: Ref<boolean> } }
}

function shownBar($cwa: OneBarHost) {
  return $cwa.services.get('oneBar', () => ref<AdminBar>('manager'))
}

export function useOneBar($cwa: OneBarHost) {
  const short = matching(SHORT_SCREEN_QUERY)
  const phone = matching(SHEET_QUERY)
  const shown = shownBar($cwa)
  const open = $cwa.admin.resourceStackManager.showManager
  const oneBar = computed(() => short.value && !phone.value && open.value)
  return {
    oneBar,
    headerTucked: computed(() => (phone.value && open.value) || (oneBar.value && shown.value === 'manager')),
    managerTucked: computed(() => oneBar.value && shown.value === 'header'),
    show(bar: AdminBar) {
      shown.value = bar
    },
  }
}
