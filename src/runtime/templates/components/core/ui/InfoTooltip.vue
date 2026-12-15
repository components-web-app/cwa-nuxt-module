<!-- A tooltip on the information surface, anchored to an element and opened by its caller. -->
<script setup lang="ts">
import { PopoverArrow, PopoverContent, PopoverPortal, PopoverRoot } from 'reka-ui'
import { infoArrow, infoPopover } from './field-looks'
import { POPOVER_GAP } from './popover-gap'

defineOptions({ inheritAttrs: false })

const { text, reference, side = 'top' } = defineProps<{
  text: string
  reference?: HTMLElement
  side?: 'top' | 'right' | 'bottom'
}>()

const open = defineModel<boolean>('open', { required: true })
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverPortal>
      <PopoverContent
        v-bind="$attrs"
        :reference="reference"
        :side="side"
        :side-offset="POPOVER_GAP"
        :collision-padding="8"
        aria-hidden="true"
        :class="infoPopover"
        @open-auto-focus.prevent
        @close-auto-focus.prevent
      >
        <p class="cwa:m-0 cwa:trim-text">
          {{ text }}
        </p>
        <PopoverArrow
          :width="14"
          :height="7"
          :class="infoArrow"
        >
          <path
            d="M0 0L6 6L12 0"
            vector-effect="non-scaling-stroke"
          />
        </PopoverArrow>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
