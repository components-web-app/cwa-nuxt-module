<script setup lang="ts">
import { CwaUiButton, CwaUiDataTable, CwaUiDetailList, CwaUiFormSection, CwaUiItemList, CwaUiSectionGrid, CwaUiStat } from '#components'

const columns = [
  { key: 'session', label: 'Session', rowHeader: true },
  { key: 'booked', label: 'Booked', align: 'end' as const },
  { key: 'left', label: 'Seats left', align: 'end' as const },
]
const rows = [
  { session: 'Opening keynote', booked: 182, left: 18 },
  { session: 'Habits that last', booked: 41, left: 9 },
  { session: 'Designing for change', booked: 30, left: 0 },
]
const speakers = [
  { key: 'example', title: 'Dr A. Example', sub: 'Opening keynote' },
  { key: 'sample', title: 'S. Sample', sub: 'Habits that last' },
  { key: 'testley', title: 'P. Testley', sub: 'Workshop' },
]
const details = [
  { label: 'Venue', value: 'Main hall' },
  { label: 'Doors open', value: '08:30' },
]
</script>

<template>
  <CwaUiSectionGrid
    :columns="3"
    data-testid="kit-sections"
  >
    <CwaUiFormSection
      title="Bookings"
      :col-span="2"
    >
      <template #action>
        <CwaUiButton
          label="Export"
          size="sm"
        />
      </template>
      <CwaUiDataTable
        label="Bookings by session"
        :columns="columns"
        :rows="rows"
      />
    </CwaUiFormSection>
    <CwaUiFormSection
      title="Speakers"
      :row-span="2"
    >
      <CwaUiItemList
        label="Speakers"
        :items="speakers"
      />
    </CwaUiFormSection>
    <CwaUiFormSection title="Today">
      <CwaUiStat
        label="Tickets scanned"
        value="164"
      />
    </CwaUiFormSection>
    <CwaUiFormSection title="Details">
      <CwaUiDetailList :items="details" />
    </CwaUiFormSection>
  </CwaUiSectionGrid>
</template>
