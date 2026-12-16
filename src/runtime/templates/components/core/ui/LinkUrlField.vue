<!-- The URL input of a link field, checking the address on blur or Enter. -->
<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue'
import CwaUiInput from '../../ui/Input.vue'
import { fieldGroupKey } from './field-keys'
import { useAnnounce } from './field-context'
import { isLinkUrl, isOffSiteUrl } from '#cwa/templates/components/core/ui/link-url'

const { field, label } = defineProps<{
  field: string
  label: string
}>()

const group = inject(fieldGroupKey, undefined)
const touched = ref(false)
const value = computed(() => group?.model(field)?.model.value)
const invalid = computed(() => touched.value && value.value && !isLinkUrl(value.value) ? 'Use a page address starting /, a full address starting https://, #section, mailto: or tel:, or choose a page' : undefined)
const announce = useAnnounce()

watch(invalid, (message, previous) => {
  message && !previous && announce(`${label}: ${message}`)
  message !== previous && group?.model(field)?.invalid?.(message)
})

onBeforeUnmount(() => {
  invalid.value && group?.model(field)?.invalid?.(undefined)
})

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    touched.value = true
  }
}
</script>

<template>
  <CwaUiInput
    :field="field"
    :label="label"
    label-hidden
    type="url"
    nullable
    placeholder="https://…"
    @focusin="touched = false"
    @focusout="touched = true"
    @keydown="onKeydown"
  >
    <template
      v-if="isOffSiteUrl(value)"
      #suffix
    >
      <span
        class="cwa:pr-3 cwa:text-fg-muted"
        role="img"
        aria-label="Opens another site"
        data-testid="link-off-site"
      >↗</span>
    </template>
  </CwaUiInput>
</template>
