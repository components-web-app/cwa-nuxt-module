<!-- An admin list's table: column headings, rows, the load error with Retry, and paging. -->
<template>
  <div
    class="cwa:mx-auto cwa:w-full cwa:max-w-6xl cwa:px-4 cwa:pb-12 cwa:sm:px-8"
    data-testid="list-content"
  >
    <slot name="notice" />
    <CwaUiAlert
      v-if="loadError"
      tone="danger"
      :title="`${capitalise(noun)} couldn't be loaded.`"
      class="cwa:mb-4"
      data-testid="list-error"
    >
      <p class="cwa:m-0">
        {{ loadError }}<template v-if="items.length">
          {{ ageText }}
        </template>
      </p>
      <template #actions>
        <CwaUiButton
          label="Retry"
          data-testid="list-retry"
          :loading="loading"
          @click="reloadItems"
        />
      </template>
    </CwaUiAlert>
    <div
      role="table"
      :aria-label="capitalise(noun)"
      :aria-busy="loading ? 'true' : undefined"
      :style="columnStyle"
      data-testid="list-table"
    >
      <div
        role="rowgroup"
        class="cwa:max-md:hidden"
      >
        <div
          role="row"
          class="cwa:grid cwa:h-10 cwa:grid-cols-(--cwa-list-columns) cwa:lg:grid-cols-[var(--cwa-list-columns-wide,var(--cwa-list-columns))] cwa:items-center cwa:gap-x-4 cwa:bg-button cwa:px-4"
          :class="{ 'cwa:ps-11 cwa:pointer-coarse:ps-14': reorderShown }"
        >
          <span
            v-if="reorderShown"
            role="columnheader"
            class="cwa:sr-only"
          >Move</span>
          <span
            v-for="column in columns"
            :key="column.label"
            role="columnheader"
            :aria-sort="sort.ariaSort(column)"
            class="cwa:min-w-0 cwa:text-label cwa:font-semibold cwa:text-fg"
            :class="[{ 'cwa:text-end': column.align === 'end' }, { 'cwa:truncate': !sort.canSort(column) }, { 'cwa:max-lg:hidden': column.wide }]"
          ><button
            v-if="sort.canSort(column)"
            type="button"
            data-testid="list-sort"
            class="cwa:group cwa:inline-flex cwa:h-10 cwa:max-w-full cwa:cursor-pointer cwa:items-center cwa:gap-1.5"
            :class="focusRingInset"
            @click="sort.toggle(column.sort!)"
          ><span class="cwa:truncate">{{ column.label }}</span><svg
            viewBox="0 0 10 10"
            aria-hidden="true"
            class="cwa:size-2.5 cwa:shrink-0 cwa:fill-current"
            :class="[sort.ariaSort(column) ? 'cwa:text-fg' : 'cwa:text-fg-muted cwa:group-hover:text-fg', { 'cwa:rotate-180': sort.ariaSort(column) === 'descending' }]"
          ><path d="M5 2 9.5 8h-9z" /></svg></button><span
            v-else
            :class="{ 'cwa:sr-only': column.labelHidden }"
          >{{ column.label }}</span></span>
        </div>
      </div>
      <div
        role="rowgroup"
        :class="{ 'cwa:opacity-60 cwa:transition-opacity': (loading || loadError) && items.length }"
      >
        <template v-if="items.length">
          <ListItem
            v-for="item in items"
            :key="item['@id']"
            :iri="item['@id']"
          >
            <slot
              name="item"
              v-bind="{ data: getItemFromStore(item), rawData: item }"
            />
          </ListItem>
        </template>
      </div>
    </div>
    <ListState
      v-if="loading && !items.length"
      state="loading"
      :noun="noun"
    />
    <ListState
      v-else-if="!loading && !items.length && !loadError"
      state="empty"
      :noun="noun"
      :title="emptyTitle"
    >
      <CwaUiButton
        v-if="filterKeys.length"
        :label="filtered ? 'Clear filters' : 'Clear search'"
        data-testid="list-clear-filters"
        @click="clearFilters"
      />
      <slot
        v-else
        name="empty"
      />
    </ListState>
    <Pagination
      v-if="items.length"
      v-model:page="pageModel"
      :total="hydraData?.totalItems || 0"
      :per-page="perPageModel || PER_PAGE"
      :label="`${capitalise(noun)} pages`"
      class="cwa:mt-6"
    />
    <span
      role="status"
      class="cwa:sr-only"
      data-testid="list-announcer"
    >{{ announcement }}</span>
    <div
      v-if="dragged?.line"
      :style="{ top: `${dragged.line.top}px`, left: `${dragged.line.left}px`, width: `${dragged.line.right - dragged.line.left}px`, height: `${dragged.line.bottom - dragged.line.top}px` }"
      aria-hidden="true"
      data-testid="list-drop-line"
      class="cwa:pointer-events-none cwa:fixed cwa:z-manager-focus cwa:rounded-full cwa:bg-highlight"
    />
  </div>
