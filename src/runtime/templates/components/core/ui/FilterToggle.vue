<!-- A pressed or not filter button plain or coloured by page type, for a list. -->
<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'
import CheckGlyph from './CheckGlyph.vue'

export type FilterToggleColour = 'static' | 'dynamic' | 'plain'

const { label, colour = 'plain' } = defineProps<{
  label: string
  colour?: FilterToggleColour
}>()

const pressed = defineModel<boolean>({ default: false })

const looks: Record<FilterToggleColour, { mark?: string, on: string }> = {
  static: { mark: 'cwa:bg-type-static cwa:outline-type-static', on: 'cwa:bg-type-static cwa:text-stone-900' },
  dynamic: { mark: 'cwa:bg-type-dynamic cwa:outline-type-dynamic', on: 'cwa:bg-type-dynamic cwa:text-stone-900' },
  plain: { on: 'cwa:bg-accent cwa:text-white cwa:hover:bg-accent-hover' },
}
</script>

<template>
  <button
    type="button"
    :aria-pressed="pressed ? 'true' : 'false'"
    data-testid="filter-toggle"
    :data-colour="colour"
    class="cwa:inline-flex cwa:h-control cwa:shrink-0 cwa:cursor-pointer cwa:items-center cwa:gap-2 cwa:whitespace-nowrap cwa:ps-3 cwa:pe-3.5 cwa:text-label cwa:transition-colors cwa:duration-(--cwa-duration-fast) cwa:ease-out cwa:motion-reduce:transition-none cwa:pointer-coarse:h-hit"
    :class="[focusRing, pressed ? looks[colour].on : 'cwa:bg-field cwa:text-fg cwa:hover:bg-field-hover']"
    @click="pressed = !pressed"
  >
    <CheckGlyph
      v-if="pressed"
      class="cwa:size-3"
    />
    <span
      v-else-if="looks[colour].mark"
      aria-hidden="true"
      data-testid="filter-toggle-mark"
      class="cwa:mx-0.5 cwa:size-2 cwa:shrink-0 cwa:rounded-full cwa:outline-1 cwa:outline-offset-2"
      :class="looks[colour].mark"
    />
    {{ label }}
  </button>
</template>
