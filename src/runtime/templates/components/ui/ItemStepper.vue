<!-- Moves an open item to the one before or after it: ‹ 3 of 24 ›. -->
<script setup lang="ts">
import { computed, inject } from 'vue'
import ChevronGlyph from '../core/ui/ChevronGlyph.vue'
import { confirmLeaveItemKey } from '../core/ui/field-keys'
import { focusRingInset } from '../core/ui/focus-ring'

const { total, noun = 'item' } = defineProps<{
  total: number
  noun?: string
}>()

const position = defineModel<number>({ required: true })

const confirmLeave = inject(confirmLeaveItemKey, undefined)

const first = computed(() => position.value <= 1)
const last = computed(() => position.value >= total)

async function step(by: 1 | -1) {
  const target = position.value + by
  if (target < 1 || target > total || (confirmLeave && !await confirmLeave())) {
    return
  }
  position.value = target
}

const arrow = `${focusRingInset} cwa:grid cwa:size-hit cwa:shrink-0 cwa:place-items-center cwa:text-fg cwa:transition-colors cwa:duration-(--cwa-duration-fast)`

function arrowLook(disabled: boolean) {
  return disabled ? 'cwa:cursor-not-allowed cwa:opacity-50' : 'cwa:cursor-pointer cwa:hover:bg-button'
}
</script>

<template>
  <div
    v-if="total > 1"
    role="group"
    :aria-label="`Move between ${noun}s`"
    data-testid="item-stepper"
    class="cwa:flex cwa:shrink-0 cwa:items-center"
  >
    <button
      type="button"
      :aria-label="`Previous ${noun}`"
      :aria-disabled="first ? 'true' : undefined"
      data-testid="item-previous"
      :class="[arrow, arrowLook(first)]"
      @click="step(-1)"
    >
      <ChevronGlyph class="cwa:size-3 cwa:rotate-90" />
    </button>
    <span
      role="status"
      data-testid="item-position"
      class="cwa:whitespace-nowrap cwa:text-label cwa:tabular-nums cwa:text-fg-secondary"
    >{{ position }} of {{ total }}</span>
    <button
      type="button"
      :aria-label="`Next ${noun}`"
      :aria-disabled="last ? 'true' : undefined"
      data-testid="item-next"
      :class="[arrow, arrowLook(last)]"
      @click="step(1)"
    >
      <ChevronGlyph class="cwa:size-3 cwa:-rotate-90" />
    </button>
  </div>
</template>
