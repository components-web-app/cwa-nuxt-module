<!-- An admin table's header bar: its column names, each a sort button where the list can sort by it. -->
<script setup lang="ts">
import { focusFill } from '#cwa/templates/components/core/ui/focus-ring'
import { listTableRows } from '#cwa/templates/components/core/admin/list-table'
import type { ListColumn } from './ListContent.vue'

const { columns, sort, reorder = false } = defineProps<{
  columns: ListColumn[]
  sort?: {
    ariaSort: (column: ListColumn) => 'ascending' | 'descending' | undefined
    canSort: (column: ListColumn) => boolean
    toggle: (property: string) => unknown
  }
  reorder?: boolean
}>()
</script>

<template>
  <div
    role="rowgroup"
    class="cwa:max-md:hidden"
    :class="listTableRows"
  >
    <div
      role="row"
      class="cwa:h-10 cwa:items-center cwa:overflow-hidden cwa:bg-button cwa:px-4 cwa:group-has-data-list-opens/list:pe-11"
      :class="[listTableRows, { 'cwa:ps-11 cwa:pointer-coarse:ps-14': reorder }]"
    >
      <span
        v-if="reorder"
        role="columnheader"
        class="cwa:sr-only"
      >Move</span>
      <span
        v-for="(column, index) in columns"
        :key="column.label"
        role="columnheader"
        :aria-sort="sort?.ariaSort(column)"
        class="cwa:relative cwa:flex cwa:h-10 cwa:min-w-0 cwa:items-center cwa:text-label cwa:font-semibold"
        :class="[sort?.ariaSort(column) ? 'cwa:text-fg cwa:after:absolute cwa:after:bottom-0 cwa:after:h-0.5 cwa:after:bg-accent-fg' : 'cwa:text-fg-secondary', index ? 'cwa:after:start-0' : 'cwa:after:-start-11', index === columns.length - 1 ? 'cwa:after:-end-11' : 'cwa:after:end-0', { 'cwa:justify-end': column.align === 'end' }, { 'cwa:max-lg:hidden': column.wide }]"
      ><button
        v-if="sort?.canSort(column)"
        type="button"
        data-testid="list-sort"
        class="cwa:-mx-2 cwa:inline-flex cwa:h-10 cwa:max-w-[calc(100%+1rem)] cwa:cursor-pointer cwa:items-center cwa:gap-1.5 cwa:px-2 cwa:hover:text-fg"
        :class="focusFill"
        @click="sort.toggle(column.sort!)"
      ><span class="cwa:truncate">{{ column.label }}</span><svg
        viewBox="0 0 10 12"
        aria-hidden="true"
        class="cwa:h-3 cwa:w-2.5 cwa:shrink-0 cwa:fill-current"
        :class="sort.ariaSort(column) ? 'cwa:text-accent-fg' : 'cwa:text-fg-muted'"
      ><path
        v-if="sort.ariaSort(column) !== 'descending'"
        :d="sort.ariaSort(column) ? 'M5 2 10 10H0z' : 'M5 0 9 5H1z'"
      /><path
        v-if="sort.ariaSort(column) !== 'ascending'"
        :d="sort.ariaSort(column) ? 'M5 10 0 2h10z' : 'M5 12 1 7h8z'"
      /></svg></button><span
        v-else
        :class="column.labelHidden ? 'cwa:sr-only' : 'cwa:truncate'"
      >{{ column.label }}</span></span>
    </div>
  </div>
</template>
