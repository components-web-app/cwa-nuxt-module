<!-- A tooltip on the information surface, anchored to an element and opened by its caller. -->
<script setup lang="ts">
import PopoverSurface from '#cwa/templates/components/core/ui/PopoverSurface.vue'
import { PopoverArrow, PopoverPortal, PopoverRoot } from 'reka-ui'
import { infoArrow } from './field-looks'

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
      <PopoverSurface
        v-bind="$attrs"
        :reference="reference"
        :side="side"
        aria-hidden="true"
        look="info"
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
      </PopoverSurface>
    </PopoverPortal>
  </PopoverRoot>
</template>
