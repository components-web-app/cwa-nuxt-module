<!-- The list of one page data type. -->
<template>
  <CwaAdminList
    :title="capitalise(names.plural)"
    :head-title="`${capitalise(names.plural)} - Page Data`"
    :fetch-url="endpoint"
    :noun="names.plural"
    :create-noun="names.singular"
    :columns="columns"
    :default-order="{ modifiedAt: 'desc' }"
    :search-label="`Search ${names.plural}`"
    :search-fields="['title']"
    :choices="[routeStatusChoice]"
    @loaded="load"
  >
    <template #back>
      <NuxtLink
        :to="{ name: '_cwa-data' }"
        data-testid="list-back"
        :class="[focusRing, 'cwa:mb-2 cwa:inline-flex cwa:min-h-6 cwa:items-center cwa:gap-1 cwa:text-label cwa:text-fg-muted cwa:hover:text-fg']"
      >
        <ChevronGlyph class="cwa:size-2.5 cwa:rotate-90" />
        Page data
      </NuxtLink>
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
    <template #item="{ data, link }">
      <ListRow
        :to="link"
        :view="getInternalResourceLink(data['@id'])"
        actions
        :title="data.title || 'Untitled'"
        :sub="subLine(data)"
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

<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'
import { computed, onMounted, ref, watchEffect } from 'vue'
import { pageDataNames } from '#cwa/admin/pages/page-data-names'
import { capitalise } from '#cwa/utils/text'
import type { CwaApiDocumentationDataInterface } from '#cwa/storage/stores/api-documentation/state'
import CwaAdminList from '#cwa/templates/components/main/admin/List.vue'
import ListRow from '#cwa/templates/components/core/admin/ListRow.vue'
import ListCell from '#cwa/templates/components/core/admin/ListCell.vue'
import PageListStatus from '#cwa/templates/components/core/admin/PageListStatus.vue'
import { routeStatusChoice } from '#cwa/templates/components/core/admin/list-choices'
import { listDate } from '#cwa/templates/components/core/admin/list-date'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import ChevronGlyph from '#cwa/templates/components/core/ui/ChevronGlyph.vue'
import { useDataList } from '#cwa-layer/_composables/useDataList'
import { useListRoutes } from '#cwa-layer/_composables/useListRoutes'
import { useDataType } from '#cwa-layer/_composables/useDataType'
import { useDynamicPageLoader } from '#cwa-layer/_composables/useDynamicPageLoader'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { definePageMeta, useCwa, useCwaResourceRoute } from '#imports'

const $cwa = useCwa()
const { dataType, dataTypeClassName } = useDataType()

const { getInternalResourceLink } = useCwaResourceRoute()
const { loadDynamicPageOptions, dynamicPages } = useDynamicPageLoader()
const { routes, known, error: routesError, now, load, retry: retryRoutes } = useListRoutes('pageData')

const endpoint = ref<string>()

const columns = [
  { label: 'Title', sort: 'title' },
  { label: 'Path', width: 'minmax(0,1.5fr)', wide: true, sort: 'route.path' },
  { label: 'Status', width: 'minmax(8rem,auto)' },
  { label: 'Updated', align: 'end' as const, sort: 'modifiedAt' },
  { label: 'Actions', labelHidden: true },
]

const docs = ref<CwaApiDocumentationDataInterface>()
const names = computed(() => pageDataNames(dataTypeClassName.value, docs.value))

useDataList()

onMounted(async () => {
  await loadDynamicPageOptions()
})

const templateNames = computed<Record<string, string>>(() => Object.fromEntries((dynamicPages.value ?? []).map(page => [page['@id'], page.reference])))

function pathOf(data: CwaResource) {
  return routes.value[data['@id']]?.path
}

function subLine(data: CwaResource) {
  const template = templateNames.value[data.page] || data.page
  return template ? `Template: ${template}` : undefined
}

watchEffect(async () => {
  docs.value = await $cwa.getApiDocumentation()
  if (dataType.value) {
    endpoint.value = docs.value?.entrypoint?.[dataType.value]
  }
})

definePageMeta({
  name: '_cwa-data-type',
  pageTransition: false,
})
</script>
