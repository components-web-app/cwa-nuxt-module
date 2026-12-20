<!-- What restoring a change history version would change, or why it was refused. -->
<script setup lang="ts">
import { computed } from 'vue'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import Spinner from '#cwa/templates/components/ui/Spinner.vue'
import ChangeHistoryValue from './ChangeHistoryValue.vue'
import type { RestoredField } from '#cwa/api/reports/change-history'
import { fieldLabel } from '#cwa/admin/settings/change-history-values'
import type { VersionRestore } from '#cwa/admin/settings/version-restore'

const { version, inline = false } = defineProps<{
  version: VersionRestore
  inline?: boolean
}>()

const UNRESTORABLE: Record<NonNullable<RestoredField['reason']>, string> = {
  omitted: 'the old value was too large to keep in the history.',
  removed: 'this field no longer exists.',
  not_kept: 'earlier files aren\'t kept.',
}

function unrestorableText(reason: RestoredField['reason']) {
  return reason && UNRESTORABLE[reason] ? `Can't be restored: ${UNRESTORABLE[reason]}` : 'Can\'t be restored.'
}

const { preview, previewLoading, previewFailed, refusal, refusalText, restorable, loadPreview, resultText } = version
const previewFields = computed(() => Object.entries(preview.value?.changes ?? {}))
</script>

<template>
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
        {{ previewFields.length ? 'Nothing else differs, so restoring would change nothing.' : 'It already matches this version, so restoring would change nothing.' }}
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
          <component
            :is="inline ? 'h3' : 'h4'"
            class="cwa:m-0 cwa:text-label cwa:text-fg"
          >
            {{ fieldLabel(field) }}
          </component>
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
</template>
