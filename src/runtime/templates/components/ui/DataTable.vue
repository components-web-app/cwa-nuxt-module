<!-- A table of figures to read, which stacks its rows into label and value pairs in a narrow container. -->
<script setup lang="ts">
import { focusRingInset } from '#cwa/templates/components/core/ui/focus-ring'
import { computed, inject, provide, useId, useSlots } from 'vue'
import { countItems } from '../core/ui/count-items'
import { dataTableKey } from '../core/ui/field-keys'

export interface DataTableColumn {
  key: string
  label: string
  align?: 'end'
  nowrap?: boolean
  rowHeader?: boolean
  group?: string
}

interface HeaderRun {
  group?: string
  start: number
  columns: DataTableColumn[]
}

const { columns, rows, label, empty = 'None', summary = [], alignTop = false } = defineProps<{
  columns: DataTableColumn[]
  rows: Record<string, unknown>[]
  label: string
  empty?: string
  summary?: Record<string, unknown>[]
  alignTop?: boolean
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

const grouped = computed(() => columns.some(column => column.group !== undefined))

const runs = computed(() => columns.reduce<HeaderRun[]>((all, column, index) => {
  const last = all[all.length - 1]
  if (column.group !== undefined && last?.group === column.group) {
    last.columns.push(column)
  }
  else {
    all.push({ group: column.group, start: index, columns: [column] })
  }
  return all
}, []))

const sections = computed(() => [
  { tag: 'tbody', rows, summary: false },
  ...(summary.length ? [{ tag: 'tfoot', rows: summary, summary: true }] : []),
])

function stackedLabel(column: DataTableColumn) {
  return column.group === undefined ? column.label : `${column.group} · ${column.label}`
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
    data-cwa-flush
    role="group"
    tabindex="0"
    :aria-labelledby="captionId"
    data-testid="data-table"
    :class="[focusRingInset, { 'cwa:@container': !nested }]"
    class="cwa:w-full cwa:min-w-0 cwa:max-w-full cwa:overflow-x-auto"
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
      <colgroup
        v-for="run in grouped ? runs : []"
        :key="run.start"
        :span="run.columns.length > 1 ? run.columns.length : undefined"
      />
      <thead
        role="rowgroup"
        class="cwa:@max-[30rem]:sr-only"
      >
        <tr
          v-if="!grouped"
          role="row"
          class="cwa:bg-button"
        >
          <th
            v-for="column in columns"
            :key="column.key"
            role="columnheader"
            scope="col"
            class="cwa:whitespace-nowrap cwa:px-4 cwa:py-2 cwa:align-bottom cwa:text-label cwa:text-fg"
            :class="alignClasses(column)"
          >
            {{ column.label }}
          </th>
        </tr>
        <template v-else>
          <tr
            role="row"
            class="cwa:bg-button"
          >
            <template
              v-for="run in runs"
              :key="run.start"
            >
              <th
                v-if="run.group !== undefined"
                role="columnheader"
                scope="colgroup"
                :colspan="run.columns.length"
                class="cwa:whitespace-nowrap cwa:px-4 cwa:pt-2 cwa:align-bottom cwa:text-center cwa:text-label cwa:text-fg"
              >
                <span
                  data-testid="data-table-group-rule"
                  class="cwa:block cwa:border-b cwa:border-fg-muted cwa:pb-1"
                >{{ run.group }}</span>
              </th>
              <th
                v-else
                role="columnheader"
                scope="col"
                rowspan="2"
                class="cwa:whitespace-nowrap cwa:px-4 cwa:py-2 cwa:align-bottom cwa:text-label cwa:text-fg"
                :class="alignClasses(run.columns[0]!)"
              >
                {{ run.columns[0]!.label }}
              </th>
            </template>
          </tr>
          <tr
            role="row"
            class="cwa:bg-button"
          >
            <template
              v-for="run in runs"
              :key="run.start"
            >
              <template v-if="run.group !== undefined">
                <th
                  v-for="column in run.columns"
                  :key="column.key"
                  role="columnheader"
                  scope="col"
                  class="cwa:whitespace-nowrap cwa:px-4 cwa:pt-1 cwa:pb-2 cwa:align-bottom cwa:text-label cwa:text-fg"
                  :class="alignClasses(column)"
                >
                  {{ column.label }}
                </th>
              </template>
            </template>
          </tr>
        </template>
      </thead>
      <component
        :is="section.tag"
        v-for="section in sections"
        :key="section.tag"
        role="rowgroup"
        class="cwa:bg-surface cwa:@max-[30rem]:block"
        :class="section.summary ? 'cwa:border-t-2 cwa:border-line-strong cwa:font-semibold' : ''"
      >
        <tr
          v-if="!section.summary && !rows.length"
          role="row"
          data-testid="data-table-empty"
        >
          <td
            role="cell"
            :colspan="columns.length || 1"
            class="cwa:px-4 cwa:py-2 cwa:text-fg-muted"
          >
            {{ empty }}
          </td>
        </tr>
        <template
          v-for="(row, rowIndex) in section.rows"
          :key="rowIndex"
        >
          <tr
            role="row"
            :data-testid="section.summary ? 'data-table-summary' : 'data-table-row'"
            class="cwa:border-surface-raised cwa:@max-[30rem]:block cwa:@max-[30rem]:py-2"
            :class="!section.summary && hasNote(row) ? '' : 'cwa:border-b cwa:last:border-b-0'"
          >
            <component
              :is="column.rowHeader ? 'th' : 'td'"
              v-for="column in columns"
              :key="column.key"
              :role="column.rowHeader ? 'rowheader' : 'cell'"
              :scope="column.rowHeader ? 'row' : undefined"
              class="cwa:px-4 cwa:py-2 cwa:@max-[30rem]:flex cwa:@max-[30rem]:justify-between cwa:@max-[30rem]:gap-4 cwa:@max-[30rem]:px-4 cwa:@max-[30rem]:py-1"
              :class="[alignTop ? 'cwa:align-top cwa:@max-[30rem]:items-start' : 'cwa:align-middle cwa:@max-[30rem]:items-center', ...alignClasses(column), ...(column.rowHeader ? [section.summary ? 'cwa:font-semibold' : 'cwa:font-normal'] : [])]"
            >
              <span
                aria-hidden="true"
                data-testid="data-table-label"
                class="cwa:hidden cwa:shrink-0 cwa:font-normal cwa:text-fg-muted cwa:@max-[30rem]:block"
              >{{ stackedLabel(column) }}</span>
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
            </component>
          </tr>
          <tr
            v-if="!section.summary && hasNote(row)"
            role="row"
            data-testid="data-table-note"
            class="cwa:border-b cwa:border-surface-raised cwa:last:border-b-0 cwa:@max-[30rem]:block"
          >
            <td
              role="cell"
              :colspan="columns.length || 1"
              class="cwa:px-4 cwa:pb-2 cwa:text-helper cwa:text-fg-muted cwa:@max-[30rem]:block"
            >
              <slot
                name="note"
                :row="row"
              />
            </td>
          </tr>
        </template>
      </component>
    </table>
  </div>
</template>
