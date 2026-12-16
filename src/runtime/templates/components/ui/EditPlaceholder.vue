<!-- An edit-mode placeholder box holding an add cue, with its label and info read out or shown on hover. -->
<script setup lang="ts">
import { useId, useTemplateRef } from 'vue'
import InfoTooltip from '../core/ui/InfoTooltip.vue'
import { useHoverTip } from '../core/ui/hover-tip'

const { label, info } = defineProps<{
  label: string
  info?: string
}>()

const labelId = useId()
const infoId = useId()
const cue = useTemplateRef<HTMLElement>('cue')
const { open, show, hide, onPointerenter, onPointerleave } = useHoverTip()

function onFocusin(event: FocusEvent) {
  (event.target as HTMLElement).matches?.(':focus-visible') !== false && show()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    event.stopPropagation()
    hide()
  }
}
</script>

<template>
  <div
    role="group"
    :aria-labelledby="labelId"
    :aria-describedby="info ? infoId : undefined"
    data-testid="edit-placeholder"
    class="cwa:flex cwa:min-h-16 cwa:flex-col cwa:items-center cwa:justify-center cwa:gap-2 cwa:border cwa:border-line cwa:bg-surface cwa:p-4 cwa:text-center cwa:text-label cwa:text-fg-muted"
  >
    <span
      :id="labelId"
      class="cwa:sr-only"
    >{{ label }}</span>
    <span
      v-if="info"
      :id="infoId"
      class="cwa:sr-only"
    >{{ info }}</span>
    <span
      ref="cue"
      data-testid="edit-placeholder-cue"
      class="cwa:inline-flex"
      @pointerenter="onPointerenter"
      @pointerleave="onPointerleave"
      @focusin="onFocusin"
      @focusout="hide"
      @keydown="onKeydown"
    >
      <slot :described-by="info ? infoId : undefined" />
    </span>
    <InfoTooltip
      v-if="info"
      v-model:open="open"
      :text="info"
      :reference="cue ?? undefined"
      data-testid="edit-placeholder-tooltip"
      @pointerenter="onPointerenter"
      @pointerleave="onPointerleave"
    />
  </div>
</template>
