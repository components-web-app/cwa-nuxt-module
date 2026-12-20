<!-- Site settings' Security log: search, shortcuts, the chart, filters with counts, and a line per event. -->
<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiSegmented from '#cwa/templates/components/ui/Segmented.vue'
import CwaUiDayRangePicker from '#cwa/templates/components/ui/DayRangePicker.vue'
import ActivityTimeline from '#cwa/templates/components/core/ui/ActivityTimeline.vue'
import BottomSheet from '#cwa/templates/components/core/ui/BottomSheet.vue'
import FilterCounts from '#cwa/templates/components/core/ui/FilterCounts.vue'
import type { FilterCountsGroup } from '#cwa/templates/components/core/ui/FilterCounts.vue'
import FilterToggle from '#cwa/templates/components/core/ui/FilterToggle.vue'
import LogList from '#cwa/templates/components/core/ui/LogList.vue'
import type { LogListDay } from '#cwa/templates/components/core/ui/LogList.vue'
import Pagination from '#cwa/templates/components/core/ui/Pagination.vue'
import SearchField from '#cwa/templates/components/core/ui/SearchField.vue'
import XMarkIcon from '#cwa/templates/components/ui/icon/XMarkIcon.vue'
import SecurityLogEntry from './SecurityLogEntry.vue'
import type { SecurityLogNarrowing } from './SecurityLogEntry.vue'
import { AUDIT_FIELDS, auditLogRefusal, hiddenField, isUnknownPlace, readAuditLog } from '#cwa/api/reports/audit-log'
import type { AuditField } from '#cwa/api/reports/audit-log'
import { entryResult, entrySummary, eventWords, filterValueWords, targetName, targetTypeWords, userWords } from '#cwa/admin/settings/audit-log-values'
import { auditLogDays, betweenWords, bucketRange, LOG_PERIODS, rawLine } from '#cwa/admin/settings/audit-log-lines'
import { activeShortcut, apiFilters, FILTER_KEYS, filtersFromQuery, hideValue, NO_DATES, onlyValue, refusedFilterWords, SHORTCUTS, showValue, toggleValue } from '#cwa/admin/settings/audit-log-filters'
import type { SecurityLogFilters, SecurityLogShortcut } from '#cwa/admin/settings/audit-log-filters'
import { useAuditLogCounts } from '#cwa/admin/settings/audit-log-counts'
import { useNewAuditLogEvents } from '#cwa/admin/settings/new-audit-log-events'
import { useQueryFilteredList, useQuerySearch } from '#cwa/admin/settings/query-filtered-list'
import { formatDateTime, formatTime } from '#cwa/resources/date-time-input'
import { auditLogExportRefusal, MOST_EXPORTED, requestAuditLogExport } from '#cwa/api/reports/audit-log-export'
import { useCwa } from '#cwa/composables/cwa'
import { useStepUpDownload } from '#cwa/composables/internal/step-up-download'

const ALL = 'all'
const CUSTOM = 'custom'
const ONLY_WORDS: Partial<Record<AuditField, string>> = { actor: 'Events by', target: 'Events about', source: 'Done through:', clientAddress: 'From', userAgent: 'With' }
const SENTENCE_CASE = /^[A-Z][a-z]/
const COUNTED = [
  { key: 'outcome', label: 'Result' },
  { key: 'event', label: 'What' },
  { key: 'actor', label: 'Who' },
  { key: 'clientAddress', label: 'IP address', mono: true },
  { key: 'source', label: 'Done through' },
] as const

const $cwa = useCwa()
const list = useTemplateRef<InstanceType<typeof LogList>>('list')
const filtersButton = useTemplateRef<{ $el: HTMLElement }>('filtersButton')
const opened = ref<string>()
const raw = ref(false)
const custom = ref(false)
const sheetOpen = ref(false)

