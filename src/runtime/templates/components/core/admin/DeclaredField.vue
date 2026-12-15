<!-- Renders one field a page data config declares, with the kit control for its kind. -->
<script setup lang="ts">
import { computed } from 'vue'
import type { Component } from 'vue'
import CwaUiDatePicker from '#cwa/templates/components/ui/DatePicker.vue'
import CwaUiInput from '#cwa/templates/components/ui/Input.vue'
import CwaUiMultiSelect from '#cwa/templates/components/ui/MultiSelect.vue'
import CwaUiNumber from '#cwa/templates/components/ui/Number.vue'
import CwaUiSegmented from '#cwa/templates/components/ui/Segmented.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaUiTextarea from '#cwa/templates/components/ui/Textarea.vue'
import CwaUiToggle from '#cwa/templates/components/ui/Toggle.vue'
import type { DialogForm } from '#cwa/templates/components/core/ui/dialog-form'
import type { CwaPageDataFieldMeta } from '#cwa/types'
import { declaredFieldOptions } from './declared-field-options'

const { field, form } = defineProps<{
  field: CwaPageDataFieldMeta
  form: DialogForm
}>()

const CONTROLS: Record<CwaPageDataFieldMeta['kind'], Component> = {
  input: CwaUiInput,
  textarea: CwaUiTextarea,
  number: CwaUiNumber,
  toggle: CwaUiToggle,
  select: CwaUiSelect,
  segmented: CwaUiSegmented,
  multiSelect: CwaUiMultiSelect,
  date: CwaUiDatePicker,
}

const model = form.model(field.field)
const choice = field.options && declaredFieldOptions(model, field.options, field.kind === 'multiSelect')

const bound = computed(() => {
  const optional = !field.requiredOnCreate
  return {
    model: choice?.model ?? model,
    ...(choice && { options: choice.options.value }),
    ...(field.kind === 'select' && { nullable: optional }),
    ...(['input', 'textarea', 'number', 'segmented'].includes(field.kind) && { optional }),
    ...(field.kind === 'number' && { min: field.min, max: field.max, step: field.step }),
  }
})
</script>

<template>
  <component
    :is="CONTROLS[field.kind]"
    :label="field.label"
    :info="field.info"
    v-bind="bound"
  />
</template>
