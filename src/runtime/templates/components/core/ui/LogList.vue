<!-- A log's entries as one line each under their day, opening in place, or as raw text. -->
<script setup lang="ts">
import { nextTick, useId, useTemplateRef, watch } from 'vue'
import Alert from '../../ui/Alert.vue'
import Button from '../../ui/Button.vue'
import XMarkIcon from '../../ui/icon/XMarkIcon.vue'
import ChevronGlyph from './ChevronGlyph.vue'
import { belongsToOpenControl } from './escape-owner'
import { focusRingInset } from './focus-ring'
import { hoverRow } from './kit-looks'

export interface LogListLine {
  key: string
  time: string
  title: string
  text?: string
  end?: string
  count?: number
  failed?: boolean
  raw?: string
}

export interface LogListDay {
  label: string
  lines: LogListLine[]
}

const { days, label, empty = 'None', failed, raw = false } = defineProps<{
  days?: LogListDay[]
  label: string
  empty?: string
  failed?: string
  raw?: boolean
}>()

const opened = defineModel<string>('opened')
const emit = defineEmits<{ retry: [] }>()

defineSlots<{
  detail?: (props: { line: LogListLine }) => unknown
}>()

const id = useId()
const root = useTemplateRef<HTMLElement>('root')

function toggle(key: string) {
  opened.value = opened.value === key ? undefined : key
}

function move(event: KeyboardEvent, by: 1 | -1) {
  const lines = [...root.value!.querySelectorAll<HTMLElement>('[data-testid="log-list-line"]')]
  const next = lines[lines.indexOf(event.currentTarget as HTMLElement) + by]
  next?.focus()
}

function closeFromInside(event: KeyboardEvent) {
  const detail = event.currentTarget as HTMLElement
  if (event.defaultPrevented || belongsToOpenControl(event, detail)) {
    return
  }
  event.preventDefault()
  opened.value = undefined
  detail.parentElement?.querySelector<HTMLElement>('[data-testid="log-list-line"]')?.focus()
}

async function focusList(options?: FocusOptions) {
  await nextTick()
  root.value?.querySelector<HTMLElement>('[data-log-list]')?.focus(options)
}

watch(() => failed, now => !now && root.value?.querySelector('[data-testid="alert"]')?.contains(document.activeElement) && focusList())

defineExpose({ focusList })
</script>