const { filters, filtered, setQuery, clearFilters, page, data: log, loading, failed, clearable, unavailable, load, startAgain } = useQueryFilteredList({
  keys: FILTER_KEYS,
  filters: filtersFromQuery,
  read: (filters: SecurityLogFilters) => readAuditLog($cwa, apiFilters(filters)),
  place: { key: 'upTo', of: ({ entries }) => entries[0]?.id, lost: isUnknownPlace },
  refused: (error) => {
    const refusal = auditLogRefusal(error)
    switch (refusal.kind) {
      case 'signed-out':
      case 'forbidden':
        return { unavailable: refusal.kind }
      case 'bad-filter':
        return {
          failed: refusedFilterWords(refusal.filter),
          clearable: true,
        }
      default:
        return { failed: refusal.status ? `The security log couldn't be loaded. The server answered ${refusal.status}.` : 'The security log couldn\'t be loaded. Check your connection, then try again.' }
    }
  },
})

const search = useQuerySearch(() => filters.value.q, setQuery)
const { counts, loading: counting, failed: countsFailed, load: loadCounts } = useAuditLogCounts($cwa, () => filters.value, startAgain)
const newEvents = useNewAuditLogEvents($cwa, () => filters.value, () => loading.value || failed.value ? undefined : log.value)

const shownPeriod = computed(() => {
  const { after, before, from, to, period } = filters.value
  if (after || before) {
    return null
  }
  return period ?? (custom.value || from || to ? CUSTOM : ALL)
})
const periodOptions = [{ label: 'All', value: ALL }, ...LOG_PERIODS.map(({ label, value }) => ({ label, value })), { label: 'Custom', value: CUSTOM }]
const period = computed({
  get: () => shownPeriod.value,
  set: (value: string | null | undefined) => {
    custom.value = value === CUSTOM
    setQuery({ ...NO_DATES, period: value && value !== ALL && value !== CUSTOM ? value : undefined })
  },
})
const days = computed({
  get: () => filters.value.from && filters.value.to ? [filters.value.from, filters.value.to] as [string, string] : null,
  set: (value: [string, string] | null | undefined) => {
    setQuery({ from: value?.[0], to: value?.[1] })
  },
})

function clearAll() {
  custom.value = false
  search.value = ''
  clearFilters()
}

const betweenText = computed(() => {
  const { after, before } = filters.value
  return after && before ? betweenWords(after, before) : undefined
})

const shortcut = computed(() => activeShortcut(filters.value))

function toggleShortcut(pressed: SecurityLogShortcut) {
  const { event, outcome } = shortcut.value === pressed ? {} as Partial<SecurityLogShortcut> : pressed
  setQuery({ event, outcome, hideEvent: undefined, hideOutcome: undefined })
}

const viewOptions = [{ label: 'Readable', value: 'readable' }, { label: 'Raw', value: 'raw' }]
const view = computed({
  get: () => raw.value ? 'raw' : 'readable',
  set: (value: string | null | undefined) => {
    raw.value = value === 'raw'
  },
})

const logDays = computed(() => log.value && auditLogDays(log.value.entries, { fold: !raw.value }))
const entriesByKey = computed(() => new Map(logDays.value?.flatMap(({ lines }) => lines.map(({ key, entries }) => [key, entries] as const))))
const shownDays = computed<LogListDay[] | undefined>(() => logDays.value?.map(({ label, lines }) => ({
  label,
  lines: lines.map(({ key, entries: [entry, ...more] }) => ({
    key,
    time: formatTime(entry.createdAt),
    title: eventWords(entry),
    text: entrySummary(entry),
    end: entry.clientAddress ?? undefined,
    count: more.length + 1,
    failed: entryResult(entry) === 'failure',
    raw: rawLine(entry),
  })),
})))

function actorName(iri: string) {
  const username = counts.value?.values.actor.find(({ value }) => value === iri)?.label
    ?? log.value?.entries.find(entry => entry.actor?.['@id'] === iri)?.actor?.username
  return username ? userWords(username) : 'one person'
}

function itemName(iri: string) {
  const shown = log.value?.entries.find(entry => entry.target?.['@id'] === iri)
  return shown ? targetName(shown) ?? `one ${targetTypeWords(shown.target?.type).toLowerCase()}` : 'one item'
}

