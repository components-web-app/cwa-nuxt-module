<!-- A segmented control for choosing one of a few options. -->
<script setup lang="ts">
import { focusRingInset } from '#cwa/templates/components/core/ui/focus-ring'
import { useId } from 'vue'
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import Field from '../core/ui/Field.vue'
import { segmentDisabled } from '../core/ui/field-looks'
import OptionIcon from '../core/ui/OptionIcon.vue'
import { useFieldModel, useFieldProps } from '../core/ui/field-context'
import type { ResourceModelField } from '#cwa/resources/model-editors'

export interface SegmentedOption {
  value: string
  label: string
  /** @internal */
  icon?: string
}

const props = withDefaults(defineProps<{
  label: string
  labelHidden?: boolean
  info?: string
  description?: string
  optional?: boolean
  disabled?: boolean
  disabledReason?: string
  options: SegmentedOption[]
  field?: string
  model?: ResourceModelField<string>
  modelValue?: string | null
}>(), {
  labelHidden: false,
  info: undefined,
  description: undefined,
  optional: false,
  disabled: false,
  disabledReason: undefined,
  field: undefined,
  model: undefined,
  modelValue: undefined,
})

const emit = defineEmits<{ 'update:modelValue': [value: string | null | undefined] }>()

const { model, value, state, locked, held } = useFieldModel<string>(props, emit)
const id = useId()
const fieldProps = useFieldProps(props, { state, model, controlId: id, inactive: () => locked.value })

function choose(next: unknown) {
  if (typeof next === 'string' && next !== value.value) {
    value.value = next
  }
}
</script>

<template>
  <Field
    v-bind="fieldProps"
    :format="candidate => options.find(option => option.value === candidate)?.label ?? String(candidate)"
    hug
  >
    <template #default="{ describedBy, busy, labelId }">
      <ToggleGroupRoot
        :id="id"
        type="single"
        :model-value="value ?? undefined"
        :disabled="disabled || locked"
        :roving-focus="false"
        :aria-labelledby="labelId"
        :aria-describedby="describedBy"
        :aria-busy="busy ? 'true' : undefined"
        data-testid="segmented"
        class="cwa:inline-flex cwa:h-control cwa:max-w-full cwa:overflow-x-auto cwa:bg-field cwa:align-top cwa:[scrollbar-width:none] cwa:pointer-coarse:h-hit"
        @update:model-value="choose"
      >
        <ToggleGroupItem
          v-for="option in options"
          :key="option.value"
          :value="option.value"
          :aria-disabled="held ? 'true' : undefined"
          :class="[focusRingInset, { [segmentDisabled]: disabled || locked || held }]"
          class="cwa:h-full cwa:cursor-pointer cwa:whitespace-nowrap cwa:px-4 cwa:text-control cwa:text-fg-secondary cwa:transition-colors cwa:duration-(--cwa-duration-fast) cwa:enabled:hover:bg-field-hover cwa:focus-visible:z-1 cwa:disabled:cursor-not-allowed cwa:data-[state=on]:bg-accent cwa:data-[state=on]:text-white cwa:data-[state=on]:enabled:hover:bg-accent-hover cwa:motion-reduce:transition-none"
        >
          <OptionIcon
            v-if="option.icon"
            :svg="option.icon"
            class="cwa:me-2 cwa:inline-block cwa:align-text-bottom"
          />{{ option.label }}
        </ToggleGroupItem>
      </ToggleGroupRoot>
    </template>
  </Field>
</template>
