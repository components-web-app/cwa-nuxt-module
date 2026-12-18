<!-- Chooses the days a report covers: a day, week, month, quarter or year, the one before or after, or any range. -->
<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, useId } from 'vue'
import { parseDate, toCalendarDate } from '@internationalized/date'
import type { CalendarDate } from '@internationalized/date'
import { PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import type { DateRange } from 'reka-ui'
import ChevronGlyph from '../core/ui/ChevronGlyph.vue'
import PopoverSurface from '../core/ui/PopoverSurface.vue'
import { focusRingInset } from '../core/ui/focus-ring'
import { changeUnit, currentDay, customPeriod, periodAround, periodName, periodPresets, periodUnits, stepPeriod } from '../core/ui/period'
import type { Period, PeriodUnit } from '../core/ui/period'
import Calendar from './Calendar.vue'
import CwaUiSegmented from './Segmented.vue'

const { label, initial = 'month', locale = 'en-GB' } = defineProps<{
  label: string
  initial?: PeriodUnit
  locale?: string
}>()

const period = defineModel<Period | null>({ default: null })

const id = useId()
const open = ref(false)
const now = shallowRef<CalendarDate>()

onMounted(() => {
  now.value = currentDay()
  period.value ??= periodAround(initial, now.value, locale)
})

const unit = computed({
  get: () => period.value?.unit,
  set: (next) => {
    if (next && next !== 'custom' && period.value) {
      period.value = changeUnit(period.value, next, currentDay(), locale)
    }
  },
})

const text = computed(() => period.value ? periodName(period.value, locale) : '')
const noun = computed(() => !period.value || period.value.unit === 'custom' ? 'period' : period.value.unit)
const next = computed(() => period.value && stepPeriod(period.value, 1, locale))
const atEnd = computed(() => !next.value || !now.value || parseDate(next.value.from).compare(now.value) > 0)
const presets = computed(() => now.value ? periodPresets(now.value, locale) : [])
const range = computed<DateRange | undefined>(() => period.value ? { start: parseDate(period.value.from), end: parseDate(period.value.to) } : undefined)

function isChosen(preset: Period) {
  return preset.from === period.value?.from && preset.to === period.value.to
}

function step(by: 1 | -1) {
  if (period.value && (by < 0 || !atEnd.value)) {
    period.value = stepPeriod(period.value, by, locale)
  }
}

function onOpen(value: boolean) {
  now.value = currentDay()
  open.value = value
}

function choose(chosen: Period) {
  period.value = chosen
  open.value = false
}

function onRange(picked?: DateRange) {
  if (picked?.start && picked.end) {
    choose(customPeriod(toCalendarDate(picked.start), toCalendarDate(picked.end)))
  }
}

const part = `${focusRingInset} cwa:h-full cwa:cursor-pointer cwa:text-control cwa:text-fg cwa:transition-colors cwa:duration-(--cwa-duration-fast)`
const arrow = `${part} cwa:grid cwa:w-control cwa:shrink-0 cwa:place-items-center cwa:pointer-coarse:w-hit`
</script>

<template>
  <div
    role="group"
    :aria-label="label"
    data-testid="period-picker"
    class="cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-3"
  >
    <CwaUiSegmented
      v-model="unit"
      label="Show by"
      label-hidden
      :options="periodUnits"
      data-testid="period-unit"
    />
    <div class="cwa:flex cwa:h-control cwa:min-w-0 cwa:items-stretch cwa:bg-field cwa:pointer-coarse:h-hit cwa:max-sm:w-full">
      <button
        type="button"
        :aria-label="`Previous ${noun}`"
        data-testid="period-previous"
        :class="[arrow, 'cwa:hover:bg-field-hover']"
        @click="step(-1)"
      >
        <ChevronGlyph class="cwa:size-3 cwa:rotate-90" />
      </button>
      <PopoverRoot
        :open="open"
        @update:open="onOpen"
      >
        <PopoverTrigger
          :aria-labelledby="`${id}-action ${id}-value`"
          data-testid="period-trigger"
          :class="[part, 'cwa:flex cwa:min-w-56 cwa:flex-1 cwa:items-center cwa:justify-center cwa:gap-2 cwa:border-x cwa:border-surface cwa:px-3 cwa:hover:bg-field-hover cwa:aria-expanded:bg-field-hover cwa:aria-expanded:shadow-[inset_0_-2px_0_currentColor]']"
        >
          <span
            :id="`${id}-action`"
            hidden
          >Choose dates,</span>
          <svg
            class="cwa:size-4 cwa:shrink-0 cwa:text-fg-muted"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            aria-hidden="true"
          >
            <path d="M3.5 4.5h13v12h-13zM3.5 8.5h13M7 3v3M13 3v3" />
          </svg>
          <span
            :id="`${id}-value`"
            data-testid="period-value"
            class="cwa:truncate cwa:tabular-nums"
          >{{ text }}</span>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverSurface
            align="center"
            role="dialog"
            :aria-label="`${label}: choose dates`"
            data-testid="period-popover"
            class="cwa:flex cwa:max-h-(--reka-popover-content-available-height) cwa:max-w-(--reka-popover-content-available-width) cwa:overflow-y-auto cwa:max-sm:w-80 cwa:max-sm:flex-col"
          >
            <ul
              aria-label="Quick choices"
              class="cwa:m-0 cwa:flex cwa:list-none cwa:flex-col cwa:p-2 cwa:max-sm:flex-row cwa:max-sm:flex-wrap"
            >
              <li
                v-for="preset in presets"
                :key="preset.label"
              >
                <button
                  type="button"
                  :aria-pressed="isChosen(preset.period) ? 'true' : 'false'"
                  data-testid="period-preset"
                  class="cwa:h-control cwa:w-full cwa:cursor-pointer cwa:whitespace-nowrap cwa:px-3 cwa:text-start cwa:text-control cwa:pointer-coarse:h-hit"
                  :class="[focusRingInset, isChosen(preset.period) ? 'cwa:bg-accent cwa:text-white' : 'cwa:text-fg cwa:hover:bg-button']"
                  @click="choose(preset.period)"
                >
                  {{ preset.label }}
                </button>
              </li>
            </ul>
            <div class="cwa:p-3">
              <Calendar
                range
                :model-value="range"
                :max-value="now"
                :locale="locale"
                @update:model-value="onRange"
              />
            </div>
          </PopoverSurface>
        </PopoverPortal>
      </PopoverRoot>
      <button
        type="button"
        :aria-label="`Next ${noun}`"
        :aria-disabled="atEnd ? 'true' : undefined"
        data-testid="period-next"
        :class="[arrow, atEnd ? 'cwa:cursor-not-allowed cwa:opacity-50' : 'cwa:hover:bg-field-hover']"
        @click="step(1)"
      >
        <ChevronGlyph class="cwa:size-3 cwa:-rotate-90" />
      </button>
    </div>
    <span
      role="status"
      class="cwa:sr-only"
      data-testid="period-announcer"
    >{{ text }}</span>
  </div>
</template>