</template>

<script setup lang="ts">
import { capitalise } from '#cwa/utils/text'
import { computed, onMounted, provide, ref, watch } from 'vue'
import { consola as logger } from 'consola'
import { useRoute, useRouter } from 'vue-router'
import type { LocationQuery } from 'vue-router'
import { focusRingInset } from '#cwa/templates/components/core/ui/focus-ring'
import { sortableFields, useListSort } from '#cwa/templates/components/core/admin/list-sort'
import type { ListOrder } from '#cwa/templates/components/core/admin/list-sort'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import ListItem from '#cwa/templates/components/core/admin/ListItem.vue'
import ListState from '#cwa/templates/components/core/ui/ListState.vue'
import Pagination from '#cwa/templates/components/core/ui/Pagination.vue'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaQueryBoundModel } from '#cwa/composables/cwa-query-bound-model'
import { mergeQueryIntoPath } from '#cwa/api/fetcher/query-utils'
import { useListReorder } from '#cwa/admin/reorder/list-reorder'
import type { CwaListReorder } from '#cwa/admin/reorder/list-reorder'
import { listReorderKey } from '#cwa/templates/components/core/ui/field-keys'
import { prefersReducedMotion } from '#cwa/templates/components/core/ui/sheet-media'
import type { CwaResource } from '#cwa/resources/resource-utils'

export interface ListColumn {
  label: string
  width?: string
  align?: 'end'
  labelHidden?: boolean
  sort?: string
  wide?: boolean
}

const PER_PAGE = 20
const NOT_A_FILTER = /^(?:page|perPage|order(?:\[.*\])?|cwa_force)$/

const $cwa = useCwa()
const route = useRoute()
const router = useRouter()
const { model: perPageModel } = useCwaQueryBoundModel('perPage', { defaultValue: null, asNumber: true })
const { model: pageModel } = useCwaQueryBoundModel('page', { defaultValue: 1, asNumber: true })

watch(pageModel, () => {
  window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
})

watch(perPageModel, (newValue) => {
  if (!newValue) {
    perPageModel.value = PER_PAGE
  }
}, {
  immediate: true,
})

const props = withDefaults(defineProps<{
  fetchUrl: string
  searchFields?: string[]
  noun?: string
  singularNoun?: string
  columns?: ListColumn[]
  reorder?: CwaListReorder
  defaultOrder?: ListOrder
}>(), {
  searchFields: undefined,
  noun: 'items',
  columns: () => [{ label: 'Name' }],
  reorder: undefined,
  defaultOrder: undefined,
})

const fields = ref<string[]>()
const sort = useListSort(() => props.columns, () => props.defaultOrder, () => fields.value)

const emit = defineEmits<{
  loaded: [items: CwaResource[]]
}>()

const loading = ref(true)
const items = ref<any[]>([])
const hydraData = ref<{ totalItems: number, view?: unknown }>()
const currentRequestId = ref<number>(0)
const loadError = ref<string>()
const loadedAt = ref<number>()
const ageText = ref('')
const announcement = ref('')

function columnTemplate(columns: ListColumn[]) {
  return columns.map(column => column === props.columns[0] ? 'minmax(0,1fr)' : (column.width ?? 'auto')).join(' ')
}

const columnStyle = computed(() => ({
  '--cwa-list-columns': columnTemplate(props.columns.filter(column => !column.wide)),
  '--cwa-list-columns-wide': props.columns.some(column => column.wide) ? columnTemplate(props.columns) : undefined,
}))

const searchText = computed(() => {
  const search = route.query.search
  return typeof search === 'string' ? search.trim() : ''
})

const filterKeys = computed(() => Object.keys(route.query).filter((key) => {
  const value = route.query[key]
  return !NOT_A_FILTER.test(key) && (Array.isArray(value) ? value.some(entry => !!entry?.trim()) : !!value?.trim())
}))

const filtered = computed(() => filterKeys.value.some(key => key !== 'search'))

const emptyTitle = computed(() => {
  if (filtered.value) {
    return `No ${props.noun} match these filters.`
  }
  return searchText.value ? `No ${props.noun} match “${searchText.value}”.` : undefined
})

