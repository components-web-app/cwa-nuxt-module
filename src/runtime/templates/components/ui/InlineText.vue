<!-- Shows text on the page, swapping in its inline editor in edit mode once the editor has loaded. -->
<script setup lang="ts">
import { watch } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { inlineEditor, loadInlineEditor } from '../core/ui/inline-editor-loader'
import type { ResourceModelField } from '#cwa/resources/model-editors'

const props = defineProps<{
  model: ResourceModelField<string>
  label: string
  placeholder?: string
  tag?: string
}>()

defineSlots<{ default?: () => any }>()

const $cwa = useCwa()
const editor = inlineEditor()

if (import.meta.client) {
  watch(() => $cwa.admin.isEditing, editing => editing && loadInlineEditor(), { immediate: true })
}
</script>

<template>
  <component
    :is="editor"
    v-if="$cwa.admin.isEditing && editor && !props.model.readOnly?.value"
    :model="props.model"
    :label="props.label"
    :placeholder="props.placeholder"
    :tag="props.tag"
  />
  <slot v-else>
    {{ props.model.model.value ?? '' }}
  </slot>
</template>
