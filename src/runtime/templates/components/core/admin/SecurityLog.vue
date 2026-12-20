<!-- Site settings' Security log: the filtered audit log and the entry it opens. -->
<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaUiSegmented from '#cwa/templates/components/ui/Segmented.vue'
import CwaUiDayRangePicker from '#cwa/templates/components/ui/DayRangePicker.vue'
import FilterToggle from '#cwa/templates/components/core/ui/FilterToggle.vue'
import LogList from '#cwa/templates/components/core/ui/LogList.vue'
import type { LogListDay } from '#cwa/templates/components/core/ui/LogList.vue'
import Pagination from '#cwa/templates/components/core/ui/Pagination.vue'
import XMarkIcon from '#cwa/templates/components/ui/icon/XMarkIcon.vue'
import type { MenuEntry } from '#cwa/templates/components/core/ui/menu-entries'
import SecurityLogEntry from './SecurityLogEntry.vue'
import type { SecurityLogNarrowing } from './SecurityLogEntry.vue'
import { auditLogRefusal, isAuditEvent, isAuditOutcome, readAuditLog } from '#cwa/api/reports/audit-log'
import type { AuditLogFilterName, AuditLogFilters } from '#cwa/api/reports/audit-log'
import { AUDIT_EVENT_GROUPS, entryResult, entrySummary, eventWords, targetName as entryTargetName, targetTypeWords, userWords } from '#cwa/admin/settings/audit-log-values'
import { auditLogDays, LOG_PERIODS, periodStart, rawLine } from '#cwa/admin/settings/audit-log-lines'
import { queryValue, useQueryFilteredList } from '#cwa/admin/settings/query-filtered-list'
import { formatLongDay, formatTime } from '#cwa/resources/date-time-input'
import { useCwa } from '#cwa/composables/cwa'

const FILTER_KEYS = ['actor', 'event', 'outcome', 'target', 'from', 'to', 'period', 'after', 'before'] as const
const ALL = 'all'
const CUSTOM = 'custom'
const SHORTCUTS = [
  { label: 'Failed sign-ins', event: 'sign_in', outcome: 'failure' },
  { label: 'Role changes', event: 'user_roles_changed', outcome: undefined },
  { label: 'Refused access', event: 'access_denied', outcome: undefined },
]
const FILTER_NAMES: Record<AuditLogFilterName, string> = {
  actor: 'Person',
  event: 'Event',
  outcome: 'Result',
  target: 'Item',
  dates: 'Dates',
  page: 'Page',
}

const $cwa = useCwa()
const list = useTemplateRef<InstanceType<typeof LogList>>('list')
const opened = ref<string>()
const raw = ref(false)
const custom = ref(false)

function instant(value: string | undefined) {
  const date = new Date(value ?? '')
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

const { filters, filtered, setQuery, clearFilters, page, data: log, loading, failed, clearable, unavailable, load } = useQueryFilteredList({
  keys: FILTER_KEYS,
  filters: query => ({
    actor: queryValue(query, 'actor'),
    event: isAuditEvent(queryValue(query, 'event')) ? queryValue(query, 'event') : undefined,
    outcome: isAuditOutcome(queryValue(query, 'outcome')) ? queryValue(query, 'outcome') : undefined,
    target: queryValue(query, 'target'),
    from: queryValue(query, 'from'),
    to: queryValue(query, 'to'),
    period: LOG_PERIODS.find(({ value }) => value === queryValue(query, 'period'))?.value,
    after: instant(queryValue(query, 'after')),
    before: instant(queryValue(query, 'before')),
  }),
  read: ({ period, ...filters }: AuditLogFilters & { period?: string }) => readAuditLog($cwa, { ...filters, after: filters.after ?? periodStart(period) }),
  refused: (error) => {
    const refusal = auditLogRefusal(error)
    switch (refusal.kind) {
      case 'signed-out':
      case 'forbidden':
        return { unavailable: refusal.kind }
      case 'bad-filter':
        return {
          failed: refusal.filter ? `The API refused the ${FILTER_NAMES[refusal.filter]} filter. Change it, or clear the filters.` : 'The API refused these filters. Change them, or clear the filters.',
          clearable: true,
        }
      default:
        return { failed: refusal.status ? `The security log couldn't be loaded. The server answered ${refusal.status}.` : 'The security log couldn\'t be loaded. Check your connection, then try again.' }
    }
  },
})

const eventOptions: MenuEntry[] = [
  { label: 'All events', value: ALL },
  ...AUDIT_EVENT_GROUPS.map(({ group, events }) => ({ group, items: events.map(event => ({ label: eventWords({ event, outcome: 'success' }), value: event })) })),
]
const event = computed({
  get: () => filters.value.event ?? ALL,
  set: (value: string | null | undefined) => {
    setQuery({ event: value && value !== ALL ? value : undefined })
  },
})

const outcomeOptions = [{ label: 'All', value: ALL }, { label: 'Success', value: 'success' }, { label: 'Failure', value: 'failure' }]
const outcome = computed({
  get: () => filters.value.outcome ?? ALL,
  set: (value: string | null | undefined) => {
    setQuery({ outcome: value && value !== ALL ? value : undefined })
  },
})

const shownPeriod = computed(() => {
  const { after, before, from, to, period } = filters.value
  if (after || before) {
    return null
  }
  return period ?? (custom.value || from || to ? CUSTOM : ALL)
})
const periodOptions = [{ label: 'All', value: ALL }, ...LOG_PERIODS.map(({ label, value }) => ({ label, value })), { label: 'Custom', value: CUSTOM }]
const NO_DATES = { period: undefined, from: undefined, to: undefined, after: undefined, before: undefined }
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
  clearFilters()
}

