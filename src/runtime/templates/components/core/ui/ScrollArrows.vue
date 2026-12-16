<!-- Pointer-only arrows that scroll a row sideways when more is hidden that way. -->
<script setup lang="ts">
import ChevronDownIcon from '../../ui/icon/ChevronDownIcon.vue'
import type { ScrollDirection } from './scroll-overflow'

const { start, end } = defineProps<{
  start: boolean
  end: boolean
}>()

const emit = defineEmits<{ step: [direction: ScrollDirection] }>()

const arrowClass = 'cwa:absolute cwa:inset-y-0 cwa:z-[2] cwa:flex cwa:w-6 cwa:cursor-pointer cwa:items-center cwa:justify-center cwa:text-fg-muted cwa:transition-colors cwa:duration-(--cwa-duration-fast) cwa:motion-reduce:transition-none cwa:hover:text-fg'
</script>

<template>
  <button
    v-if="start"
    type="button"
    tabindex="-1"
    aria-hidden="true"
    data-testid="scroll-start"
    :class="[arrowClass, 'cwa:left-0']"
    @mousedown.prevent
    @click="emit('step', -1)"
  >
    <ChevronDownIcon class="cwa:size-4 cwa:rotate-90" />
  </button>
  <button
    v-if="end"
    type="button"
    tabindex="-1"
    aria-hidden="true"
    data-testid="scroll-end"
    :class="[arrowClass, 'cwa:right-0']"
    @mousedown.prevent
    @click="emit('step', 1)"
  >
    <ChevronDownIcon class="cwa:size-4 cwa:-rotate-90" />
  </button>
</template>
