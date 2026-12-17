<!-- Download my data, or a user admin's download of another user's data, as JSON. -->
<template>
  <CwaUiFormSection
    :title="user ? 'Their data' : 'Your data'"
    :description="user ? 'A JSON file of their account, sessions, sign-in security, assistants, security log and change history.' : 'A JSON file of your account, sessions, sign-in security, assistants, security log and change history.'"
    data-testid="personal-data"
  >
    <div>
      <CwaUiButton
        :label="label"
        :disabled="!!disabledReason"
        :disabled-reason="disabledReason"
        data-testid="personal-data-download"
        @click="download"
      />
    </div>
  </CwaUiFormSection>
</template>

<script setup lang="ts">
import CwaUiFormSection from '../../ui/FormSection.vue'
import CwaUiButton from '../../ui/Button.vue'
import { usePersonalDataDownload } from '#cwa/composables/internal/personal-data-download'

const { user, disabledReason, hash } = defineProps<{
  user?: { iri: string, name: string }
  disabledReason?: string
  hash?: string
}>()

const { label, download } = usePersonalDataDownload(() => ({ user, hash }))
</script>