const betweenText = computed(() => {
  const { after, before } = filters.value
  return after && before ? `${formatLongDay(after)}, ${formatTime(after)} to ${formatTime(before)}` : undefined
})

function isShortcut({ event, outcome }: typeof SHORTCUTS[number]) {
  return filters.value.event === event && filters.value.outcome === outcome
}

function toggleShortcut(shortcut: typeof SHORTCUTS[number]) {
  const { event, outcome } = isShortcut(shortcut) ? {} as Partial<typeof shortcut> : shortcut
  setQuery({ event, outcome })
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

const actorName = computed(() => {
  const username = log.value?.entries.find(entry => entry.actor?.['@id'] === filters.value.actor)?.actor?.username
  return username ? userWords(username) : 'one person'
})
const targetName = computed(() => {
  const shown = log.value?.entries.find(entry => entry.target?.['@id'] === filters.value.target)
  if (!shown) {
    return 'one item'
  }
  return entryTargetName(shown) ?? `one ${targetTypeWords(shown.target?.type).toLowerCase()}`
})

const countText = computed(() => {
  const total = log.value?.totalItems
  return typeof total === 'number' ? `${total} ${total === 1 ? 'event' : 'events'}` : undefined
})

async function onFilter(filter: SecurityLogNarrowing) {
  opened.value = undefined
  list.value?.focusList()
  if ('after' in filter) {
    custom.value = false
    await setQuery({ ...Object.fromEntries(FILTER_KEYS.map(key => [key, undefined])), ...filter })
  }
  else {
    await setQuery(filter)
  }
}
</script>

<template>
  <div data-testid="security-log">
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
          <CwaUiSelect
            v-model="event"
            label="Event"
            width="md"
            :options="eventOptions"
          />
          <CwaUiSegmented
            v-model="outcome"
            label="Result"
            :options="outcomeOptions"
          />
          <CwaUiSegmented
            v-model="period"
            label="Period"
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
            v-for="shortcut in SHORTCUTS"
            :key="shortcut.label"
            :label="shortcut.label"
            :model-value="isShortcut(shortcut)"
            data-testid="security-log-shortcut"
            @update:model-value="toggleShortcut(shortcut)"
          />
        </div>
        <div
          v-if="filters.actor || filters.target || betweenText"
          class="cwa:flex cwa:flex-wrap cwa:gap-2"
        >
          <CwaUiButton
            v-if="filters.actor"
            size="sm"
            :icon="XMarkIcon"
            :label="`Events by ${actorName}`"
            :aria-label="`Stop showing only events by ${actorName}`"
            data-testid="security-log-clear-actor"
            @click="setQuery({ actor: undefined })"
          />
          <CwaUiButton
            v-if="filters.target"
            size="sm"
            :icon="XMarkIcon"
            :label="`Events about ${targetName}`"
            :aria-label="`Stop showing only events about ${targetName}`"
            truncate
            data-testid="security-log-clear-target"
            @click="setQuery({ target: undefined })"
          />
          <CwaUiButton
            v-if="betweenText"
            size="sm"
            :icon="XMarkIcon"
            :label="betweenText"
            :aria-label="`Stop showing only ${betweenText}`"
            data-testid="security-log-clear-between"
            @click="setQuery(NO_DATES)"
          />
        </div>
        <div class="cwa:flex cwa:flex-wrap cwa:items-end cwa:justify-between cwa:gap-3">
          <p
            class="cwa:m-0 cwa:text-helper cwa:tabular-nums cwa:text-fg-muted"
            data-testid="security-log-count"
          >
            {{ countText }}
          </p>
          <CwaUiSegmented
            v-model="view"
            label="View"
            label-hidden
            :options="viewOptions"
          />
        </div>
      </div>
      <div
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
