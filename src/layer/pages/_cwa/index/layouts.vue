<!-- The list of layouts. -->
<template>
  <CwaAdminList
    title="Layouts"
    fetch-url="/_/layouts"
    noun="layouts"
    create-noun="layout"
    :columns="columns"
    :order-options="orderOptions"
    search-label="Search layouts"
    :search-fields="['reference', 'uiComponent']"
  >
    <template #item="{ data, link }">
      <ListRow
        :to="link"
        actions
        :title="data.reference || 'Untitled layout'"
        :sub="`UI: ${data.uiComponent ? getDisplayLayoutUi(data.uiComponent) : 'Unknown'}`"
      >
        <ListCell align="end">
          {{ pageCount(data) }}
        </ListCell>
        <ListCell align="end">
          {{ listDate(data.modifiedAt) }}
        </ListCell>
      </ListRow>
    </template>
  </CwaAdminList>
</template>

<script lang="ts" setup>
import { layoutsConfig } from '#build/cwa-config'
import CwaAdminList from '#cwa/templates/components/main/admin/List.vue'
import ListRow from '#cwa/templates/components/core/admin/ListRow.vue'
import ListCell from '#cwa/templates/components/core/admin/ListCell.vue'
import { listDate } from '#cwa/templates/components/core/admin/list-date'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { definePageMeta } from '#imports'

const columns = [
  { label: 'Layout' },
  { label: 'Pages', width: '5rem', align: 'end' as const },
  { label: 'Updated', width: '8rem', align: 'end' as const },
  { label: 'Actions', width: '2.5rem', labelHidden: true },
]

const orderOptions = [
  { label: 'Newest first', value: { createdAt: 'desc' } },
  { label: 'Oldest first', value: { createdAt: 'asc' } },
  { label: 'A to Z', value: { reference: 'asc' } },
  { label: 'Z to A', value: { reference: 'desc' } },
]

function pageCount(layout: CwaResource) {
  return Array.isArray(layout.pages) ? layout.pages.length : ''
}

function getDisplayLayoutUi(ui: string) {
  const cleanName = ui.replace(/^CwaLayout/, '')
  return layoutsConfig[cleanName]?.name || cleanName
}

definePageMeta({
  name: '_cwa-layouts',
  pageTransition: false,
})
</script>
