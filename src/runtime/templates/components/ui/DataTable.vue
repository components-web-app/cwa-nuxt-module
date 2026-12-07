<script setup lang="ts">
import { inject, provide, useId, useSlots } from 'vue'
import { countItems } from '../core/ui/count-items'
import { dataTableKey } from '../core/ui/field-keys'

export interface DataTableColumn {
  key: string
  label: string
  align?: 'end'
  nowrap?: boolean
}

const { columns, rows, label, empty = 'None' } = defineProps<{
  columns: DataTableColumn[]
  rows: Record<string, unknown>[]
  label: string
  empty?: string
}>()

defineSlots<{
  cell?: (props: { row: Record<string, unknown>, column: DataTableColumn, value: unknown }) => unknown
  note?: (props: { row: Record<string, unknown> }) => unknown
}>()

const slots = useSlots()
const nested = inject(dataTableKey, false)
provide(dataTableKey, true)

const captionId = useId()

function isEmpty(value: unknown) {
  return value === undefined || value === null || value === ''
}

function hasNote(row: Record<string, unknown>) {
  return countItems(slots.note?.({ row })) > 0
}

function alignClasses(column: DataTableColumn) {
  return [
    ...(column.align === 'end' ? ['cwa:text-end', 'cwa:tabular-nums'] : ['cwa:text-start']),
    ...(column.align === 'end' || column.nowrap ? ['cwa:whitespace-nowrap'] : []),
  ]
}
</script>

<template>
  <div
    role="group"
    tabindex="0"
    :aria-labelledby="captionId"
    data-testid="data-table"
    :class="{ 'cwa:@container': !nested }"
    class="cwa:w-full cwa:min-w-0 cwa:max-w-full cwa:overflow-x-auto cwa:outline-1 cwa:outline-transparent cwa:focus-visible:outline-2 cwa:focus-visible:-outline-offset-2 cwa:focus-visible:outline-accent-fg"
  >
    <table
      role="table"
      class="cwa:w-full cwa:border-collapse cwa:text-control cwa:text-fg cwa:@max-[30rem]:block"
    >
      <caption
        :id="captionId"
        class="cwa:sr-only"
      >
        {{ label }}
      </caption>
      <thead
        role="rowgroup"
        class="cwa:@max-[30rem]:sr-only"
      >
        <tr
          role="row"
          class="cwa:border-b cwa:border-line"
        >
          <th
            v-for="column in columns"
            :key="column.key"
            role="columnheader"
            scope="col"
            class="cwa:whitespace-nowrap cwa:px-2 cwa:py-2 cwa:align-bottom cwa:text-label cwa:text-fg-secondary cwa:first:ps-0 cwa:last:pe-0"
            :class="alignClasses(column)"
          >
            {{ column.label }}
          </th>
        </tr>
      </thead>
      <tbody
        role="rowgroup"
        class="cwa:@max-[30rem]:block"
      >
        <tr
          v-if="!rows.length"
          role="row"
          data-testid="data-table-empty"
        >
          <td
            role="cell"
            :colspan="columns.length || 1"
            class="cwa:py-2 cwa:text-fg-muted"
          >
            {{ empty }}
          </td>
        </tr>
        <template
          v-for="(row, rowIndex) in rows"
          :key="rowIndex"
        >
          <tr
            role="row"
            data-testid="data-table-row"
            class="cwa:border-line cwa:@max-[30rem]:block cwa:@max-[30rem]:py-2"
            :class="hasNote(row) ? '' : 'cwa:border-b cwa:last:border-b-0'"
          >
            <td
              v-for="column in columns"
              :key="column.key"
              role="cell"
              class="cwa:px-2 cwa:py-2 cwa:align-top cwa:first:ps-0 cwa:last:pe-0 cwa:@max-[30rem]:flex cwa:@max-[30rem]:justify-between cwa:@max-[30rem]:gap-4 cwa:@max-[30rem]:px-0 cwa:@max-[30rem]:py-1"
              :class="alignClasses(column)"
            >
              <span
                aria-hidden="true"
                data-testid="data-table-label"
                class="cwa:hidden cwa:shrink-0 cwa:text-fg-muted cwa:@max-[30rem]:block"
              >{{ column.label }}</span>
              <div class="cwa:min-w-0 cwa:@max-[30rem]:text-end">
                <slot
                  name="cell"
                  :row="row"
                  :column="column"
                  :value="row[column.key]"
                >
                  <template v-if="isEmpty(row[column.key])">
                    <span aria-hidden="true">—</span>
                    <span class="cwa:sr-only">Not set</span>
                  </template>
                  <template v-else>
                    {{ row[column.key] }}
                  </template>
                </slot>
              </div>
            </td>
          </tr>
          <tr
            v-if="hasNote(row)"
            role="row"
            data-testid="data-table-note"
            class="cwa:border-b cwa:border-line cwa:last:border-b-0 cwa:@max-[30rem]:block"
          >
            <td
              role="cell"
              :colspan="columns.length || 1"
              class="cwa:pb-2 cwa:text-helper cwa:text-fg-muted cwa:@max-[30rem]:block"
            >
              <slot
                name="note"
                :row="row"
              />
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>
