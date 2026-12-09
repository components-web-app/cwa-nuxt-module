<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { CwaUiButton, CwaUiDataTable, CwaUiFormSection, CwaUiItemList, CwaUiSegmented } from '#components'

interface Session {
  key: string
  title: string
  sub?: string
  end: string
  badge?: string
  dim?: boolean
  slides?: boolean
}

const seeded: Session[] = [
  { key: 'keynote', title: 'Opening keynote', sub: 'Main hall · Dr A. Example', end: '09:00' },
  { key: 'habits', title: 'Habits that last', sub: 'Room 2 · S. Sample', end: '10:30', slides: true },
  { key: 'change', title: 'Designing for change', sub: 'Room 3 · Speaker to confirm', end: '11:30', badge: 'Draft', dim: true },
  { key: 'workshop', title: 'Workshop: measuring behaviour over the long term', sub: 'Room 2 · P. Testley', end: '13:30', slides: true },
]

const states = [
  { label: 'Rows', value: 'rows' },
  { label: 'Loading', value: 'loading' },
  { label: 'Empty', value: 'empty' },
  { label: 'Failed', value: 'failed' },
]

const list = useTemplateRef<{ focusItem: (key: string) => Promise<void> }>('list')
const sessions = ref(seeded)
const state = ref<string | null>('rows')
const opened = ref('none')
const slidesOf = computed(() => new Set(sessions.value.filter(session => session.slides).map(session => session.key)))
const items = computed(() => state.value === 'loading' ? undefined : state.value === 'empty' ? [] : sessions.value)
let added = 0

function add() {
  const key = `added-${++added}`
  state.value = 'rows'
  sessions.value = [...sessions.value, { key, title: `New session ${added}`, end: '15:00' }]
  list.value?.focusItem(key)
}

function remove() {
  const key = opened.value
  sessions.value = sessions.value.filter(session => session.key !== key)
  list.value?.focusItem(key)
}

const columns = [
  { key: 'reference', label: 'Reference', nowrap: true },
  { key: 'attendee', label: 'Attendee' },
  { key: 'session', label: 'Session' },
  { key: 'seats', label: 'Seats', align: 'end' as const },
]
const bookings = [
  { reference: 'EV-2027-0001', attendee: 'Dr A. Example', session: 'Opening keynote', seats: 2 },
  { reference: 'EV-2027-0002', attendee: 'S. Sample', session: 'Workshop: measuring behaviour over the long term', seats: 1, note: 'Cancelled on 3 March. The seat is free again.' },
]

const royaltyColumns = [
  { key: 'month', label: 'Month', rowHeader: true },
  { key: 'pdfSales', label: 'Number of sales', group: 'PDF', align: 'end' as const },
  { key: 'pdfTurnover', label: 'Turnover', group: 'PDF', align: 'end' as const },
  { key: 'epubSales', label: 'Number of sales', group: 'EPUB', align: 'end' as const },
  { key: 'epubTurnover', label: 'Turnover', group: 'EPUB', align: 'end' as const },
]
const royalties = [
  { month: 'January', pdfSales: 12, pdfTurnover: 11988, epubSales: 3, epubTurnover: 2097 },
  { month: 'February', pdfSales: 8, pdfTurnover: 7992, epubSales: 5, epubTurnover: 3495 },
  { month: 'March', pdfSales: 15, pdfTurnover: 14985, epubSales: 0, epubTurnover: 0 },
]
const royaltyTotal = [{ month: 'Total', pdfSales: 35, pdfTurnover: 34965, epubSales: 8, epubTurnover: 5592 }]
const pounds = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' })
</script>

<template>
  <div class="kit-item-list">
    <div class="kit-item-list-tools">
      <CwaUiSegmented
        v-model="state"
        label="State"
        label-hidden
        :options="states"
      />
      <CwaUiButton
        label="Delete the opened session"
        size="sm"
        @click="remove"
      />
      <span>Opened: <output data-testid="kit-item-opened">{{ opened }}</output></span>
    </div>
    <div
      class="kit-item-list-box"
      data-testid="kit-item-list"
    >
      <CwaUiFormSection title="Friday 12 March">
        <template #action>
          <CwaUiButton
            label="Add session"
            @click="add"
          />
        </template>
        <CwaUiItemList
          ref="list"
          label="Friday's sessions"
          :items="items"
          :failed="state === 'failed' ? 'The sessions couldn\'t be loaded.' : undefined"
          empty="No sessions yet"
          @open="opened = $event"
          @retry="state = 'rows'"
        >
          <template #action="{ item }">
            <CwaUiButton
              v-if="slidesOf.has(item.key)"
              label="Slides"
              :aria-label="`Download the slides of ${item.title}`"
              size="sm"
            />
          </template>
        </CwaUiItemList>
      </CwaUiFormSection>
    </div>
    <div
      class="kit-item-list-box"
      data-testid="kit-data-table"
    >
      <CwaUiDataTable
        label="Bookings"
        :columns="columns"
        :rows="bookings"
      >
        <template #note="{ row }">
          <template v-if="row.note">
            {{ row.note }}
          </template>
        </template>
      </CwaUiDataTable>
    </div>
    <div
      class="kit-item-list-box"
      data-testid="kit-data-table-royalties"
    >
      <CwaUiDataTable
        label="Royalties for A Book"
        :columns="royaltyColumns"
        :rows="royalties"
        :summary="royaltyTotal"
      >
        <template #cell="{ column, value }">
          {{ column.key.endsWith('Turnover') ? pounds.format((value as number) / 100) : value }}
        </template>
      </CwaUiDataTable>
    </div>
  </div>
</template>

<style scoped>
.kit-item-list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.5rem;
}

.kit-item-list-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 1rem;
}

.kit-item-list-box {
  max-width: 37rem;
  min-width: 0;
}
</style>
