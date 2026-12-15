<!-- Site settings' History tab: the filtered list of changes and the entry they open. -->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { FetchError } from 'ofetch'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiItemList from '#cwa/templates/components/ui/ItemList.vue'
import type { ItemListItem } from '#cwa/templates/components/ui/ItemList.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaUiDayRangePicker from '#cwa/templates/components/ui/DayRangePicker.vue'
import SearchField from '#cwa/templates/components/core/ui/SearchField.vue'
import Pagination from '#cwa/templates/components/core/ui/Pagination.vue'
import XMarkIcon from '#cwa/templates/components/ui/icon/XMarkIcon.vue'
import ChangeHistoryEntryDialog from './ChangeHistoryEntry.vue'
import { CHANGE_KINDS, isChangeKind, readChangeHistory } from '#cwa/api/reports/change-history'
import type { ChangeHistoryEntry, ChangeHistoryFilters } from '#cwa/api/reports/change-history'
import { queryValue, useQueryFilteredList } from '#cwa/admin/settings/query-filtered-list'
import { entryByline, entryTitle, KIND_WORDS } from '#cwa/admin/settings/change-history-values'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { useCwa } from '#cwa/composables/public/cwa'

const FILTER_KEYS = ['q', 'kind', 'from', 'to', 'user', 'resource'] as const
const SEARCH_DELAY = 250
const ALL = 'all'

const $cwa = useCwa()
const list = useTemplateRef<InstanceType<typeof CwaUiItemList>>('list')
const opened = shallowRef<ChangeHistoryEntry>()

const { filters, filtered, setQuery, clearFilters: clearQuery, page, days, data: history, loading, failed, unavailable, load } = useQueryFilteredList({
  keys: FILTER_KEYS,
  filters: query => ({
    q: queryValue(query, 'q'),
    kind: isChangeKind(queryValue(query, 'kind')) ? queryValue(query, 'kind') : undefined,
    from: queryValue(query, 'from'),
    to: queryValue(query, 'to'),
    user: queryValue(query, 'user'),
    resource: queryValue(query, 'resource'),
  }),
  read: (filters: ChangeHistoryFilters) => readChangeHistory($cwa, filters),
  refused: (error) => {
    const status = (error as FetchError).statusCode
    if (status === 404 || status === 403) {
      return { unavailable: status === 404 ? 'off' as const : 'forbidden' as const }
    }
    return { failed: status ? `The history couldn't be loaded. The server answered ${status}.` : 'The history couldn\'t be loaded. Check your connection, then try again.' }
  },
})

const search = ref(filters.value.q ?? '')
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (typed) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    (typed?.trim() || undefined) !== filters.value.q && setQuery({ q: typed?.trim() || undefined })
  }, SEARCH_DELAY)
})
watch(() => filters.value.q, (q) => {
  if ((search.value?.trim() || undefined) !== q) {
    search.value = q ?? ''
  }
})
onBeforeUnmount(() => clearTimeout(searchTimer))

const kindOptions = [{ label: 'All changes', value: ALL }, ...CHANGE_KINDS.map(kind => ({ label: KIND_WORDS[kind], value: kind }))]
const kind = computed({
  get: () => filters.value.kind ?? ALL,
  set: (value: string | null | undefined) => {
    setQuery({ kind: value && value !== ALL ? value : undefined })
  },
})

const entriesById = computed(() => new Map((history.value?.entries ?? []).map(entry => [entry.id, entry])))

const items = computed<ItemListItem[] | undefined>(() => history.value?.entries.map(entry => ({
  key: entry.id,
  title: entryTitle(entry),
  sub: entryByline(entry),
  end: formatDateTime(entry.createdAt),
  badge: entry.agent ? 'Assistant' : undefined,
})))

const userName = computed(() => history.value?.entries.find(entry => entry.user?.['@id'] === filters.value.user)?.user?.username)
const resourceName = computed(() => {
  const shown = history.value?.entries.find(entry => entry.resource === filters.value.resource)
  return shown ? entryTitle(shown) : filters.value.resource
})

const countText = computed(() => {
  const total = history.value?.totalItems
  return typeof total === 'number' ? `${total} ${total === 1 ? 'change' : 'changes'}` : undefined
})

