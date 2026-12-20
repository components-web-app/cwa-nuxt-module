<!-- One change history entry's detail, with its changed fields and Restore. -->
<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'
import { computed, ref, shallowRef } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import CwaUiDialog from '#cwa/templates/components/ui/Dialog.vue'
import CwaUiSubView from '#cwa/templates/components/ui/SubView.vue'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import Spinner from '#cwa/templates/components/ui/Spinner.vue'
import CopyableText from './CopyableText.vue'
import ChangeHistoryValue from './ChangeHistoryValue.vue'
import { previewRestore, restoreRefusal, restoreVersion } from '#cwa/api/reports/change-history'
import type { ChangeHistoryEntry, RestoredField, RestorePreview, RestoreRefusal } from '#cwa/api/reports/change-history'
import { changedFields, entryAuthor, entryTitle, fieldLabel, KIND_WORDS } from '#cwa/admin/settings/change-history-values'
import { humanise, isDeletedUser } from '#cwa/admin/settings/log-words'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { useCwaResourceRoute } from '#cwa/composables/cwa-resource-route'

const { entry } = defineProps<{
  entry: ChangeHistoryEntry
}>()

const emit = defineEmits<{
  close: []
  restored: []
  changed: []
  filter: [filter: { user: string } | { resource: string }]
}>()

const $cwa = useCwa()
const confirm = useCwaConfirm()
const toast = useCwaToast()
const { getInternalResourceLink } = useCwaResourceRoute()

const REFUSALS: Record<RestoreRefusal['kind'], { tone: 'danger' | 'warning', title: string, final?: true }> = {
  'gone': { tone: 'danger', title: 'It no longer exists, so this version can\'t be restored.', final: true },
  'place-gone': { tone: 'danger', title: 'The component group this version puts it back in no longer exists, so it can\'t be restored.', final: true },
  'race': { tone: 'warning', title: 'Someone changed it while this version was being restored. Nothing was restored.' },
  'address-reused': { tone: 'danger', title: 'Another item now uses this address, so this version can\'t be restored.', final: true },
  'conflict': { tone: 'danger', title: 'This version wasn\'t restored.' },
  'not-restorable': { tone: 'danger', title: 'This change has no version to restore.', final: true },
  'refused': { tone: 'danger', title: 'This version wasn\'t restored.' },
  'unreachable': { tone: 'danger', title: 'This version wasn\'t restored. Check your connection, then try again.' },
}

const UNRESTORABLE: Record<NonNullable<RestoredField['reason']>, string> = {
  omitted: 'the old value was too large to keep in the history.',
  removed: 'this field no longer exists.',
  not_kept: 'earlier files aren\'t kept.',
}

function unrestorableText(reason: RestoredField['reason']) {
  return reason && UNRESTORABLE[reason] ? `Can't be restored: ${UNRESTORABLE[reason]}` : 'Can\'t be restored.'
}

const title = computed(() => entryTitle(entry))
const author = computed(() => entryAuthor(entry))
const fields = computed(() => changedFields(entry))
const isCreate = computed(() => entry.kind === 'create' || (entry.before === null && entry.after !== null))

const gone = ref(false)

const viewLink = computed<RouteLocationRaw | undefined>(() => {
  if (entry.kind === 'delete' || !entry.canRestore || gone.value) {
    return undefined
  }
  const type = getResourceTypeFromIri(entry.resource)
  if (type === CwaResourceTypes.PAGE || type === CwaResourceTypes.PAGE_DATA) {
    return getInternalResourceLink(entry.resource)
  }
  return type === CwaResourceTypes.LAYOUT ? { name: '_cwa-layouts-iri', params: { iri: entry.resource } } : undefined
})

const previewOpen = ref(false)
const preview = shallowRef<RestorePreview>()
const previewLoading = ref(false)
const previewFailed = ref(false)
const refusal = shallowRef<RestoreRefusal>()
const restoring = ref(false)

const previewFields = computed(() => Object.entries(preview.value?.changes ?? {}))
const restorable = computed(() => previewFields.value.filter(([, change]) => change.restorable !== false))
const refusalText = computed(() => {
  const kind = refusal.value?.kind
  if (kind === 'address-reused') {
    return { ...REFUSALS[kind], title: `Another ${humanise(entry.resourceType).toLowerCase()} now uses this address, so this version can't be restored.` }
  }
  return kind && REFUSALS[kind]
})

