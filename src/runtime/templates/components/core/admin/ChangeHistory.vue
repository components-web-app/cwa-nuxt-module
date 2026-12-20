<!-- Site settings' History tab: the filtered list of changes one line each, opening in place. -->
<script setup lang="ts">
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { FetchError } from 'ofetch'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaUiDayRangePicker from '#cwa/templates/components/ui/DayRangePicker.vue'
import LogList from '#cwa/templates/components/core/ui/LogList.vue'
import type { LogListDay } from '#cwa/templates/components/core/ui/LogList.vue'
import SearchField from '#cwa/templates/components/core/ui/SearchField.vue'
import Pagination from '#cwa/templates/components/core/ui/Pagination.vue'
import XMarkIcon from '#cwa/templates/components/ui/icon/XMarkIcon.vue'
import ChangeHistoryLine from './ChangeHistoryLine.vue'
import { CHANGE_KINDS, isChangeKind, readChangeHistory } from '#cwa/api/reports/change-history'
import type { ChangeHistoryEntry, ChangeHistoryFilters } from '#cwa/api/reports/change-history'
import { queryValue, useQueryFilteredList, useQuerySearch } from '#cwa/admin/settings/query-filtered-list'
import { entryLine, entryTitle, KIND_WORDS } from '#cwa/admin/settings/change-history-values'
import { groupByDay } from '#cwa/admin/settings/log-days'
import { formatTime } from '#cwa/resources/date-time-input'
import { useCwa } from '#cwa/composables/cwa'

const FILTER_KEYS = ['q', 'kind', 'from', 'to', 'user', 'resource'] as const
const ALL = 'all'

const $cwa = useCwa()
const list = useTemplateRef<InstanceType<typeof LogList>>('list')
const opened = shallowRef<ChangeHistoryEntry>()
const restoring = ref(false)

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

const search = useQuerySearch(() => filters.value.q, setQuery)

const kindOptions = [{ label: 'All changes', value: ALL }, ...CHANGE_KINDS.map(kind => ({ label: KIND_WORDS[kind], value: kind }))]
const kind = computed({
  get: () => filters.value.kind ?? ALL,
  set: (value: string | null | undefined) => {
    setQuery({ kind: value && value !== ALL ? value : undefined })
  },
})

const shown = computed(() => {
  const entries = history.value?.entries
  const open = opened.value
  if (!entries || !open || entries.some(({ id }) => id === open.id)) {
    return entries
  }
  const at = entries.findIndex(({ modifiedAt }) => new Date(modifiedAt) < new Date(open.modifiedAt))
  return at < 0 ? [...entries, open] : [...entries.slice(0, at), open, ...entries.slice(at)]
})
const entriesById = computed(() => new Map(shown.value?.map(entry => [entry.id, entry])))
const shownDays = computed<LogListDay[] | undefined>(() => shown.value && groupByDay(shown.value, ({ modifiedAt }) => modifiedAt).map(({ label, entries }) => ({
  label,
  lines: entries.map(entry => ({
    key: entry.id,
    time: formatTime(entry.modifiedAt),
    ...entryLine(entry),
    end: entry.agent ? 'Assistant' : undefined,
  })),
})))

const openedKey = computed({
  get: () => opened.value?.id,
  set: (key) => {
    restoring.value || (opened.value = key ? entriesById.value.get(key) : undefined)
  },
})
watch(() => JSON.stringify(filters.value), () => restoring.value || (opened.value = undefined))

const userName = computed(() => history.value?.entries.find(entry => entry.user?.['@id'] === filters.value.user)?.user?.username)
const resourceName = computed(() => {
  const shown = history.value?.entries.find(entry => entry.resource === filters.value.resource)
  return shown ? entryTitle(shown) : filters.value.resource
})

const countText = computed(() => {
  const total = history.value?.totalItems
  return typeof total === 'number' ? `${total} ${total === 1 ? 'change' : 'changes'}` : undefined
})

async function narrow(patch: Parameters<typeof setQuery>[0], options?: FocusOptions) {
  openedKey.value = undefined
  list.value?.focusList(options)
  await setQuery(patch)
}

async function onRestored() {
  opened.value = undefined
  list.value?.focusList()
  if (filters.value.page > 1) {
    await setQuery({ page: undefined })
    return
  }
  await load()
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
        {{ unavailable === 'off' ? 'Ask your developer to turn it on in the API.' : 'Only someone who can edit the site\'s content can see earlier versions.' }}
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
            @click="narrow({ user: undefined }, { preventScroll: true })"
          />
          <CwaUiButton
            v-if="filters.resource"
            size="sm"
            :icon="XMarkIcon"
            :label="`Changes to ${resourceName}`"
            :aria-label="`Stop showing only changes to ${resourceName}`"
            truncate
            data-testid="history-clear-resource"
            @click="narrow({ resource: undefined }, { preventScroll: true })"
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
        <LogList
          ref="list"
          v-model:opened="openedKey"
          label="Changes"
          :days="shownDays"
          :empty="filtered ? 'No changes match these filters.' : 'No changes yet. Changes to pages, components and layouts show here.'"
          :failed="failed"
          @retry="load"
        >
          <template #detail="{ line }">
            <ChangeHistoryLine
              v-model:restoring="restoring"
              :entry="entriesById.get(line.key)!"
              @restored="onRestored"
              @changed="load"
              @filter="narrow"
            />
          </template>
        </LogList>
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
  </div>
</template>