<template>
  <div
    ref="root"
    data-testid="log-list"
    data-cwa-flush
    class="cwa:@container cwa:min-w-0"
  >
    <p
      role="status"
      class="cwa:sr-only"
    >
      {{ failed ?? (days ? '' : `Loading ${label}`) }}
    </p>
    <Alert
      v-if="failed"
      tone="danger"
      :title="failed"
      class="cwa:mb-4"
    >
      <template #actions>
        <Button
          label="Retry"
          data-testid="log-list-retry"
          @click="emit('retry')"
        />
      </template>
    </Alert>
    <div
      v-if="days?.length"
      role="group"
      tabindex="-1"
      data-log-list
      :aria-label="label"
      class="cwa:bg-surface cwa:outline-1 cwa:outline-transparent"
    >
      <template
        v-for="(day, dayIndex) in days"
        :key="day.label"
      >
        <p
          :id="`${id}-${dayIndex}`"
          data-testid="log-list-day"
          class="cwa:m-0 cwa:bg-button cwa:px-4 cwa:py-1.5 cwa:text-helper cwa:font-semibold cwa:text-fg"
        >
          {{ day.label }}
        </p>
        <ul
          role="list"
          :aria-labelledby="`${id}-${dayIndex}`"
          class="cwa:m-0 cwa:list-none cwa:p-0"
        >
          <li
            v-for="(line, index) in day.lines"
            :key="line.key"
            class="cwa:border-t cwa:border-surface-raised cwa:first:border-t-0"
          >
            <button
              type="button"
              :aria-expanded="opened === line.key"
              :aria-controls="opened === line.key ? `${id}-${dayIndex}-${index}` : undefined"
              data-testid="log-list-line"
              class="cwa:w-full cwa:cursor-pointer cwa:px-4 cwa:text-start cwa:text-fg-secondary cwa:aria-expanded:bg-surface-hover"
              :class="[focusRingInset, hoverRow, raw
                ? 'cwa:block cwa:min-h-8 cwa:py-1 cwa:pointer-coarse:min-h-hit'
                : 'cwa:grid cwa:min-h-9 cwa:grid-cols-[0.75rem_minmax(0,1fr)_auto] cwa:items-center cwa:gap-x-3 cwa:py-1.5 cwa:pointer-coarse:min-h-hit cwa:@xl:grid-cols-[4.25rem_0.75rem_minmax(0,10.5rem)_minmax(0,1fr)_minmax(0,7rem)_0.75rem]']"
              @click="toggle(line.key)"
              @keydown.down.prevent="move($event, 1)"
              @keydown.up.prevent="move($event, -1)"
            >
              <span
                v-if="raw"
                data-testid="log-list-raw"
                class="cwa:block cwa:truncate cwa:font-mono cwa:text-helper"
                :class="line.failed ? 'cwa:text-danger-fg' : 'cwa:text-fg-secondary'"
              >{{ line.raw }}</span>
              <template v-else>
                <span class="cwa:col-start-3 cwa:row-start-1 cwa:font-mono cwa:text-helper cwa:text-fg-muted cwa:@xl:col-start-1">{{ line.time }}</span>
                <span class="cwa:col-start-1 cwa:row-start-1 cwa:text-danger-fg cwa:@xl:col-start-2">
                  <template v-if="line.failed">
                    <XMarkIcon
                      aria-hidden="true"
                      data-testid="log-list-failed"
                      class="cwa:size-3"
                    /><span class="cwa:sr-only">Failed: </span>
                  </template>
                </span>
                <span class="cwa:col-start-2 cwa:row-start-1 cwa:flex cwa:min-w-0 cwa:items-center cwa:gap-2 cwa:@xl:col-start-3">
                  <span
                    class="cwa:truncate cwa:text-label cwa:font-semibold"
                    :class="line.failed ? 'cwa:text-danger-fg' : 'cwa:text-fg'"
                  >{{ line.title }}</span>
                  <span
                    v-if="line.count && line.count > 1"
                    data-testid="log-list-count"
                    class="cwa:shrink-0 cwa:bg-button cwa:px-1.5 cwa:text-helper cwa:font-semibold cwa:tabular-nums cwa:text-fg"
                  ><span aria-hidden="true">×{{ line.count }}</span><span class="cwa:sr-only">{{ line.count }} times</span></span>
                </span>
                <span class="cwa:col-span-2 cwa:col-start-2 cwa:row-start-2 cwa:truncate cwa:text-label cwa:@xl:col-span-1 cwa:@xl:col-start-4 cwa:@xl:row-start-1">{{ line.text }}</span>
                <span class="cwa:hidden cwa:truncate cwa:font-mono cwa:text-helper cwa:text-fg-muted cwa:@xl:col-start-5 cwa:@xl:row-start-1 cwa:@xl:block">{{ line.end }}</span>
                <ChevronGlyph
                  class="cwa:hidden cwa:text-fg-muted cwa:@xl:col-start-6 cwa:@xl:row-start-1 cwa:@xl:block"
                  :class="{ 'cwa:-rotate-90': opened !== line.key }"
                />
              </template>
            </button>
            <div
              v-if="opened === line.key"
              :id="`${id}-${dayIndex}-${index}`"
              data-testid="log-list-detail"
              class="cwa:bg-surface-hover cwa:px-4 cwa:pt-2 cwa:pb-5 cwa:@xl:ps-[7.25rem]"
              @keydown.esc="closeFromInside"
            >
              <slot
                name="detail"
                :line="line"
              />
            </div>
          </li>
        </ul>
      </template>
    </div>
    <p
      v-else-if="days"
      tabindex="-1"
      data-log-list
      data-testid="log-list-empty"
      class="cwa:m-0 cwa:bg-surface cwa:px-5 cwa:py-4 cwa:text-control cwa:text-fg-muted cwa:outline-1 cwa:outline-transparent"
    >
      {{ empty }}
    </p>
    <div
      v-else-if="!failed"
      aria-hidden="true"
      data-testid="log-list-loading"
      class="cwa:bg-surface"
    >
      <div
        v-for="row in 6"
        :key="row"
        class="cwa:flex cwa:h-9 cwa:items-center cwa:gap-6 cwa:border-b cwa:border-surface-raised cwa:px-4"
      >
        <span class="cwa:skeleton cwa:block cwa:h-3 cwa:w-16" />
        <span class="cwa:skeleton cwa:block cwa:h-3 cwa:w-1/3" />
      </div>
    </div>
  </div>
</template>