const restoreReason = computed(() => {
  if (refusalText.value?.final) {
    return 'This version can\'t be restored.'
  }
  if (previewLoading.value || !preview.value) {
    return 'Wait for what would change.'
  }
  return restorable.value.length ? undefined : 'Nothing would change.'
})

function refuse(error: unknown) {
  const read = restoreRefusal(error)
  refusal.value = read
  ;(read.kind === 'gone' || read.kind === 'address-reused') && (gone.value = true)
  ;['gone', 'place-gone', 'race', 'address-reused', 'conflict'].includes(read.kind) && emit('changed')
  return read
}

async function loadPreview() {
  previewLoading.value = true
  previewFailed.value = false
  try {
    preview.value = await previewRestore($cwa, entry)
  }
  catch (error) {
    preview.value = undefined
    const read = restoreRefusal(error)
    if (REFUSALS[read.kind].final || read.kind === 'conflict') {
      refuse(error)
    }
    else {
      previewFailed.value = true
    }
  }
  finally {
    previewLoading.value = false
  }
}

async function openPreview() {
  refusal.value = undefined
  previewOpen.value = true
  await loadPreview()
}

function resultText(result: RestorePreview['result']) {
  return result === 'live' ? 'Visitors see it straight away.' : 'It comes back as a draft. Visitors see it only once it is published.'
}

function filesLine(fields: string[]) {
  const labels = fields.map(fieldLabel)
  const named = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}` : labels[0]
  const keeps = labels.length > 1 ? 'keep their current files' : 'keeps its current file'
  return `Files aren't restored. ${named} ${keeps}. Upload earlier files again if you need them.`
}

async function restore() {
  const shown = preview.value
  if (!shown || restoring.value || restoreReason.value) {
    return
  }
  if (!await confirm({
    title: `Restore this version of “${title.value}”?`,
    lines: [
      { text: resultText(shown.result), emphasis: shown.result === 'live' ? 'strong' : undefined },
      ...(shown.files?.fields.length ? [{ text: filesLine(shown.files.fields), emphasis: 'strong' as const }] : []),
      { text: 'It becomes the newest version in the history, so you can restore another version afterwards.', emphasis: 'muted' },
    ],
    keep: 'Don\'t restore',
    go: 'Restore this version',
    tone: shown.result === 'live' ? 'danger' : 'accent',
  })) {
    return
  }
  restoring.value = true
  refusal.value = undefined
  try {
    const restored = await restoreVersion($cwa, entry)
    const result = restored?.result ?? shown.result
    toast.show({ tone: 'success', title: `“${title.value}” restored`, description: result === 'live' ? 'Visitors see it now.' : 'It is a draft now. Publish it to show it to visitors.' })
    emit('restored')
  }
  catch (error) {
    if (refuse(error).kind === 'race') {
      await loadPreview()
    }
  }
  finally {
    restoring.value = false
  }
}

const details = computed(() => [
  { label: 'Change', value: entry.changeCount > 1 ? `${KIND_WORDS[entry.kind]}, ${entry.changeCount} edits together` : KIND_WORDS[entry.kind] },
  { label: 'When', value: entry.changeCount > 1 && entry.modifiedAt !== entry.createdAt ? `${formatDateTime(entry.createdAt)} to ${formatDateTime(entry.modifiedAt)}` : formatDateTime(entry.createdAt) },
])
</script>

