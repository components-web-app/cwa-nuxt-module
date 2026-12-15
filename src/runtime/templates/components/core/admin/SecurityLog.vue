<!-- Site settings' Security log: the filtered audit log and the entry it opens. -->
<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiItemList from '#cwa/templates/components/ui/ItemList.vue'
import type { ItemListItem } from '#cwa/templates/components/ui/ItemList.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaUiSegmented from '#cwa/templates/components/ui/Segmented.vue'
import CwaUiDayRangePicker from '#cwa/templates/components/ui/DayRangePicker.vue'
import Pagination from '#cwa/templates/components/core/ui/Pagination.vue'
import XMarkIcon from '#cwa/templates/components/ui/icon/XMarkIcon.vue'
import type { MenuEntry } from '#cwa/templates/components/core/ui/menu-entries'
import SecurityLogEntryDialog from './SecurityLogEntry.vue'
import { auditLogRefusal, isAuditEvent, isAuditOutcome, readAuditLog } from '#cwa/api/reports/audit-log'
import type { AuditLogEntry, AuditLogFilterName, AuditLogFilters } from '#cwa/api/reports/audit-log'
import { actedByAssistant, AUDIT_EVENT_GROUPS, entryResult, entrySummary, eventWords, targetName as entryTargetName, targetTypeWords, userWords } from '#cwa/admin/settings/audit-log-values'
import { queryValue, useQueryFilteredList } from '#cwa/admin/settings/query-filtered-list'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { useCwa } from '#cwa/composables/public/cwa'

const FILTER_KEYS = ['actor', 'event', 'outcome', 'target', 'from', 'to'] as const
const ALL = 'all'
const FILTER_NAMES: Record<AuditLogFilterName, string> = {
  actor: 'Person',
  event: 'Event',
  outcome: 'Result',
  target: 'Item',
  dates: 'Dates',
  page: 'Page',
}

const $cwa = useCwa()
const list = useTemplateRef<InstanceType<typeof CwaUiItemList>>('list')
const opened = shallowRef<AuditLogEntry>()

const { filters, filtered, setQuery, clearFilters, page, days, data: log, loading, failed, clearable, unavailable, load } = useQueryFilteredList({
  keys: FILTER_KEYS,
  filters: query => ({
    actor: queryValue(query, 'actor'),
    event: isAuditEvent(queryValue(query, 'event')) ? queryValue(query, 'event') : undefined,
    outcome: isAuditOutcome(queryValue(query, 'outcome')) ? queryValue(query, 'outcome') : undefined,
    target: queryValue(query, 'target'),
    from: queryValue(query, 'from'),
    to: queryValue(query, 'to'),
  }),
  read: (filters: AuditLogFilters) => readAuditLog($cwa, filters),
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

const entriesById = computed(() => new Map((log.value?.entries ?? []).map(entry => [entry.id, entry])))

const items = computed<ItemListItem[] | undefined>(() => log.value?.entries.map(entry => ({
  key: entry.id,
  title: eventWords(entry),
  sub: entrySummary(entry),
  end: formatDateTime(entry.createdAt),
  badge: actedByAssistant(entry) ? 'Assistant' : undefined,
  flag: entryResult(entry) === 'failure' ? 'Failed' : undefined,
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

function open(key: string) {
  opened.value = entriesById.value.get(key)
}

function close() {
  const key = opened.value?.id
  opened.value = undefined
  key && list.value?.focusItem(key)
}

async function onFilter(filter: { actor: string } | { target: string }) {
  opened.value = undefined
  await setQuery(filter)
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
          <CwaUiDayRangePicker
            v-model="days"
            label="Dates"
          />
        </div>
        <div
          v-if="filters.actor || filters.target"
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
        </div>
        <p
          v-if="countText"
          class="cwa:m-0 cwa:text-helper cwa:tabular-nums cwa:text-fg-muted"
          data-testid="security-log-count"
        >
          {{ countText }}
        </p>
      </div>
      <div
        :class="{ 'cwa:opacity-60 cwa:transition-opacity': (loading || failed) && log }"
        :aria-busy="loading ? 'true' : undefined"
      >
        <CwaUiItemList
          ref="list"
          label="Security events"
          :items="items"
          :empty="filtered ? 'No events match these filters.' : 'No security events yet. Sign-ins, account changes and setting changes show here.'"
          :failed="failed"
          @open="open"
          @retry="load"
        />
      </div>
      <CwaUiButton
        v-if="filtered && (clearable || (log && !log.entries.length))"
        class="cwa:mt-stack"
        label="Clear filters"
        data-testid="security-log-clear-filters"
        @click="clearFilters"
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
    <SecurityLogEntryDialog
      v-if="opened"
      :key="opened.id"
      :entry="opened"
      @close="close"
      @filter="onFilter"
    />
  </div>
</template>