const reorderShown = computed(() => !!props.reorder && !sort.sorted.value && !filterKeys.value.length && items.value.length > 1 && (hydraData.value?.totalItems ?? 0) <= items.value.length)

const reorder = props.reorder && useListReorder({
  items,
  itemFor: getItemFromStore,
  shown: () => reorderShown.value,
  enabled: () => !loading.value && !loadError.value,
  save: ordered => props.reorder?.(ordered),
  reload: reloadItems,
  announce: (message) => {
    announcement.value = message
  },
})
const dragged = reorder?.dragged
reorder && provide(listReorderKey, reorder.context)

function clearFilters() {
  router.replace({ query: Object.fromEntries(Object.entries(route.query).filter(([key]) => key !== 'page' && NOT_A_FILTER.test(key))) })
}

function loadFailureMessage(error: unknown) {
  const statusCode = (error as { statusCode?: number } | undefined)?.statusCode
  return statusCode ? `The server answered ${statusCode}.` : 'The server couldn\'t be reached.'
}

function describeAge() {
  if (!loadedAt.value) {
    return ''
  }
  const minutes = Math.round((Date.now() - loadedAt.value) / 60000)
  if (minutes < 1) {
    return 'The list below is from less than a minute ago.'
  }
  return `The list below is from ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago.`
}

function buildRequestQuery(): LocationQuery {
  const query: LocationQuery = { ...route.query }
  const search = query.search
  if (!search || !props.searchFields) {
    return query
  }
  for (const field of props.searchFields) {
    if (query[field] === undefined) {
      query[field] = search
    }
  }
  return query
}

async function reloadItems() {
  const thisRequestId = currentRequestId.value + 1
  currentRequestId.value = thisRequestId
  loading.value = true
  items.value.length || (announcement.value = `Loading ${props.noun}`)
  if (reorder) {
    reorder.withdrawUndo()
    await reorder.settle()
    if (thisRequestId !== currentRequestId.value) {
      return
    }
  }

  try {
    const { response } = $cwa.fetch({ path: mergeQueryIntoPath(props.fetchUrl, buildRequestQuery()), noQuery: true })
    const { _data: data } = await response
    if (thisRequestId !== currentRequestId.value) {
      return
    }
    const lastPage = Math.ceil((data?.['totalItems'] || 0) / (perPageModel.value || PER_PAGE))
    if (!data?.['member']?.length && lastPage > 0 && lastPage < (pageModel.value ?? 1)) {
      pageModel.value = lastPage
      return
    }
    hydraData.value = {
      totalItems: data?.['totalItems'] || 0,
      view: data?.['view'],
    }
    fields.value = sortableFields(data)
    items.value = data?.['member'] ?? []
    loadError.value = undefined
    loadedAt.value = Date.now()
    loading.value = false
    announcement.value = [`${hydraData.value.totalItems} ${hydraData.value.totalItems === 1 && props.singularNoun ? props.singularNoun : props.noun}`, sort.description.value].filter(Boolean).join(', ')
    emit('loaded', items.value)
  }
  catch (error) {
    if (thisRequestId !== currentRequestId.value) {
      return
    }
    loadError.value = loadFailureMessage(error)
    ageText.value = describeAge()
    loading.value = false
    logger.error('[CWA] Could not load the list', error)
  }
}

function getItemFromStore(item: CwaResource) {
  const storeItemData = $cwa.resources.getResource(item['@id']).value?.data
  return storeItemData || item
}

watch(() => route.query, (newQuery, oldQuery) => {
  const cleanPaginationFromQuery = (q: LocationQuery) => {
    const cleanQuery = { ...q }
    delete cleanQuery.perPage
    delete cleanQuery.page
    return cleanQuery
  }
  const cleanedOld = cleanPaginationFromQuery(oldQuery)
  const cleanedNew = cleanPaginationFromQuery(newQuery)
  if (JSON.stringify(cleanedOld) !== JSON.stringify(cleanedNew)) {
    pageModel.value = 1
  }
}, {
  deep: true,
})

watch(() => route.query, (oldQuery, newQuery) => {
  if (JSON.stringify(oldQuery) === JSON.stringify(newQuery)) {
    return
  }
  reloadItems()
})

onMounted(() => {
  reloadItems()
})

const total = computed(() => hydraData.value?.totalItems)

defineExpose({
  reloadItems,
  sortableFields: fields,
  total,
})

defineSlots<{
  item(
    props: {
      data: ReturnType<typeof getItemFromStore>
      rawData: typeof items.value[0]
    }
  ): any
  empty(): any
  notice(): any
}>()
</script>