function valueWords(field: AuditField, value: string) {
  return field === 'actor' ? actorName(value) : field === 'target' ? itemName(value) : filterValueWords(field, value)
}

const chips = computed(() => AUDIT_FIELDS.flatMap((field) => {
  const inShortcut = shortcut.value && (field === 'event' || field === 'outcome')
  const named = (value: string) => [ONLY_WORDS[field], valueWords(field, value)].filter(Boolean).join(' ')
  return [
    ...(inShortcut ? [] : filters.value[field] ?? []).map(value => ({
      key: `${field}:${value}`,
      label: named(value),
      name: `Stop showing only ${lowerFirst(named(value))}`,
      testId: `security-log-clear-${field}`,
      patch: () => toggleValue(filters.value, field, value),
    })),
    ...(filters.value[hiddenField(field)] ?? []).map(value => ({
      key: `${hiddenField(field)}:${value}`,
      label: `Hidden: ${lowerFirst(named(value))}`,
      name: `Stop hiding ${lowerFirst(named(value))}`,
      testId: `security-log-show-${field}`,
      patch: () => showValue(filters.value, field, value),
    })),
  ]
}))

function lowerFirst(text: string) {
  return SENTENCE_CASE.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text
}

const countGroups = computed<FilterCountsGroup[]>(() => COUNTED.map(({ key, label, ...look }) => {
  const chosen = filters.value[key] ?? []
  const counted = (counts.value?.values[key] ?? []).flatMap(({ value, count }) => value ? [{ value, count }] : [])
  const missing = chosen.filter(value => !counted.some(option => option.value === value)).map(value => ({ value, count: undefined }))
  return { key, label, ...look, options: [...missing, ...counted].map(option => ({ ...option, label: valueWords(key, option.value), on: chosen.includes(option.value) })) }
}).filter(({ options }) => options.length))

const bars = computed(() => counts.value?.buckets.map(({ from, to, success, failure, timedOut }) => ({
  label: betweenWords(from, to),
  total: success + failure,
  failed: failure - timedOut,
})) ?? [])

const countText = computed(() => {
  const total = log.value?.totalItems
  if (typeof total !== 'number') {
    return undefined
  }
  const { failures = 0, timedOut = 0 } = (!counting.value && counts.value) || {}
  return [`${total} ${total === 1 ? 'event' : 'events'}`, failures > timedOut && `${failures - timedOut} failed`, timedOut && `${timedOut} timed out`].filter(Boolean).join(', ')
})

async function narrow(patch: Parameters<typeof setQuery>[0], options?: FocusOptions) {
  opened.value = undefined
  list.value?.focusList(options)
  await setQuery(patch)
}

const saveExport = useStepUpDownload()

function exportLog() {
  const total = log.value?.totalItems ?? 0
  return saveExport({
    step: { button: 'Export', hash: '#security' },
    confirm: {
      title: 'Export the security log?',
      lines: [
        { text: 'This downloads a CSV file of the events the current filters show.' },
        ...(total > MOST_EXPORTED ? [{ text: `Only the newest ${MOST_EXPORTED.toLocaleString('en')} of the ${total.toLocaleString('en')} events are included. Use the filters to export the others.`, emphasis: 'strong' as const }] : []),
        { text: 'The file holds people\'s names and IP addresses, so keep it somewhere safe. The export is recorded in this log.' },
      ],
      keep: 'Cancel',
      go: 'Export',
      tone: 'accent',
    },
    send: proof => requestAuditLogExport($cwa, apiFilters(filters.value), proof),
    failed: 'The security log wasn\'t exported.',
    refusal: auditLogExportRefusal,
  })
}

async function showNewEvents() {
  opened.value = undefined
  list.value?.focusList()
  const countedWithList = !!filters.value.upTo
  await startAgain()
  countedWithList || loadCounts()
}

