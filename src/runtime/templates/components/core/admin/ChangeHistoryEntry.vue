<!-- One change history entry's detail in a slide-over, with its changed fields and Restore. -->
<script setup lang="ts">
import { computed, ref } from 'vue'
import CwaUiDialog from '#cwa/templates/components/ui/Dialog.vue'
import CwaUiSubView from '#cwa/templates/components/ui/SubView.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import ChangeHistoryDetail from './ChangeHistoryDetail.vue'
import ChangeHistoryPreview from './ChangeHistoryPreview.vue'
import type { ChangeHistoryEntry, RestoreResult, VersionSide } from '#cwa/api/reports/change-history'
import { entryTitle } from '#cwa/admin/settings/change-history-values'
import { useCwa } from '#cwa/composables/cwa'
import { useVersionRestore } from '#cwa/admin/settings/version-restore'

const { entry, version: side = 'after' } = defineProps<{
  entry: ChangeHistoryEntry
  version?: VersionSide
}>()

const emit = defineEmits<{
  close: []
  restored: [result: RestoreResult | undefined]
  changed: []
}>()

const $cwa = useCwa()
const title = computed(() => entryTitle(entry))
const version = useVersionRestore($cwa, () => entry, {
  version: () => side,
  restored: result => emit('restored', result),
  changed: () => emit('changed'),
})
const { gone, restoreReason, restoring, loadPreview, restore } = version
const previewOpen = ref(false)

async function openPreview() {
  previewOpen.value = true
  await loadPreview()
}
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
      :title="side === 'before' ? 'Restore the version before this change?' : 'Restore this version?'"
      back-label="This change"
      @back="previewOpen = false"
    >
      <template #main>
        <ChangeHistoryDetail
          :entry="entry"
          :gone="gone"
        />
      </template>
      <ChangeHistoryPreview :version="version" />
    </CwaUiSubView>
    <template
      v-if="entry.canRestore && (previewOpen || !gone)"
      #footer
    >
      <CwaUiButton
        v-if="!previewOpen"
        variant="solid"
        :label="side === 'before' ? 'Restore the version before this change' : 'Restore this version'"
        data-testid="history-open-restore"
        @click="openPreview"
      />
      <CwaUiButton
        v-else
        variant="solid"
        label="Restore"
        :aria-label="side === 'before' ? `Restore ${title} as it was before this change` : `Restore this version of ${title}`"
        :loading="restoring"
        :disabled="!!restoreReason"
        :disabled-reason="restoreReason"
        data-testid="history-restore"
        @click="restore"
      />
    </template>
  </CwaUiDialog>
</template>
