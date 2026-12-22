<!-- What one change history version is and which fields it changed, in the version dialog and the History tab's open line. -->
<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CopyableText from './CopyableText.vue'
import ChangeHistoryValue from './ChangeHistoryValue.vue'
import type { ChangeHistoryEntry } from '#cwa/api/reports/change-history'
import { changedFields, entryAuthor, entryTitle, fieldLabel, KIND_WORDS, restoredFromText } from '#cwa/admin/settings/change-history-values'
import { humanise, isDeletedUser } from '#cwa/admin/settings/log-words'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import { useCwaResourceRoute } from '#cwa/composables/cwa-resource-route'

export type ChangeHistoryNarrowing = { user: string } | { resource: string }

const { entry, gone = false, inline = false } = defineProps<{
  entry: ChangeHistoryEntry
  gone?: boolean
  inline?: boolean
}>()

const emit = defineEmits<{ filter: [filter: ChangeHistoryNarrowing] }>()

const { getInternalResourceLink } = useCwaResourceRoute()

const title = computed(() => entryTitle(entry))
const author = computed(() => entryAuthor(entry))
const fields = computed(() => changedFields(entry))
const isCreate = computed(() => entry.kind === 'create' || (entry.before === null && entry.after !== null))

const viewLink = computed<RouteLocationRaw | undefined>(() => {
  if (entry.kind === 'delete' || !entry.canRestore || gone) {
    return undefined
  }
  const type = getResourceTypeFromIri(entry.resource)
  if (type === CwaResourceTypes.PAGE || type === CwaResourceTypes.PAGE_DATA) {
    return getInternalResourceLink(entry.resource)
  }
  return type === CwaResourceTypes.LAYOUT ? { name: '_cwa-layouts-iri', params: { iri: entry.resource } } : undefined
})

const details = computed(() => [
  { label: 'Change', value: entry.changeCount > 1 ? `${KIND_WORDS[entry.kind]}, ${entry.changeCount} edits together` : KIND_WORDS[entry.kind] },
  { label: 'When', value: entry.changeCount > 1 && entry.modifiedAt !== entry.createdAt ? `${formatDateTime(entry.createdAt)} to ${formatDateTime(entry.modifiedAt)}` : formatDateTime(entry.createdAt) },
])
</script>

