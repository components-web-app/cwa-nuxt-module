<!-- An icon button that copies text to the clipboard, then shows and announces whether it worked. -->
<script setup lang="ts">
import CwaUiButton from '../../ui/Button.vue'
import { useAnnounce } from './announce'
import { useCopyFeedback } from './copy-feedback'

const { text, label, copied, failed } = defineProps<{
  text: string
  label: string
  copied: string
  failed: string
}>()

const announce = useAnnounce()
const { copy, icon } = useCopyFeedback()

async function onClick() {
  announce(await copy(text) ? copied : failed)
}
</script>

<template>
  <CwaUiButton
    variant="ghost"
    size="sm"
    icon-only
    :icon="icon"
    :label="label"
    @click="onClick"
  />
</template>
