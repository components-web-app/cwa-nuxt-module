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
import { computed } from 'vue'
import CwaUiFormSection from '../../ui/FormSection.vue'
import CwaUiButton from '../../ui/Button.vue'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { useSsoStepUp } from '#cwa/composables/sso-step-up'
import { needsSsoReauthentication } from '#cwa/api/sso'
import { stepUpPassword, stepUpRefusal } from '#cwa/api/two-factor'
import { exportRefusal, requestPersonalDataExport, saveFile, truncatedMessage } from '#cwa/api/personal-data-export'
import type { PersonalDataExportFile } from '#cwa/api/personal-data-export'

const { user, disabledReason, hash } = defineProps<{
  user?: { iri: string, name: string }
  disabledReason?: string
  hash?: string
}>()

const $cwa = useCwa()
const confirm = useCwaConfirm()
const toast = useCwaToast()
const stepUp = useSsoStepUp()

const label = computed(() => user ? 'Download their data' : 'Download my data')
let busy = false

async function download() {
  if (busy) {
    return
  }
  const step = { button: label.value, ...(hash ? { hash } : {}) }
  if (!await stepUp.ready(step)) {
    return
  }
  let file: PersonalDataExportFile | undefined
  let failure: unknown
  busy = true
  try {
    await confirm({
      title: 'Confirm it\'s you',
      description: user ? `To download ${user.name}'s data, confirm it's you.` : 'To download your data, confirm it\'s you.',
      keep: 'Cancel',
      go: 'Download',
      tone: 'accent',
      password: stepUpPassword($cwa, {
        submit: async (password, twoFactorCode) => {
          try {
            file = await requestPersonalDataExport($cwa, { password, twoFactorCode }, user?.iri)
            return undefined
          }
          catch (error) {
            const refusal = stepUpRefusal(error, twoFactorCode ? 'code' : 'password')
            if (refusal) {
              return refusal
            }
            failure = error
            return undefined
          }
        },
      }, $cwa.auth.user),
    })
  }
  finally {
    busy = false
  }
  if (failure && needsSsoReauthentication(failure)) {
    await stepUp.reauthenticate(step)
    return
  }
  if (failure) {
    toast.show({ tone: 'error', title: user ? 'Their data wasn\'t downloaded.' : 'Your data wasn\'t downloaded.', description: exportRefusal(failure) })
    return
  }
  if (!file) {
    return
  }
  saveFile(file)
  if (file.truncated.length) {
    toast.show({ tone: 'warning', title: 'Some lists were cut short', description: truncatedMessage(file.truncated) })
  }
}
</script>
