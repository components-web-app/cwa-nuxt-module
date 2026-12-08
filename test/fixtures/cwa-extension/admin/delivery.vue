<template>
  <CwaAdminList
    title="Fixture delivery methods"
    fetch-url="/fixture/delivery_methods"
    noun="delivery methods"
    :columns="columns"
    :order-options="orderOptions"
    search-label="Search delivery methods"
    :reorder="saveOrder"
  >
    <template #item="{ data, link }">
      <CwaAdminListRow
        :to="link"
        :title="data.name"
      >
        <CwaAdminListCell align="end">
          {{ money(data.price) }}
        </CwaAdminListCell>
      </CwaAdminListRow>
    </template>
  </CwaAdminList>
</template>

<script setup lang="ts">
import { definePageMeta, useCwa } from '#imports'
import { money } from '../order-format'

const $cwa = useCwa()

const columns = [
  { label: 'Method' },
  { label: 'Price', width: '7rem', align: 'end' as const },
]
const orderOptions = [
  { label: 'Checkout order', value: {} },
  { label: 'A to Z', value: { name: 'asc' } },
]

function saveOrder(methods: { '@id': string }[]) {
  return Promise.all(methods.map((method, position) => $cwa.resourcesManager.updateResource({ endpoint: method['@id'], data: { position } })))
}

definePageMeta({ pageTransition: false })
</script>