<template>
  <div>
    <dl
      class="cwa:m-0 cwa:grid cwa:items-baseline cwa:grid-cols-[auto_minmax(0,1fr)] cwa:gap-x-6 cwa:gap-y-stack cwa:text-control"
      data-testid="history-entry-details"
    >
      <template
        v-for="item in details"
        :key="item.label"
      >
        <dt class="cwa:text-label cwa:text-fg">
          {{ item.label }}
        </dt>
        <dd class="cwa:m-0 cwa:text-fg-secondary">
          {{ item.value }}
        </dd>
      </template>
      <template v-if="entry.restoredFrom">
        <dt class="cwa:text-label cwa:text-fg">
          Restored from
        </dt>
        <dd
          class="cwa:m-0 cwa:text-fg-secondary"
          data-testid="history-entry-restored-from"
        >
          {{ entry.restoredFrom.version === 'before' ? 'The version from' : 'The version of' }} {{ restoredFromText(entry.restoredFrom) }}
        </dd>
      </template>
      <dt class="cwa:text-label cwa:text-fg">
        By
      </dt>
      <dd
        class="cwa:m-0 cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-2 cwa:text-fg-secondary"
        data-testid="history-entry-author"
      >
        <bdi class="cwa:wrap-anywhere">{{ isDeletedUser(entry.user?.username) && !entry.agent ? 'Deleted user' : author ?? 'Not recorded' }}</bdi>
        <CwaUiBadge
          v-if="entry.agent"
          tone="warning"
          data-testid="history-entry-assistant"
        >
          Assistant
        </CwaUiBadge>
        <CwaUiButton
          v-if="inline && entry.user?.['@id']"
          size="sm"
          :label="`Only changes by ${entry.user.username ?? 'them'}`"
          data-testid="history-filter-user"
          @click="emit('filter', { user: entry.user['@id'] })"
        />
      </dd>
      <dt class="cwa:text-label cwa:text-fg">
        {{ humanise(entry.resourceType) }}
      </dt>
      <dd
        class="cwa:m-0 cwa:flex cwa:min-w-0 cwa:flex-col cwa:items-start cwa:gap-1 cwa:text-fg-secondary"
        data-testid="history-entry-resource"
      >
        <bdi
          v-if="inline"
          class="cwa:text-fg cwa:wrap-anywhere"
          data-testid="history-entry-name"
        >{{ title }}</bdi>
        <CopyableText
          :text="entry.resource"
          class="cwa:min-w-0 cwa:font-mono cwa:text-helper cwa:wrap-anywhere"
        />
        <span class="cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-2">
          <NuxtLink
            v-if="viewLink"
            :to="viewLink"
            :class="[focusRing, 'cwa:text-label cwa:text-accent-fg cwa:underline cwa:underline-offset-2']"
            data-testid="history-entry-view"
          >View {{ title }}</NuxtLink>
          <CwaUiButton
            v-if="inline"
            size="sm"
            label="Only changes to this"
            data-testid="history-filter-resource"
            @click="emit('filter', { resource: entry.resource })"
          />
        </span>
      </dd>
    </dl>
    <component
      :is="inline ? 'h2' : 'h3'"
      class="cwa:mt-section cwa:mb-stack cwa:text-section cwa:text-fg"
    >
      What changed
    </component>
    <p
      v-if="entry.kind === 'delete'"
      class="cwa:m-0 cwa:text-control cwa:text-fg-secondary"
      data-testid="history-entry-deleted"
    >
      It was deleted. A deletion has no version to restore.
    </p>
    <p
      v-else-if="!fields.length"
      class="cwa:m-0 cwa:text-control cwa:text-fg-secondary"
      data-testid="history-entry-no-fields"
    >
      {{ entry.kind === 'restore' ? 'Nothing needed to change: it already matched that version.' : 'No field changes were recorded.' }}
    </p>
    <ul
      v-else
      class="cwa:m-0 cwa:list-none cwa:p-0"
      data-testid="history-entry-changes"
    >
      <li
        v-for="field in fields"
        :key="field"
        data-testid="history-entry-change"
        class="cwa:border-t cwa:border-line cwa:py-3 cwa:text-control"
      >
        <component
          :is="inline ? 'h3' : 'h4'"
          class="cwa:m-0 cwa:text-label cwa:text-fg"
        >
          {{ fieldLabel(field) }}
        </component>
        <div
          v-if="isCreate"
          class="cwa:mt-1 cwa:text-fg-secondary"
        >
          <ChangeHistoryValue
            :value="entry.after?.[field]"
            :noun="field === 'componentPositions' ? 'position' : 'item'"
          />
        </div>
        <div
          v-else
          class="cwa:mt-1 cwa:grid cwa:grid-cols-1 cwa:gap-2 cwa:sm:grid-cols-2 cwa:sm:gap-6"
        >
          <div class="cwa:min-w-0">
            <span class="cwa:block cwa:text-helper cwa:text-fg-muted">Before</span>
            <span class="cwa:block cwa:text-fg-secondary">
              <ChangeHistoryValue
                :value="entry.before?.[field]"
                :noun="field === 'componentPositions' ? 'position' : 'item'"
              />
            </span>
          </div>
          <div class="cwa:min-w-0">
            <span class="cwa:block cwa:text-helper cwa:text-fg-muted">After</span>
            <span class="cwa:block cwa:text-fg">
              <ChangeHistoryValue
                :value="entry.after?.[field]"
                :noun="field === 'componentPositions' ? 'position' : 'item'"
              />
            </span>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
