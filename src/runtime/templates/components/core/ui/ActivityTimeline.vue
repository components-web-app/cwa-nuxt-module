<!-- A bar per stretch of time, failures stacked in red, each pressable to look at that stretch. -->
<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { focusRing } from './focus-ring'
import { tabKeyTarget } from './tab-keys'

export interface TimelineBar {
  label: string
  total: number
  failed: number
}

const { bars, label, start, end } = defineProps<{
  bars: TimelineBar[]
  label: string
  start?: string
  end?: string
}>()

const emit = defineEmits<{ select: [index: number] }>()

const root = useTemplateRef<HTMLElement>('root')
const focused = ref<number>()
const most = computed(() => Math.max(1, ...bars.map(({ total }) => total)))
const shown = computed(() => bars.flatMap(({ total }, index) => total ? [index] : []))
const stop = computed(() => shown.value.includes(focused.value!) ? focused.value : shown.value.at(-1))

function words({ label, total, failed }: TimelineBar) {
  return `${label}: ${total} ${total === 1 ? 'event' : 'events'}${failed ? `, ${failed} failed` : ''}`
}

function move(event: KeyboardEvent, index: number) {
  const target = tabKeyTarget(event, shown.value.indexOf(index), shown.value.length)
  target !== undefined && root.value?.querySelectorAll('button')[target]?.focus()
}
</script>

<template>
  <div data-testid="activity-timeline">
    <div
      ref="root"
      role="group"
      :aria-label="label"
      class="cwa:flex cwa:h-20 cwa:items-stretch cwa:gap-0.5 cwa:border-b cwa:border-button"
    >
      <template
        v-for="(bar, index) in bars"
        :key="index"
      >
        <button
          v-if="bar.total"
          type="button"
          :aria-label="words(bar)"
          :title="words(bar)"
          :tabindex="index === stop ? 0 : -1"
          data-testid="activity-bar"
          class="cwa:flex cwa:min-w-0 cwa:flex-1 cwa:cursor-pointer cwa:flex-col cwa:justify-end cwa:p-0 cwa:hover:bg-surface-hover"
          :class="focusRing"
          @click="emit('select', index)"
          @focus="focused = index"
          @keydown="move($event, index)"
        >
          <span
            v-if="bar.failed"
            data-testid="activity-bar-failed"
            class="cwa:block cwa:min-h-1 cwa:bg-danger-fg"
            :style="{ height: `${bar.failed / most * 100}%` }"
          />
          <span
            v-if="bar.total > bar.failed"
            data-testid="activity-bar-other"
            class="cwa:block cwa:min-h-1 cwa:bg-fg-muted"
            :style="{ height: `${(bar.total - bar.failed) / most * 100}%` }"
          />
        </button>
        <span
          v-else
          aria-hidden="true"
          class="cwa:min-w-0 cwa:flex-1"
        />
      </template>
    </div>
    <div class="cwa:mt-1.5 cwa:flex cwa:justify-between cwa:gap-3 cwa:text-helper cwa:text-fg-muted">
      <span>{{ start }}</span>
      <span class="cwa:text-end">{{ end }}</span>
    </div>
  </div>
</template>
