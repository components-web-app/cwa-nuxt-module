<!-- An open History line's detail, with what restoring it would change shown below it before Restore. -->
<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'
import { nextTick, onBeforeUnmount, ref, useId, useTemplateRef, watch } from 'vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaReveal from '#cwa/templates/components/core/ui/Reveal.vue'
import { belongsToOpenControl } from '#cwa/templates/components/core/ui/escape-owner'
import ChangeHistoryDetail from './ChangeHistoryDetail.vue'
import type { ChangeHistoryNarrowing } from './ChangeHistoryDetail.vue'
import ChangeHistoryPreview from './ChangeHistoryPreview.vue'
import type { ChangeHistoryEntry } from '#cwa/api/reports/change-history'
import { entryTitle } from '#cwa/admin/settings/change-history-values'
import { useVersionRestore } from '#cwa/admin/settings/version-restore'
import { useCwa } from '#cwa/composables/cwa'

const { entry } = defineProps<{ entry: ChangeHistoryEntry }>()

const restoringNow = defineModel<boolean>('restoring')

const emit = defineEmits<{
  restored: []
  changed: []
  filter: [filter: ChangeHistoryNarrowing]
}>()

const version = useVersionRestore(useCwa(), () => entry, {
  restored: () => emit('restored'),
  changed: () => emit('changed'),
})
const { gone, restoreReason, restoring, loadPreview, restore } = version

const headingId = useId()
const root = useTemplateRef<HTMLElement>('root')
const heading = useTemplateRef<HTMLElement>('heading')
const opener = useTemplateRef<{ $el: HTMLElement }>('opener')
const previewOpen = ref(false)

watch(restoring, (now) => {
  restoringNow.value = now
}, { flush: 'sync' })
onBeforeUnmount(() => {
  restoringNow.value = false
})

async function openPreview() {
  previewOpen.value = true
  void loadPreview()
  await nextTick()
  heading.value?.focus({ preventScroll: true })
}

async function closePreview() {
  if (restoring.value) {
    return
  }
  previewOpen.value = false
  await nextTick()
  ;(opener.value?.$el ?? root.value)?.focus()
}

function onEscape(event: KeyboardEvent) {
  if (!previewOpen.value || event.defaultPrevented || belongsToOpenControl(event, root.value)) {
    return
  }
  event.preventDefault()
  closePreview()
}
</script>

<template>
  <div
    ref="root"
    tabindex="-1"
    data-testid="history-line"
    :class="focusRing"
    @keydown.esc="onEscape"
  >
    <ChangeHistoryDetail
      :entry="entry"
      :gone="gone"
      inline
      @filter="emit('filter', $event)"
    />
    <CwaUiButton
      v-if="entry.canRestore && !gone && !previewOpen"
      ref="opener"
      variant="solid"
      label="Restore this version"
      class="cwa:mt-stack"
      data-testid="history-open-restore"
      @click="openPreview"
    />
    <CwaReveal :when="previewOpen">
      <div
        role="group"
        :aria-labelledby="headingId"
        class="cwa:mt-section"
        data-testid="history-restore-panel"
      >
        <h2
          :id="headingId"
          ref="heading"
          tabindex="-1"
          class="cwa:mt-0 cwa:mb-stack cwa:text-section cwa:text-fg cwa:outline-1 cwa:outline-transparent"
        >
          Restore this version?
        </h2>
        <ChangeHistoryPreview
          :version="version"
          inline
        />
        <div class="cwa:mt-stack cwa:flex cwa:flex-wrap cwa:gap-3">
          <CwaUiButton
            variant="solid"
            label="Restore"
            :aria-label="`Restore this version of ${entryTitle(entry)}`"
            :loading="restoring"
            :disabled="!!restoreReason"
            :disabled-reason="restoreReason"
            data-testid="history-restore"
            @click="restore"
          />
          <CwaUiButton
            label="Cancel"
            :disabled="restoring"
            data-testid="history-restore-cancel"
            @click="closePreview"
          />
        </div>
      </div>
    </CwaReveal>
  </div>
</template>
