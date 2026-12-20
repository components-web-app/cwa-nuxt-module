<!-- Lists of filter values with how many entries each has, pressed to show only those. -->
<script setup lang="ts">
import { reactive, useId } from 'vue'
import { focusRingInset } from './focus-ring'

export interface FilterCountsGroup {
  key: string
  label: string
  mono?: boolean
  options: { value: string, label: string, count?: number, on?: boolean }[]
}

const { groups, shown = 6 } = defineProps<{
  groups: FilterCountsGroup[]
  shown?: number
}>()

const emit = defineEmits<{ toggle: [key: string, value: string] }>()

const id = useId()
const expanded = reactive(new Set<string>())

function visible({ key, options }: FilterCountsGroup) {
  return expanded.has(key) ? options : options.filter((option, index) => index < shown || option.on)
}

const row = `${focusRingInset} cwa:flex cwa:w-full cwa:cursor-pointer cwa:items-center cwa:gap-3 cwa:px-2 cwa:text-start cwa:text-label cwa:min-h-8 cwa:pointer-coarse:min-h-hit`
</script>

<template>
  <div
    data-testid="filter-counts"
    class="cwa:flex cwa:flex-col cwa:gap-5"
  >
    <div
      v-for="group in groups"
      :key="group.key"
      role="group"
      :aria-labelledby="`${id}-${group.key}`"
      :data-testid="`filter-counts-${group.key}`"
    >
      <p
        :id="`${id}-${group.key}`"
        class="cwa:m-0 cwa:mb-1 cwa:px-2 cwa:text-helper cwa:font-semibold cwa:text-fg-muted"
      >
        {{ group.label }}
      </p>
      <button
        v-for="option in visible(group)"
        :key="option.value"
        type="button"
        :aria-pressed="option.on ? 'true' : 'false'"
        data-testid="filter-counts-value"
        :class="[row, option.on ? 'cwa:bg-accent cwa:text-white cwa:hover:bg-accent-hover' : 'cwa:text-fg cwa:hover:bg-surface-hover']"
        @click="emit('toggle', group.key, option.value)"
      >
        <bdi
          class="cwa:min-w-0 cwa:flex-1 cwa:truncate"
          :class="{ 'cwa:font-mono cwa:text-helper': group.mono }"
        >{{ option.label }}</bdi>
        <span
          v-if="option.count !== undefined"
          class="cwa:shrink-0 cwa:text-helper cwa:tabular-nums"
          :class="{ 'cwa:text-fg-secondary': !option.on }"
        >{{ option.count }}<span class="cwa:sr-only">{{ option.count === 1 ? ' event' : ' events' }}</span></span>
      </button>
      <button
        v-if="group.options.length > shown"
        type="button"
        :aria-expanded="expanded.has(group.key)"
        data-testid="filter-counts-more"
        :class="[row, 'cwa:text-accent-fg cwa:hover:bg-surface-hover']"
        @click="expanded.has(group.key) ? expanded.delete(group.key) : expanded.add(group.key)"
      >
        {{ expanded.has(group.key) ? 'Show fewer' : `Show all ${group.options.length}` }}<span class="cwa:sr-only">{{ ` in ${group.label}` }}</span>
      </button>
    </div>
  </div>
</template>
