<!-- The kit's popover surface: its gap, its look and staying open beside its trigger. -->
<template>
  <PopoverContent
    :side-offset="sideOffset"
    :collision-padding="collisionPadding"
    :class="lookClasses[look]"
    @focus-outside="keepForTriggerArea"
  >
    <slot />
  </PopoverContent>
</template>

<script setup lang="ts">
import { PopoverContent } from 'reka-ui'
import { infoPopover } from './field-looks'
import { keepForTriggerArea } from './keep-for-trigger-area'
import { popoverOpen } from './open-motion'
import { popperPlacement } from './popover-gap'

const { look = 'panel', sideOffset = popperPlacement.sideOffset, collisionPadding = popperPlacement.collisionPadding } = defineProps<{
  look?: 'panel' | 'info' | 'own'
  sideOffset?: number
  collisionPadding?: number
}>()

const base = `cwa:admin-font cwa:z-context ${popoverOpen}`
const lookClasses = {
  panel: `${base} cwa:bg-surface-menu cwa:text-fg cwa:shadow-popover cwa:outline-1 cwa:outline-transparent`,
  info: infoPopover,
  own: base,
}
</script>