function open(key: string) {
  opened.value = entriesById.value.get(key)
}

async function close() {
  const key = opened.value?.id
  opened.value = undefined
  key && list.value?.focusItem(key)
}

async function onRestored() {
  opened.value = undefined
  if ((filters.value.page ?? 1) > 1) {
    await setQuery({ page: undefined })
    return
  }
  await load()
}

async function onFilter(filter: { user: string } | { resource: string }) {
  opened.value = undefined
  await setQuery(filter)
}

function clearFilters() {
  search.value = ''
  clearQuery()
}
</script>

<template>
  <div data-testid="change-history">
    <CwaUiAlert
      v-if="unavailable"
      tone="info"
      :title="unavailable === 'off' ? 'The change history isn\'t turned on for this site.' : 'Your account can\'t see the change history.'"
      data-testid="history-unavailable"
    >
      <p class="cwa:m-0">
        {{ unavailable === 'off' ? 'Ask your developer to turn it on in the API.' : 'Only someone who can publish can see and restore earlier versions.' }}
      </p>
    </CwaUiAlert>
    <template v-else>
      <p class="cwa:mt-0 cwa:mb-section-head cwa:text-helper cwa:text-fg-muted">
        Every change to the site's content is a version. Open one to see what changed and to restore it.
      </p>
      <div
        class="cwa:mb-stack cwa:flex cwa:flex-col cwa:gap-3"
        data-testid="history-filters"
      >
        <SearchField
          v-model="search"
          label="Search changes"
          placeholder="Search by name or who made it"
        />
        <div class="cwa:flex cwa:flex-wrap cwa:items-end cwa:gap-3">
          <CwaUiSelect
            v-model="kind"
            label="Kind"
            width="sm"
            :options="kindOptions"
          />
          <CwaUiDayRangePicker
            v-model="days"
            label="Dates"
          />
        </div>
        <div
          v-if="filters.user || filters.resource"
          class="cwa:flex cwa:flex-wrap cwa:gap-2"
        >
          <CwaUiButton
            v-if="filters.user"
            size="sm"
            :icon="XMarkIcon"
            :label="`Changes by ${userName ?? 'one user'}`"
            :aria-label="`Stop showing only changes by ${userName ?? 'one user'}`"
            data-testid="history-clear-user"
            @click="setQuery({ user: undefined })"
          />
          <CwaUiButton
            v-if="filters.resource"
            size="sm"
            :icon="XMarkIcon"
            :label="`Changes to ${resourceName}`"
            :aria-label="`Stop showing only changes to ${resourceName}`"
            truncate
            data-testid="history-clear-resource"
            @click="setQuery({ resource: undefined })"
          />
        </div>
        <p
          v-if="countText"
          class="cwa:m-0 cwa:text-helper cwa:tabular-nums cwa:text-fg-muted"
          data-testid="history-count"
        >
          {{ countText }}
        </p>
      </div>
      <div
        :class="{ 'cwa:opacity-60 cwa:transition-opacity': (loading || failed) && history }"
        :aria-busy="loading ? 'true' : undefined"
      >
        <CwaUiItemList
          ref="list"
          label="Changes"
          :items="items"
          :empty="filtered ? 'No changes match these filters.' : 'No changes yet. Changes to pages, components and layouts show here.'"
          :failed="failed"
          @open="open"
          @retry="load"
        />
      </div>
      <CwaUiButton
        v-if="filtered && history && !history.entries.length"
        class="cwa:mt-stack"
        label="Clear filters"
        data-testid="history-clear-filters"
        @click="clearFilters"
      />
      <Pagination
        v-if="history && history.totalItems > history.itemsPerPage"
        v-model:page="page"
        :total="history.totalItems"
        :per-page="history.itemsPerPage"
        label="History pages"
        class="cwa:mt-6"
      />
    </template>
    <ChangeHistoryEntryDialog
      v-if="opened"
      :key="opened.id"
      :entry="opened"
      @close="close"
      @restored="onRestored"
      @changed="load"
      @filter="onFilter"
    />
  </div>
</template>
