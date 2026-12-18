// useCwaScreen: the screen as mobile-first flags (mobile, tablet, desktop, widescreen) and whether it is touched.
import { computed, getCurrentInstance, onMounted, ref } from 'vue'
import type { ComputedRef } from 'vue'
import { matching } from '#cwa/templates/components/core/ui/sheet-media'

export interface CwaScreen {
  mobile: ComputedRef<boolean>
  tablet: ComputedRef<boolean>
  desktop: ComputedRef<boolean>
  widescreen: ComputedRef<boolean>
  touch: ComputedRef<boolean>
}

export function useCwaScreen(): CwaScreen {
  const known = ref(!getCurrentInstance())
  known.value || onMounted(() => {
    known.value = true
  })
  const flag = (media: string) => {
    const matches = matching(media)
    return computed(() => known.value && matches.value)
  }
  const tablet = flag('(min-width: 640px)')
  return {
    mobile: computed(() => !tablet.value),
    tablet,
    desktop: flag('(min-width: 1024px)'),
    widescreen: flag('(min-width: 1536px)'),
    touch: flag('(pointer: coarse)'),
  }
}
