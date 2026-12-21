<!-- Delete my account, or a user admin's Forget this user: a typed confirm, then the step-up. -->
<template>
  <CwaUiFormSection
    :title="user ? 'Forget this user' : 'Delete my account'"
    :description="user ? 'Deletes their account, and removes their name and email wherever else the site recorded them, such as failed sign-ins and content. Use it when they ask to be forgotten.' : 'Deletes your account and signs you out everywhere. Your content edits stay, without your name.'"
    data-testid="account-erasure"
  >
    <div>
      <CwaUiButton
        tone="danger"
        :label="label"
        :loading="working"
        :disabled="!!disabledReason"
        :disabled-reason="disabledReason"
        data-testid="account-erasure-button"
        @click="erase"
      />
    </div>
  </CwaUiFormSection>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import CwaUiFormSection from '../../ui/FormSection.vue'
import CwaUiButton from '../../ui/Button.vue'
import { useNuxtApp } from '#app/nuxt'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { useStepUpAction } from '#cwa/composables/internal/step-up-action'
import { usePersonalDataDownload } from '#cwa/composables/internal/personal-data-download'
import { confirmChoice } from '#cwa/admin/dialogs/resource-confirm'
import { cantUndo } from '#cwa/admin/dialogs/cant-undo'
import { deleteOwnAccount, erasureRefusal, forgetUser } from '#cwa/api/auth/account-erasure'

const { user, disabledReason, hash } = defineProps<{
  user?: { iri: string, name: string, email?: string }
  disabledReason?: string
  hash?: string
}>()

const emit = defineEmits<{
  forgotten: []
}>()

const { vueApp } = useNuxtApp()
const $cwa = useCwa()
const toast = useCwaToast()
const stepUp = useStepUpAction()
const { download } = usePersonalDataDownload(() => ({ hash }))

const label = computed(() => user ? 'Forget this user' : 'Delete my account')
const go = computed(() => user ? label.value : 'Permanently delete my account')
const working = ref(false)

function ownConfirm() {
  const own = $cwa.auth.user
  const value = own?.emailAddress || own?.username || ''
  return confirmChoice(vueApp, {
    title: 'Delete your account?',
    lines: [
      { text: 'Your account is deleted, and you are signed out everywhere.', emphasis: 'strong' },
      { text: 'This deletes your sign-in details, sessions, two-factor sign-in, passkeys, linked accounts and assistant connections.' },
      { text: 'Your content edits stay. Your name is removed from the change history and the security log.' },
      { text: 'If you want a copy of your data, download it first.' },
      cantUndo(),
    ],
    keep: 'Cancel',
    extra: 'Download my data first',
    go: go.value,
    tone: 'danger',
    typed: value.trim() ? { noun: own?.emailAddress ? 'email' : 'username', value } : undefined,
  })
}

function forgetConfirm(target: NonNullable<typeof user>) {
  const value = target.email || target.name
  return confirmChoice(vueApp, {
    title: `Forget “${target.name}”?`,
    lines: [
      { text: 'Their account is deleted, and they are signed out everywhere.', emphasis: 'strong' },
      { text: 'Their name and email are removed from the security log, from the change history, and from any content field that holds exactly their name, email or user address.' },
      { text: 'The edits they made stay, without their name.' },
      cantUndo(),
    ],
    keep: 'Cancel',
    go: go.value,
    tone: 'danger',
    typed: value.trim() ? { noun: target.email ? 'email' : 'username', value } : undefined,
  })
}

async function erase() {
  if (working.value) {
    return
  }
  const choice = user ? await forgetConfirm(user) : await ownConfirm()
  if (choice === 'extra') {
    await download()
    return
  }
  if (choice !== 'go') {
    return
  }
  working.value = true
  let outcome
  try {
    outcome = await stepUp({
      step: { button: label.value, ...(hash ? { hash } : {}) },
      confirm: {
        title: 'Confirm it\'s you',
        description: user ? `To forget ${user.name}, confirm it's you.` : 'To delete your account, confirm it\'s you.',
        keep: 'Cancel',
        go: go.value,
        tone: 'danger',
      },
      send: proof => user ? forgetUser($cwa, proof, user.iri) : deleteOwnAccount($cwa, proof),
    })
  }
  finally {
    working.value = false
  }
  if (outcome.kind === 'failed') {
    toast.show({ tone: 'error', title: user ? `“${user.name}” wasn't forgotten.` : 'Your account wasn\'t deleted.', description: erasureRefusal(outcome.error, !!user) })
    return
  }
  if (outcome.kind !== 'done') {
    return
  }
  if (user) {
    toast.show({ tone: 'success', title: `“${user.name}” was forgotten` })
    emit('forgotten')
    return
  }
  toast.show({ tone: 'success', title: 'Your account was deleted' })
  await $cwa.auth.endSession()
}
</script>
