<!-- The list of routes. -->
<template>
  <ListHeading title="Routes" />
  <ListFilter
    :columns="columns"
    :default-order="{ path: 'asc' }"
    :sortable-fields="listContent?.sortableFields"
    search-label="Search routes"
  />
  <ListContent
    ref="listContent"
    fetch-url="/_/routes"
    noun="routes"
    singular-noun="route"
    :columns="columns"
    :default-order="{ path: 'asc' }"
    :search-fields="['path']"
    @loaded="now = new Date()"
  >
    <template #item="{ data, rawData }">
      <RouteListRow
        :data="data"
        :associated-resources="rawData.associatedResources"
        :link-fn="computedItemLink"
        :now="now"
        @delete="deleteRoute"
      />
    </template>
  </ListContent>
  <ResourceModalOverlay
    :overlay="false"
    @reload="triggerReload"
  />
</template>

<script lang="ts" setup>
import { ref } from 'vue'
import ListHeading from '#cwa/templates/components/core/admin/ListHeading.vue'
import ListContent from '#cwa/templates/components/core/admin/ListContent.vue'
import ListFilter from '#cwa/templates/components/core/admin/ListFilter.vue'
import { useListPage } from '#cwa-layer/_composables/useListPage'
import { definePageMeta, useCwa, useHead } from '#imports'
import RouteListRow from '#cwa/templates/components/core/admin/RouteListRow.vue'
import ResourceModalOverlay from '#cwa/templates/components/core/admin/ResourceModalOverlay.vue'

const $cwa = useCwa()
const listContent = ref<InstanceType<typeof ListContent> | null>(null)
const { computedItemLink, triggerReload } = useListPage(listContent, true)
const now = ref(new Date())

const columns = [
  { label: 'Path', sort: 'path' },
  { label: 'Status' },
  { label: 'Actions', labelHidden: true },
]

async function deleteRoute(routeIri: string) {
  await $cwa.resourcesManager.deleteResource({ endpoint: routeIri })
  triggerReload()
}

useHead({ title: 'Routes' })

definePageMeta({
  name: '_cwa-routes',
  pageTransition: false,
})
</script>
