<!-- The kit single-line text input, bound to a resource field, a model or v-model. -->
<script setup lang="ts">
import { computed, defineAsyncComponent, inject, ref, useId, useTemplateRef, watch } from 'vue'
import type { Directive } from 'vue'
import StateGlyph from '../core/ui/StateGlyph.vue'
import RevealButton from '../core/ui/RevealButton.vue'
import Field from '../core/ui/Field.vue'
import type { FieldWidth } from '../core/ui/Field.vue'
import { useFieldModel } from '../core/ui/field-context'
import { fieldBox, fieldDisabled, fieldFill, placeholderLook } from '../core/ui/field-looks'
import type { FieldTone } from '../core/ui/field-looks'
import { formSurfaceKey } from '../core/ui/field-keys'
import type { ResourceModelField } from '#cwa/resources/model-editors'

const props = withDefaults(defineProps<{
  label: string
  labelHidden?: boolean
  info?: string
  description?: string
  optional?: boolean
  placeholder?: string
  width?: FieldWidth
  disabled?: boolean
  disabledReason?: string
  readonly?: boolean
  type?: 'text' | 'email' | 'url' | 'search' | 'password' | 'tel'
  inputmode?: 'text' | 'email' | 'url' | 'search' | 'tel' | 'numeric' | 'decimal' | 'none'
  nullable?: boolean
  invalid?: string
  name?: string
  autocomplete?: string
  required?: boolean
  field?: string
  model?: ResourceModelField<string>
  modelValue?: string | null
  revealable?: boolean
  prefix?: string
  suffix?: string
  passwordRules?: boolean
}>(), {
  labelHidden: false,
  info: undefined,
  description: undefined,
  optional: false,
  placeholder: undefined,
  width: 'md',
  disabled: false,
  disabledReason: undefined,
  readonly: false,
  type: 'text',
  inputmode: undefined,
  nullable: false,
  invalid: undefined,
  name: undefined,
  autocomplete: undefined,
  required: false,
  field: undefined,
  model: undefined,
  modelValue: undefined,
  revealable: false,
  prefix: undefined,
  suffix: undefined,
  passwordRules: false,
})

const emit = defineEmits<{ 'update:modelValue': [value: string | null | undefined] }>()

const { model, value, state, unbound } = useFieldModel<string>(props, emit)
const id = useId()
const invalidId = useId()
const prefixId = useId()
const suffixId = useId()
const rulesId = useId()
const PasswordRules = defineAsyncComponent(() => import('./PasswordRules.vue'))
const input = useTemplateRef<HTMLInputElement>('input')
const onSurface = !!inject(formSurfaceKey, undefined)

const vKeepPrefilledValue: Directive<HTMLInputElement> = {
  created(el) {
    if (!props.field && !props.model && props.autocomplete !== 'off' && el.value && el.value !== (value.value ?? '')) {
      value.value = el.value
    }
  },
}

const canReveal = computed(() => props.revealable && props.type === 'password')
const revealed = ref(false)
const inputType = computed(() => revealed.value ? 'text' : props.type)

watch(() => value.value, (text) => {
  !text && (revealed.value = false)
})

function affixLook(tone: FieldTone) {
  return [
    'cwa:shrink-0 cwa:truncate cwa:cursor-text cwa:select-none cwa:pointer-coarse:text-base',
    props.prefix && props.suffix ? 'cwa:max-w-1/4' : 'cwa:max-w-1/2',
    props.disabled || unbound ? 'cwa:text-fg-disabled' : tone ? 'cwa:text-fg' : 'cwa:text-muted-on-field',
  ]
}

function onInput(event: Event) {
  const text = (event.target as HTMLInputElement).value
  value.value = props.nullable && text === '' ? null : text
}
</script>

<template>
  <Field
    :disabled-reason="disabled ? disabledReason : undefined"
    :label="label"
    :label-hidden="labelHidden"
    :info="info"
    :description="description"
    :optional="optional"
    :width="width"
    :state="state"
    :model="model"
    :control-id="id"
    :inactive="disabled || unbound || readonly"
    :name="field"
    :invalid="invalid"
  >
    <template #default="{ describedBy, tone, busy, labelId }">
      <div
        :class="[fieldBox, readonly ? 'cwa:bg-transparent' : fieldFill(tone, disabled || unbound), { [fieldDisabled]: disabled || unbound }]"
      >
        <span
          v-if="prefix"
          :id="prefixId"
          aria-hidden="true"
          data-testid="input-prefix"
          :class="affixLook(tone)"
          class="cwa:ps-3 cwa:pe-1.5"
          @mousedown.prevent
          @click="input?.focus()"
        >{{ prefix }}</span>
        <input
          :id="id"
          ref="input"
          v-keep-prefilled-value
          :type="inputType"
          :name="name"
          :autocomplete="autocomplete"
          :required="required"
          :inputmode="inputmode"
          :value="value ?? ''"
          :placeholder="placeholder"
          :disabled="disabled || unbound"
          :readonly="readonly"
          :aria-labelledby="prefix || suffix ? [labelId, prefix && prefixId, suffix && suffixId].filter(Boolean).join(' ') : undefined"
          :aria-describedby="[describedBy, invalid && !onSurface ? invalidId : undefined, passwordRules ? rulesId : undefined].filter(Boolean).join(' ') || undefined"
          :aria-invalid="tone === 'danger' || invalid ? 'true' : undefined"
          :aria-busy="busy ? 'true' : undefined"
          class="cwa:h-full cwa:min-w-0 cwa:flex-1 cwa:appearance-none cwa:border-0 cwa:bg-transparent cwa:text-control cwa:text-inherit cwa:outline-none cwa:focus:ring-0 cwa:disabled:cursor-not-allowed cwa:pointer-coarse:text-base"
          :class="[placeholderLook(disabled || unbound), prefix ? 'cwa:ps-0' : 'cwa:ps-3', suffix ? 'cwa:pe-0' : 'cwa:pe-3']"
          @input="onInput"
        >
        <span
          v-if="suffix"
          :id="suffixId"
          aria-hidden="true"
          data-testid="input-suffix"
          :class="affixLook(tone)"
          class="cwa:ps-1.5 cwa:pe-3"
          @mousedown.prevent
          @click="input?.focus()"
        >{{ suffix }}</span>
        <RevealButton
          v-if="canReveal"
          v-model="revealed"
          data-testid="input-reveal"
          noun="password"
          :controls="id"
          :disabled="disabled || unbound"
        />
        <slot name="suffix" />
      </div>
    </template>
    <template #after>
      <span
        v-if="invalid && !onSurface"
        :id="invalidId"
        data-testid="input-invalid"
        class="cwa:inline-flex cwa:items-center cwa:gap-1.5 cwa:whitespace-nowrap cwa:text-control cwa:text-danger-fg"
      >
        <StateGlyph kind="error" />
        {{ invalid }}
      </span>
      <div
        v-if="passwordRules"
        :id="rulesId"
      >
        <PasswordRules :password="value" />
      </div>
    </template>
  </Field>
</template>
