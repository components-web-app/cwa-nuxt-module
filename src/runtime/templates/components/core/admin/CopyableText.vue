<!-- Text with a Copy button beside it, named after what it copies (ID, path, fingerprint, pseudonym). -->
<script setup lang="ts">
import { computed } from 'vue'
import CopyButton from '#cwa/templates/components/core/ui/CopyButton.vue'

defineOptions({ inheritAttrs: false })

const { text, kind = 'id' } = defineProps<{
  text: string
  kind?: 'id' | 'path' | 'fingerprint' | 'pseudonym'
}>()

defineSlots<{
  default?: () => any
}>()

const COPIES = {
  id: { name: 'ID', noun: 'ID' },
  path: { name: 'path', noun: 'Path' },
  fingerprint: { name: 'fingerprint', noun: 'Fingerprint' },
  pseudonym: { name: 'pseudonym', noun: 'Pseudonym' },
}

const copy = computed(() => {
  const { name, noun } = COPIES[kind]
  return { label: `Copy ${name} ${text}`, copied: `${noun} copied`, failed: `The ${name} couldn't be copied` }
})
</script>

<template>
  <span class="cwa:flex cwa:min-w-0 cwa:items-start cwa:gap-1">
    <slot>
      <span v-bind="$attrs">{{ text }}</span>
    </slot>
    <CopyButton
      :text="text"
      :label="copy.label"
      :copied="copy.copied"
      :failed="copy.failed"
      data-testid="copy-text"
      class="cwa:-my-1.5 cwa:pointer-coarse:-my-3"
    />
  </span>
</template>
