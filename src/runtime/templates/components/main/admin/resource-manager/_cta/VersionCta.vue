<!-- The bar's CTA while an earlier version is on the page: restore it, or go back to the current one. -->
<script lang="ts" setup>
import { computed, inject, watch } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { useComponentHistory } from '#cwa/admin/editing/component-history'
import { useVersionRestore } from '#cwa/admin/settings/version-restore'
import { barActionKey, focusWhenReady } from '#cwa/admin/editing/action-focus'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { useAnnounce } from '#cwa/templates/components/core/ui/announce'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'

const $cwa = useCwa()
const toast = useCwaToast()
const announce = useAnnounce()
const barAction = inject(barActionKey, undefined)
const history = useComponentHistory($cwa)
const viewing = computed(() => {
  const viewed = history.viewed.value
  return viewed && `Viewing the version from ${viewed.version === 'before' ? 'before ' : ''}${formatDateTime(viewed.entry.createdAt)}`
})

watch(viewing, text => text && announce(text), { immediate: true })

function returnFocus() {
  barAction && focusWhenReady(barAction)
}

const { refusal, refusalText, restoreReason, restoring, restore } = useVersionRestore($cwa, () => history.viewed.value!.entry, {
  version: () => history.viewed.value!.version,
  preview: history.preview,
  restored: async (result) => {
    await history.restored(result)
    returnFocus()
  },
  changed: () => {},
})

watch(refusalText, (text) => {
  text && toast.show({
    id: 'version-restore',
    tone: text.tone === 'danger' ? 'error' : text.tone,
    title: text.title,
    description: refusal.value?.kind === 'race' ? 'The page shows how this version compares now. Check it, then restore again.' : undefined,
  })
})

function backToCurrent() {
  history.leave()
  announce('Back to the current version')
  returnFocus()
}
</script>

<template>
  <span
    class="cwa:sr-only cwa:whitespace-nowrap cwa:text-label cwa:text-fg cwa:sm:not-sr-only cwa:sm:px-3"
    data-testid="version-viewing"
  >{{ viewing }}</span>
  <CwaUiButton
    label="Back to current"
    short-label="Back"
    size="sm"
    data-testid="version-back"
    @click="backToCurrent"
  />
  <CwaUiButton
    label="Restore"
    variant="solid"
    size="sm"
    :loading="restoring"
    :disabled="!!restoreReason"
    :disabled-reason="restoreReason"
    data-testid="version-restore"
    @click="restore"
  />
</template>
