<!-- The manager bar's History tab: steps through a component's earlier versions, shown on the page as you go. -->
<script lang="ts" setup>
import { computed, defineAsyncComponent, inject, shallowRef, useId, watch } from 'vue'
import { useCwaResourceManagerTab } from '#cwa/composables/cwa-resource-manager-tab'
import { DEFAULT_TAB_ORDER } from '#cwa/admin/manager-tabs-resolver'
import { useComponentHistory } from '#cwa/admin/editing/component-history'
import type { HistoryNotice, HistoryUnavailable } from '#cwa/admin/editing/component-history'
import { readVersion } from '#cwa/api/reports/change-history'
import type { ChangeHistoryEntry, RestoreResult, VersionSide } from '#cwa/api/reports/change-history'
import { entryAuthor, entryByline, fieldLabel, KIND_WORDS } from '#cwa/admin/settings/change-history-values'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiItemStepper from '#cwa/templates/components/ui/ItemStepper.vue'
import CwaUiManagerTab from '#cwa/templates/components/ui/ManagerTab.vue'
import Spinner from '#cwa/templates/components/ui/Spinner.vue'
import { tabMetaOnlyKey } from '#cwa/templates/components/core/ui/field-keys'
import InfoPopover from '#cwa/templates/components/core/ui/InfoPopover.vue'

const ChangeHistoryEntryDialog = defineAsyncComponent(() => import('#cwa/templates/components/core/admin/ChangeHistoryEntry.vue'))

const { exposeMeta, $cwa } = useCwaResourceManagerTab({
  name: 'History',
  order: DEFAULT_TAB_ORDER,
})

defineExpose(exposeMeta)

const NOTICES: Record<HistoryNotice, string> = {
  'unsaved': 'Save or reset the field that isn’t saved first.',
  'schedule': 'Only the go-live date changed here, so there is nothing to show.',
  'failed': 'This version couldn’t be shown.',
  'no-before': 'There is no earlier version to show.',
}
const UNAVAILABLE: Record<HistoryUnavailable, string> = {
  off: 'The change history isn’t turned on for this site.',
  forbidden: 'Your account can’t see the change history.',
  failed: 'The history couldn’t be loaded.',
}

const toast = useCwaToast()
const history = useComponentHistory($cwa)
const { step, position, total, keptDays, loading, unavailable, notice, preview, viewed, timesCleared } = history
const infoId = useId()
const opened = shallowRef<ChangeHistoryEntry>()
const openedSide = shallowRef<VersionSide>('after')
const opening = shallowRef(false)

if (!inject(tabMetaOnlyKey, false)) {
  watch(timesCleared, () => {
    void history.open()
  }, { immediate: true })
}

const shownPosition = computed({
  get: () => total.value - position.value + 1,
  set: (at) => {
    void history.show(total.value - at + 1)
  },
})

const when = computed(() => {
  if (!step.value) {
    return
  }
  const date = formatDateTime(step.value.entry.createdAt)
  if (step.value.version === 'before') {
    return `Before ${date}`
  }
  return position.value === 1 ? `Current version, from ${date}` : date
})

const byline = computed(() => {
  if (!step.value || step.value.version === 'after') {
    return step.value && entryByline(step.value.entry)
  }
  const author = entryAuthor(step.value.entry)
  return `As it was before it was ${KIND_WORDS[step.value.entry.kind].toLowerCase()}${author ? ` by ${author}` : ''}`
})

const filesNote = computed(() => {
  const fields = viewed.value ? preview.value?.files?.fields ?? [] : []
  return fields.length ? `${fields.map(fieldLabel).join(' and ')}: the current ${fields.length > 1 ? 'files are' : 'file is'} shown. Earlier files aren’t kept.` : undefined
})

const info = computed(() => [
  'Each version is shown on the page as you step to it. Nothing changes until you press Restore.',
  keptDays.value ? `Versions are kept for about ${keptDays.value} days.` : undefined,
].filter(Boolean).join(' '))

async function openEntry() {
  if (!step.value || opening.value) {
    return
  }
  opening.value = true
  openedSide.value = step.value.version
  try {
    opened.value = await readVersion($cwa, step.value.entry)
  }
  catch {
    toast.show({ id: 'version-open', tone: 'error', title: 'What changed couldn’t be loaded. Check your connection, then try again.' })
  }
  finally {
    opening.value = false
  }
}

function onRestored(result: RestoreResult | undefined) {
  opened.value = undefined
  void history.restored(result)
}
</script>

<template>
  <CwaUiManagerTab>
    <template v-if="unavailable">
      <span
        class="cwa:whitespace-nowrap cwa:text-label cwa:text-fg-muted"
        data-testid="versions-unavailable"
      >{{ UNAVAILABLE[unavailable] }}</span>
      <CwaUiButton
        v-if="unavailable === 'failed'"
        label="Retry"
        size="sm"
        data-testid="versions-retry"
        @click="history.load"
      />
    </template>
    <template v-else>
      <CwaUiItemStepper
        v-model="shownPosition"
        :total="total"
        noun="version"
      />
      <template v-if="step">
        <span
          class="cwa:flex cwa:shrink-0 cwa:flex-col cwa:whitespace-nowrap cwa:text-label"
          data-testid="version-details"
        >
          <span class="cwa:text-fg">{{ when }}</span>
          <span class="cwa:text-fg-muted">{{ byline }}</span>
        </span>
        <CwaUiBadge
          v-if="step.published"
          tone="success"
          data-testid="version-published"
        >
          Published
        </CwaUiBadge>
        <CwaUiButton
          label="What changed"
          size="sm"
          :loading="opening"
          data-testid="version-changes"
          @click="openEntry"
        />
      </template>
      <span
        v-else-if="!loading"
        class="cwa:whitespace-nowrap cwa:text-label cwa:text-fg-muted"
        data-testid="versions-none"
      >No changes to this component have been kept.</span>
      <span
        v-if="loading"
        data-testid="versions-loading"
      >
        <Spinner />
        <span class="cwa:sr-only">Loading</span>
      </span>
      <InfoPopover
        label="History"
        :text="info"
        :text-id="infoId"
      />
      <span
        v-if="notice || filesNote"
        role="status"
        class="cwa:whitespace-nowrap cwa:text-label cwa:text-fg-secondary"
        data-testid="version-notice"
      >{{ notice ? NOTICES[notice] : filesNote }}</span>
    </template>
    <ChangeHistoryEntryDialog
      v-if="opened"
      :entry="opened"
      :version="openedSide"
      @close="opened = undefined"
      @restored="onRestored"
    />
  </CwaUiManagerTab>
</template>