async function onFilter(filter: SecurityLogNarrowing) {
  if ('after' in filter) {
    custom.value = false
    search.value = ''
    await narrow({ ...Object.fromEntries(FILTER_KEYS.map(key => [key, undefined])), ...filter })
    return
  }
  const { how, field, value } = filter
  await narrow(how === 'only' ? onlyValue(filters.value, field, value) : hideValue(filters.value, field, value))
}

async function lookAt(index: number) {
  custom.value = false
  await narrow({ ...NO_DATES, ...bucketRange(counts.value!.buckets, index) }, { preventScroll: true })
}

function toggle(field: string, value: string) {
  opened.value = undefined
  setQuery(toggleValue(filters.value, field as AuditField, value))
}
</script>

<template>
  <div
    data-testid="security-log"
    class="cwa:@container"
  >
    <CwaUiAlert
      v-if="unavailable"
      tone="info"
      :title="unavailable === 'signed-out' ? 'Your session has ended.' : 'Your account can\'t read the security log.'"
      data-testid="security-log-unavailable"
    >
      <p class="cwa:m-0">
        {{ unavailable === 'signed-out' ? 'Sign in again to see the security log.' : 'Only a user admin can see who signed in and what changed on accounts.' }}
      </p>
    </CwaUiAlert>
    <template v-else>
      <p class="cwa:mt-0 cwa:mb-section-head cwa:text-helper cwa:text-fg-muted">
        Sign-ins, account changes, assistant connections and setting changes, newest first.
        <span data-testid="security-log-retention">Entries are kept for a year and IP addresses for 90 days, unless the API is configured otherwise.</span>
      </p>
      <div
        class="cwa:mb-stack cwa:flex cwa:flex-col cwa:gap-3"
        data-testid="security-log-filters"
      >
        <div class="cwa:flex cwa:flex-wrap cwa:items-end cwa:gap-3">
          <div class="cwa:min-w-64 cwa:flex-1">
            <SearchField
              v-model="search"
              label="Search the security log"
              placeholder="Search names, addresses, events"
            />
          </div>
          <CwaUiSegmented
            v-model="period"
            label="Period"
            label-hidden
            :options="periodOptions"
          />
          <CwaUiDayRangePicker
            v-if="period === CUSTOM"
            v-model="days"
            label="Dates"
          />
        </div>
        <div
          role="group"
          aria-label="Shortcuts"
          class="cwa:flex cwa:flex-wrap cwa:gap-2"
        >
          <FilterToggle
            v-for="one in SHORTCUTS"
            :key="one.label"
            :label="one.label"
            :model-value="shortcut === one"
            data-testid="security-log-shortcut"
            @update:model-value="toggleShortcut(one)"
          />
        </div>
        <div
          v-if="chips.length || betweenText"
          class="cwa:flex cwa:flex-wrap cwa:gap-2"
        >
          <CwaUiButton
            v-for="chip in chips"
            :key="chip.key"
            size="sm"
            :icon="XMarkIcon"
            :label="chip.label"
            :aria-label="chip.name"
            truncate
            :data-testid="chip.testId"
            @click="narrow(chip.patch(), { preventScroll: true })"
          />
          <CwaUiButton
            v-if="betweenText"
            size="sm"
            :icon="XMarkIcon"
            :label="betweenText"
            :aria-label="`Stop showing only ${betweenText}`"
            truncate
            data-testid="security-log-clear-between"
            @click="narrow(NO_DATES, { preventScroll: true })"
          />
        </div>
        <CwaUiAlert
          v-if="countsFailed && !failed"
          tone="warning"
          title="The chart and the counts couldn't be loaded."
          data-testid="security-log-counts-failed"
        >
          <template #actions>
            <CwaUiButton
              label="Retry"
              data-testid="security-log-counts-retry"
              @click="loadCounts"
            />
          </template>
        </CwaUiAlert>
        <div
          v-if="!countsFailed && (!counts || counts.totalItems)"
          class="cwa:bg-surface cwa:p-4"
          :class="{ 'cwa:opacity-60 cwa:transition-opacity': counting && counts }"
          :aria-busy="counting ? 'true' : undefined"
          data-testid="security-log-chart"
        >
          <ActivityTimeline
            v-if="counts"
            :bars="bars"
            label="Events over time"
            :start="formatDateTime(counts.from)"
            :end="formatDateTime(counts.to)"
            @select="lookAt"
          />
          <span
            v-else
            class="cwa:skeleton cwa:block cwa:h-26"
          />
        </div>
        <div class="cwa:flex cwa:flex-wrap cwa:items-end cwa:justify-between cwa:gap-3">
          <div class="cwa:flex cwa:min-h-control cwa:min-w-0 cwa:grow cwa:basis-80 cwa:items-center cwa:gap-3 cwa:pointer-coarse:min-h-hit">
            <p
              class="cwa:m-0 cwa:min-w-0 cwa:text-helper cwa:tabular-nums cwa:text-fg-muted"
              data-testid="security-log-count"
            >
              {{ countText }}
            </p>
            <div
              role="status"
              class="cwa:shrink-0"
            >
              <CwaUiButton
                v-if="newEvents"
                size="sm"
                :label="`${newEvents} new ${newEvents === 1 ? 'event' : 'events'}`"
                data-testid="security-log-new"
                @click="showNewEvents"
              />
            </div>
          </div>
          <div class="cwa:flex cwa:flex-wrap cwa:gap-3">
            <CwaUiButton
              v-if="countGroups.length"
              ref="filtersButton"
              label="Filters"
              aria-haspopup="dialog"
              :aria-expanded="sheetOpen"
              class="cwa:@3xl:hidden"
              data-testid="security-log-filters-open"
              @click="sheetOpen = true"
            />
            <CwaUiSegmented
              v-model="view"
              label="View"
              label-hidden
              :options="viewOptions"
            />
            <CwaUiButton
              label="Export"
              :disabled="!log?.totalItems"
              :disabled-reason="log ? 'There are no events to export.' : undefined"
              data-testid="security-log-export"
              @click="exportLog"
            />
          </div>
        </div>
      </div>
      <div :class="{ 'cwa:@3xl:grid cwa:@3xl:grid-cols-[11rem_minmax(0,1fr)] cwa:@3xl:gap-6': countGroups.length }">
        <aside
          v-if="countGroups.length"
          aria-label="Security log filters"
          class="cwa:hidden cwa:@3xl:block"
          :class="{ 'cwa:opacity-60 cwa:transition-opacity': counting }"
        >
          <FilterCounts
            :groups="countGroups"
            @toggle="toggle"
          />
        </aside>
        <div
          class="cwa:min-w-0"
          :class="{ 'cwa:opacity-60 cwa:transition-opacity': (loading || failed) && log }"
          :aria-busy="loading ? 'true' : undefined"
        >
          <LogList
            ref="list"
            v-model:opened="opened"
            label="Security events"
            :days="shownDays"
            :raw="raw"
            :empty="filtered ? 'No events match these filters.' : 'No security events yet. Sign-ins, account changes and setting changes show here.'"
            :failed="failed"
            @retry="load"
          >
            <template #detail="{ line }">
              <SecurityLogEntry
                :entries="entriesByKey.get(line.key)!"
                @filter="onFilter"
              />
            </template>
          </LogList>
        </div>
      </div>
      <BottomSheet
        v-model:open="sheetOpen"
        label="Security log filters"
        :return-to="filtersButton?.$el"
        test-id="security-log-sheet"
      >
        <FilterCounts
          :groups="countGroups"
          class="cwa:px-2 cwa:py-4"
          @toggle="toggle"
        />
      </BottomSheet>
      <CwaUiButton
        v-if="filtered && (clearable || (log && !log.entries.length))"
        class="cwa:mt-stack"
        label="Clear filters"
        data-testid="security-log-clear-filters"
        @click="clearAll"
      />
      <Pagination
        v-if="log && log.totalItems > log.itemsPerPage"
        v-model:page="page"
        :total="log.totalItems"
        :per-page="log.itemsPerPage"
        label="Security log pages"
        class="cwa:mt-6"
      />
    </template>
  </div>
</template>
