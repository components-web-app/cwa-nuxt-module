<!-- The list of pages. -->
<template>
  <CwaAdminList
    title="Pages"
    fetch-url="/_/pages"
    noun="pages"
    create-noun="page"
    :columns="columns"
    :default-order="{ modifiedAt: 'desc' }"
    search-label="Search pages"
    :search-fields="['reference', 'title', 'uiComponent']"
    :choices="[routeStatusChoice]"
    @loaded="load"
  >
    <template #filters>
      <FilterToggle
        v-model="staticModel"
        label="Static"
        colour="static"
      />
      <FilterToggle
        v-model="dynamicModel"
        label="Template"
        colour="dynamic"
      />
    </template>
    <template #notice>
      <CwaUiAlert
        v-if="routesError"
        tone="warning"
        title="Route statuses couldn't be loaded."
        class="cwa:mb-4"
        data-testid="list-routes-error"
      >
        <template #actions>
          <CwaUiButton
            label="Retry"
            data-testid="list-routes-retry"
            @click="retryRoutes"
          />
        </template>
      </CwaUiAlert>
    </template>
    <template #item="{ data, rawData, link }">
      <ListRow
        :to="link"
        :view="getInternalResourceLink(data['@id'])"
        actions
        :title="data.reference"
        :type="data.isTemplate ? { label: 'Template', colour: 'dynamic' } : { label: 'Static page', colour: 'static' }"
      >
        <template
          v-if="pathOf(data)"
          #narrow
        >
          {{ pathOf(data) }}
        </template>
        <template #phone>
          <PageListStatus
            :resource="data"
            :route="routes[data['@id']]"
            :known="known"
            :failed="!!routesError"
            :page-data-count="rawData._metadata?.pageDataCount"
            :now="now"
          />
          <span class="cwa:truncate">{{ pathOf(data) }}</span>
        </template>
        <ListCell wide>
          <span class="cwa:block cwa:truncate">{{ pathOf(data) }}</span>
        </ListCell>
        <ListCell>
          <PageListStatus
            :resource="data"
            :route="routes[data['@id']]"
            :known="known"
            :failed="!!routesError"
            :page-data-count="rawData._metadata?.pageDataCount"
            :now="now"
          />
        </ListCell>
        <ListCell align="end">
          {{ listDate(data.modifiedAt) }}
        </ListCell>
      </ListRow>
    </template>
  </CwaAdminList>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { useListRoutes } from '#cwa-layer/_composables/useListRoutes'
import CwaAdminList from '#cwa/templates/components/main/admin/List.vue'
import ListRow from '#cwa/templates/components/core/admin/ListRow.vue'
import ListCell from '#cwa/templates/components/core/admin/ListCell.vue'
import PageListStatus from '#cwa/templates/components/core/admin/PageListStatus.vue'
import { routeStatusChoice } from '#cwa/templates/components/core/admin/list-choices'
import { listDate } from '#cwa/templates/components/core/admin/list-date'
import FilterToggle from '#cwa/templates/components/core/ui/FilterToggle.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import { useCwaQueryBoundModel } from '#cwa/composables/cwa-query-bound-model'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { definePageMeta, useCwaResourceRoute } from '#imports'

const { getInternalResourceLink } = useCwaResourceRoute()
const { routes, known, error: routesError, now, load, retry: retryRoutes } = useListRoutes('pages')

const columns = [
  { label: 'Page', sort: 'reference' },
  { label: 'Path', width: 'minmax(0,1.5fr)', wide: true, sort: 'route.path' },
  { label: 'Status', width: 'minmax(8rem,auto)' },
  { label: 'Updated', align: 'end' as const, sort: 'modifiedAt' },
  { label: 'Actions', labelHidden: true },
]

const { model: selectedTypesModel } = useCwaQueryBoundModel('isTemplate[]', {
  defaultValue: [],
})

function typeModel(value: string) {
  return computed({
    get: () => (selectedTypesModel.value ?? []).includes(value),
    set: (on: boolean) => {
      const others = (selectedTypesModel.value ?? []).filter((selected: string) => selected !== value)
      selectedTypesModel.value = on ? [...others, value] : others
    },
  })
}

const staticModel = typeModel('false')
const dynamicModel = typeModel('true')

function pathOf(page: CwaResource) {
  return routes.value[page['@id']]?.path
}

definePageMeta({
  name: '_cwa-pages',
  pageTransition: false,
})
</script>