<template>
  <CwaUiDialog
    :title="title"
    placement="right"
    @close="emit('close')"
  >
    <CwaUiSubView
      :open="previewOpen"
      padded
      title="Restore this version?"
      back-label="This change"
      @back="previewOpen = false"
    >
      <template #main>
        <dl
          class="cwa:m-0 cwa:grid cwa:grid-cols-[auto_minmax(0,1fr)] cwa:gap-x-6 cwa:gap-y-stack cwa:text-control"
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
              The version of {{ formatDateTime(entry.restoredFrom.createdAt) }}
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
              v-if="entry.user?.['@id']"
              size="sm"
              variant="ghost"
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
                size="sm"
                variant="ghost"
                label="Only changes to this"
                data-testid="history-filter-resource"
                @click="emit('filter', { resource: entry.resource })"
              />
            </span>
          </dd>
        </dl>
        <h3 class="cwa:mt-section cwa:mb-stack cwa:text-section cwa:text-fg">
          What changed
        </h3>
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
            <h4 class="cwa:m-0 cwa:text-label cwa:text-fg">
              {{ fieldLabel(field) }}
            </h4>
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
      </template>
      <div data-testid="history-preview">
        <CwaUiAlert
          v-if="refusalText"
          :tone="refusalText.tone"
          :title="refusalText.title"
          class="cwa:mb-stack"
          data-testid="history-restore-refused"
        >
          <p
            v-if="refusal?.kind === 'race'"
            class="cwa:m-0"
          >
            Check what would change now, then restore again.
          </p>
          <p
            v-else-if="(refusal?.kind === 'refused' || refusal?.kind === 'conflict') && refusal.detail"
            class="cwa:m-0"
          >
            {{ refusal.detail }}
          </p>
        </CwaUiAlert>
        <div
          v-if="previewLoading"
          class="cwa:grid cwa:min-h-24 cwa:place-items-center"
          aria-busy="true"
          data-testid="history-preview-loading"
        >
          <Spinner size="md" />
          <span class="cwa:sr-only">Loading what would change</span>
        </div>
        <CwaUiAlert
          v-else-if="previewFailed"
          tone="danger"
          title="What restoring would change couldn't be loaded."
          data-testid="history-preview-failed"
        >
          <p class="cwa:m-0">
            Check your connection, then try again.
          </p>
          <template #actions>
            <CwaUiButton
              label="Retry"
              data-testid="history-preview-retry"
              @click="loadPreview"
            />
          </template>
        </CwaUiAlert>
        <template v-else-if="preview">
          <p
            class="cwa:m-0 cwa:text-control cwa:text-fg"
            data-testid="history-preview-result"
          >
            {{ preview.result === 'live' ? `This changes the live site. ${resultText(preview.result)}` : resultText(preview.result) }}
          </p>
          <p
            v-if="!restorable.length"
            class="cwa:m-0 cwa:mt-stack cwa:text-control cwa:text-fg-secondary"
            data-testid="history-preview-nothing"
          >
            It already matches this version, so restoring would change nothing.
          </p>
          <ul
            v-if="previewFields.length"
            class="cwa:m-0 cwa:mt-stack cwa:list-none cwa:p-0"
            data-testid="history-preview-changes"
          >
            <li
              v-for="[field, change] in previewFields"
              :key="field"
              data-testid="history-preview-change"
              :data-restorable="change.restorable === false ? 'false' : 'true'"
              class="cwa:border-t cwa:border-line cwa:py-3 cwa:text-control"
            >
              <h4 class="cwa:m-0 cwa:text-label cwa:text-fg">
                {{ fieldLabel(field) }}
              </h4>
              <p
                v-if="change.restorable === false"
                class="cwa:m-0 cwa:mt-1 cwa:text-fg-muted"
                data-testid="history-preview-unrestorable"
              >
                {{ unrestorableText(change.reason) }}
              </p>
              <div class="cwa:mt-1 cwa:grid cwa:grid-cols-1 cwa:gap-2 cwa:sm:grid-cols-2 cwa:sm:gap-6">
                <div class="cwa:min-w-0">
                  <span class="cwa:block cwa:text-helper cwa:text-fg-muted">Now</span>
                  <span class="cwa:block cwa:text-fg-secondary">
                    <ChangeHistoryValue
                      :value="change.now"
                      :noun="field === 'componentPositions' ? 'position' : 'item'"
                    />
                  </span>
                </div>
                <div
                  v-if="change.restorable !== false"
                  class="cwa:min-w-0"
                >
                  <span class="cwa:block cwa:text-helper cwa:text-fg-muted">Restored</span>
                  <span class="cwa:block cwa:text-fg">
                    <ChangeHistoryValue
                      :value="change.restored"
                      :noun="field === 'componentPositions' ? 'position' : 'item'"
                    />
                  </span>
                </div>
              </div>
            </li>
          </ul>
        </template>
      </div>
    </CwaUiSubView>
    <template
      v-if="entry.canRestore && (previewOpen || !gone)"
      #footer
    >
      <CwaUiButton
        v-if="!previewOpen"
        variant="solid"
        label="Restore this version"
        data-testid="history-open-restore"
        @click="openPreview"
      />
      <CwaUiButton
        v-else
        variant="solid"
        label="Restore"
        :aria-label="`Restore this version of ${title}`"
        :loading="restoring"
        :disabled="!!restoreReason"
        :disabled-reason="restoreReason"
        data-testid="history-restore"
        @click="restore"
      />
    </template>
  </CwaUiDialog>
</template>
