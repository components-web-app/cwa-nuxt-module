<!-- The admin's date and time field: typed segments plus a calendar, saving a UTC ISO string or null. -->
<script setup lang="ts">
import PopoverSurface from '#cwa/templates/components/core/ui/PopoverSurface.vue'
import { computed, inject, nextTick, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
import type { ComponentPublicInstance } from 'vue'
import { consola as logger } from 'consola'
import type { DateValue } from '@internationalized/date'
import { CalendarDateTime, toCalendarDate } from '@internationalized/date'
import { PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { isZonedDateTime } from 'reka-ui/date'
import { dateTimeZoneLabel, earliestSelectable, formatDateTime, fromLocalDateTime, toLocalDateTime } from '#cwa/resources/date-time-input'
import type { ResourceModelField } from '#cwa/resources/model-editors'
import Field from '../core/ui/Field.vue'
import type { FieldWidth } from '../core/ui/Field.vue'
import { useFieldModel, useFieldProps } from '../core/ui/field-context'
import { formSurfaceKey } from '../core/ui/field-keys'
import StateGlyph from '../core/ui/StateGlyph.vue'
import { fieldBox, fieldFill } from '../core/ui/field-looks'
import { focusRingInset } from '../core/ui/focus-ring'
import Calendar from './Calendar.vue'
import InputDate from './InputDate.vue'
import CwaUiButton from './Button.vue'

const props = withDefaults(defineProps<{
  label: string
  labelHidden?: boolean
  info?: string
  description?: string
  invalid?: string
  width?: FieldWidth
  min?: string
  minuteStep?: number
  locale?: string
  clearable?: boolean
  disabled?: boolean
  disabledReason?: string
  field?: string
  model?: ResourceModelField<string>
  modelValue?: string | null
}>(), {
  labelHidden: false,
  info: undefined,
  description: undefined,
  invalid: undefined,
  width: 'md',
  min: undefined,
  minuteStep: 5,
  locale: 'en-GB',
  clearable: false,
  disabled: false,
  disabledReason: undefined,
  field: undefined,
  model: undefined,
  modelValue: undefined,
})

const emit = defineEmits<{
  'update:modelValue': [value: string | null | undefined]
}>()

const { model, value, state, locked, held: inConflict } = useFieldModel<string>(props, emit)
const id = useId()
const fieldProps = useFieldProps(props, { state, model, controlId: id, inactive: () => locked.value })
const invalidId = useId()
const onSurface = !!inject(formSurfaceKey, undefined)
const inactive = computed(() => props.disabled || locked.value)

const open = ref(false)
watch(inConflict, (conflicted) => {
  if (conflicted) {
    open.value = false
  }
})
const held = shallowRef<DateValue>()

const localValue = computed(() => toLocalDateTime(value.value))
watch(value, () => {
  held.value = undefined
})
const timeZone = computed(() => dateTimeZoneLabel(value.value))

let duplicateChecked = false
watch(localValue, (local) => {
  if (!local || duplicateChecked) {
    return
  }
  duplicateChecked = true
  if (!isZonedDateTime(local)) {
    logger.warn('[CWA] Two copies of @internationalized/date are installed, so reka-ui cannot read the date picker value and its time is not shown. Run `pnpm dedupe` (or your package manager\'s equivalent) to keep one copy.')
  }
}, { immediate: true })
const earliest = computed(() => props.min ? earliestSelectable(props.min, props.minuteStep) : undefined)
const localMin = computed(() => toLocalDateTime(earliest.value))
const calendarValue = computed(() => localValue.value ? toCalendarDate(localValue.value) : undefined)
const calendarMin = computed(() => localMin.value ? toCalendarDate(localMin.value) : undefined)

const shownInvalid = computed(() => props.invalid ?? (held.value && earliest.value ? `Choose ${formatDateTime(earliest.value)} or later.` : undefined))

function beforeMin(chosen: string) {
  return !!earliest.value && new Date(chosen).getTime() < new Date(earliest.value).getTime()
}

function commit(chosen: string | null) {
  held.value = undefined
  if (!chosen) {
    return
  }
  const next = beforeMin(chosen) ? earliest.value! : chosen
  if (next !== value.value) {
    value.value = next
  }
}

const trigger = useTemplateRef<ComponentPublicInstance>('trigger')

async function clear() {
  held.value = undefined
  if (value.value) {
    value.value = null
  }
  await nextTick()
  trigger.value?.$el.focus()
}

function onFieldUpdate(local?: DateValue) {
  const chosen = fromLocalDateTime(local)
  if (local && chosen && beforeMin(chosen)) {
    held.value = local
    return
  }
  commit(chosen)
}

function onFieldFocusout(event: FocusEvent) {
  const field = event.currentTarget as HTMLElement
  if (!held.value || field.contains(event.relatedTarget as Node | null)) {
    return
  }
  commit(fromLocalDateTime(held.value))
}

function onCalendarUpdate(date?: DateValue) {
  if (!date) {
    return
  }
  const current = localValue.value
  const picked = current
    ? current.set({ year: date.year, month: date.month, day: date.day })
    : new CalendarDateTime(date.year, date.month, date.day, 9, 0)
  commit(fromLocalDateTime(picked))
  open.value = false
}
</script>

<template>
  <Field
    v-bind="fieldProps"
    :invalid="shownInvalid"
    :format="value => typeof value === 'string' ? formatDateTime(value) : ''"
  >
    <template #default="{ describedBy, tone, busy, labelId }">
      <InputDate
        :id="id"
        :aria-labelledby="labelId"
        :aria-describedby="[describedBy, shownInvalid && !onSurface ? invalidId : undefined].filter(Boolean).join(' ') || undefined"
        :aria-invalid="tone === 'danger' || shownInvalid ? 'true' : undefined"
        :aria-busy="busy ? 'true' : undefined"
        :model-value="held ?? localValue"
        granularity="minute"
        :hour-cycle="24"
        :step="{ minute: minuteStep }"
        :min-value="localMin"
        :locale="locale"
        :disabled="inactive"
        :readonly="inConflict"
        :class="[fieldBox, fieldFill(shownInvalid ? 'danger' : tone, inactive), 'cwa:pl-3']"
        @update:model-value="onFieldUpdate"
        @focusout="onFieldFocusout"
      >
        <PopoverRoot
          :open="open"
          @update:open="open = $event && !inConflict"
        >
          <PopoverTrigger
            ref="trigger"
            data-date-picker-trigger
            aria-label="Choose a date"
            :title="`Times are in ${timeZone}`"
            :disabled="inactive"
            :class="[focusRingInset, 'cwa:flex cwa:h-control cwa:w-control cwa:shrink-0 cwa:cursor-pointer cwa:items-center cwa:justify-center cwa:text-fg-muted cwa:hover:text-fg cwa:aria-expanded:text-accent-fg cwa:disabled:cursor-not-allowed cwa:pointer-coarse:size-hit']"
          >
            <svg
              class="cwa:size-4"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              aria-hidden="true"
            >
              <rect
                x="3.5"
                y="4.5"
                width="13"
                height="12"
                rx="1.5"
                stroke-width="1.5"
              />
              <path
                d="M3.5 8.5h13M7 3v3M13 3v3"
                stroke-width="1.5"
                stroke-linecap="round"
              />
            </svg>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverSurface
              align="end"
              role="dialog"
              :aria-label="`${label}: choose a date`"
              class="cwa:p-3"
            >
              <Calendar
                :model-value="calendarValue"
                :min-value="calendarMin"
                :locale="locale"
                :calendar-label="label"
                initial-focus
                @update:model-value="onCalendarUpdate"
              />
            </PopoverSurface>
          </PopoverPortal>
        </PopoverRoot>
      </InputDate>
    </template>
    <template #beside>
      <CwaUiButton
        v-if="clearable && (value || held) && !inactive"
        label="Clear"
        :aria-label="`Clear ${label}`"
        size="sm"
        variant="ghost"
        data-testid="date-picker-clear"
        @click="clear"
      />
    </template>
    <template #after>
      <span
        v-if="shownInvalid && !onSurface"
        :id="invalidId"
        data-testid="date-picker-invalid"
        class="cwa:inline-flex cwa:items-center cwa:gap-1.5 cwa:whitespace-nowrap cwa:text-control cwa:text-danger-fg"
      >
        <StateGlyph kind="error" />
        {{ shownInvalid }}
      </span>
    </template>
  </Field>
</template>
