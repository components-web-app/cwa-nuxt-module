<!-- A popover anchored to a disabled button that says why it is unavailable. -->
<script setup lang="ts">
import PopoverSurface from '#cwa/templates/components/core/ui/PopoverSurface.vue'
import { onMounted } from 'vue'
import { PopoverAnchor, PopoverArrow, PopoverPortal, PopoverRoot } from 'reka-ui'
import { useAnnounce } from './field-context'
import { infoArrow } from './field-looks'

const { anchor, label, text } = defineProps<{
  anchor: HTMLElement
  label: string
  text: string
}>()

const emit = defineEmits<{ close: [] }>()

const announce = useAnnounce()
onMounted(() => announce(text))
</script>

<template>
  <PopoverRoot
    :open="true"
    @update:open="open => open || emit('close')"
  >
    <PopoverAnchor :reference="anchor" />
    <PopoverPortal>
      <PopoverSurface
        side="top"
        :aria-label="label"
        data-testid="button-reason"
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
