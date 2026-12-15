<!-- An extension's list of one page data type, with its columns. -->
<template>
  <CwaAdminList
    v-if="list && endpoint"
    :title="capitalise(names.plural)"
    :fetch-url="endpoint"
    :noun="names.plural"
    :singular-noun="names.singular"
    :columns="columns"
    :order-options="orderOptions"
    :search-label="`Search ${names.plural}`"
  >
    <template
      v-if="severalTypes"
      #back
    >
      <NuxtLink
        :to="{ name: listName }"
        data-testid="list-back"
        class="cwa:mb-2 cwa:inline-flex cwa:min-h-6 cwa:items-center cwa:gap-1 cwa:text-label cwa:text-fg-muted cwa:outline-1 cwa:outline-transparent cwa:hover:text-fg cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg"
      >
        <ChevronGlyph class="cwa:size-2.5 cwa:rotate-90" />
        {{ list.label }}
      </NuxtLink>
    </template>
    <template #item="{ data, link }">
      <ListRow
        :to="link"
        :title="data.title || 'Untitled'"
      >
        <ListCell
          v-for="column in list.columns"
          :key="column.label"
        >
          <component
            :is="column.component"
            :data="data"
          />
        </ListCell>
      </ListRow>
    </template>
  </CwaAdminList>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import CwaAdminList from '#cwa/templates/components/main/admin/List.vue'
import ListRow from '#cwa/templates/components/core/admin/ListRow.vue'
import ListCell from '#cwa/templates/components/core/admin/ListCell.vue'
import ChevronGlyph from '#cwa/templates/components/core/ui/ChevronGlyph.vue'
import { useCwa } from '#cwa/composables/public/cwa'
import { pageDataTypesWithProperty } from '#cwa/admin/pages/extension-page-data'
import { pageDataNames } from '#cwa/admin/pages/page-data-names'
import { capitalise } from '#cwa/utils/text'
import type { CwaApiDocumentationDataInterface } from '#cwa/storage/stores/api-documentation/state'
import type { ExtensionPageDataList } from '#cwa/admin/pages/extension-page-data'
// @ts-ignore
import { extensionPageDataLists } from '#build/cwa-extension-page-data'

const $cwa = useCwa()
const route = useRoute()

const listName = computed(() => String(route.meta.cwaPageDataList))
const list = computed(() => (extensionPageDataLists as Record<string, ExtensionPageDataList>)[listName.value])
const typeKey = computed(() => String(route.params.type ?? ''))
const docs = ref<CwaApiDocumentationDataInterface>()
const names = computed(() => pageDataNames(typeKey.value.charAt(0).toUpperCase() + typeKey.value.slice(1), docs.value))
const endpoint = ref<string>()
const severalTypes = ref(false)

const columns = computed(() => [{ label: 'Title' }, ...(list.value?.columns ?? []).map(column => ({ label: column.label }))])

const orderOptions = [
  { label: 'Newest first', value: { createdAt: 'desc' } },
  { label: 'Oldest first', value: { createdAt: 'asc' } },
  { label: 'A to Z', value: { title: 'asc' } },
  { label: 'Z to A', value: { title: 'desc' } },
]

onMounted(async () => {
  const property = list.value?.property
  if (property) {
    docs.value = await $cwa.getApiDocumentation()
    const types = pageDataTypesWithProperty(docs.value, property)
    endpoint.value = types.find(type => type.key === typeKey.value)?.endpoint
    severalTypes.value = types.length > 1
  }
})
</script>
