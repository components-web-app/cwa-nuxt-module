<script setup lang="ts">
import { getCurrentInstance } from 'vue'
import { consola } from 'consola'
import InlineEdit from '../core/ui/InlineEdit.vue'
import type { ResourceModelField } from '#cwa/resources/model-editors'

const props = defineProps<{
  model: ResourceModelField<string>
  label: string
  placeholder?: string
  tag?: string
}>()

const app = getCurrentInstance()?.appContext.app
if (import.meta.env.DEV && app && !warnedApps.has(app)) {
  warnedApps.add(app)
  consola.warn('CwaUiInlineEdit is deprecated and will be removed in the next alpha without further warning. Use CwaUiInlineText instead.')
}
</script>

<script lang="ts">
const warnedApps = new WeakSet<object>()
</script>

<template>
  <InlineEdit
    :model="props.model"
    :label="props.label"
    :placeholder="props.placeholder"
    :tag="props.tag"
  />
</template>
