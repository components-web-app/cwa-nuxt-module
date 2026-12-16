<!-- My profile's choice of how long the admin waits idle before asking you to sign in again. -->
<script setup lang="ts">
import { computed, ref } from 'vue'
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import type { MenuEntry } from '#cwa/templates/components/core/ui/menu-entries'
import type { ResourceModelField } from '#cwa/resources/model-editors'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'
import type { CwaUser } from '#cwa/storage/stores/auth/state'
import { useCwa } from '#cwa/composables/public/cwa'
import { useCwaConfirm } from '#cwa/composables/public/cwa-confirm'
import { useCwaToast } from '#cwa/composables/public/cwa-toast'
import { writeOwnUser } from '#cwa/admin/account/own-user-write'
import { IDLE_TIMEOUT_CHOICES, idleMinutesLabel, signOutEverywhere, signOutEverywhereRefusal } from '#cwa/api/auth/sessions'
import { sessionLock } from '#cwa/admin/account/session-lock'
import { loginPath } from '#build/cwa-login-path'
import { navigateTo } from '#app/composables/router'

const MOST = 1440
const SITE_DEFAULT = 'default'

const account = defineModel<CwaUser>('account', { required: true })

const $cwa = useCwa()
const confirm = useCwaConfirm()
const toast = useCwaToast()

const offersInactivity = computed(() => 'effectiveIdleTimeoutMinutes' in account.value)
const siteDefault = computed<number | null | undefined>(() => {
  if ('defaultIdleTimeoutMinutes' in account.value) {
    return account.value.defaultIdleTimeoutMinutes ?? null
  }
  return account.value.idleTimeoutMinutes == null ? (account.value.effectiveIdleTimeoutMinutes ?? null) : undefined
})
const limit = computed<number | undefined>(() => siteDefault.value === undefined ? undefined : (siteDefault.value ?? MOST))

const chosen = computed(() => account.value.idleTimeoutMinutes ?? null)
const options = computed<MenuEntry[]>(() => {
  const most = limit.value ?? MOST
  const minutes = new Set(IDLE_TIMEOUT_CHOICES.filter(choice => choice <= most))
  chosen.value !== null && minutes.add(chosen.value)
  return [
    { label: siteDefault.value === null ? 'Site default: no time limit' : siteDefault.value ? `Site default (${idleMinutesLabel(siteDefault.value)})` : 'Site default', value: SITE_DEFAULT },
    ...[...minutes].sort((a, b) => a - b).map(each => ({ label: idleMinutesLabel(each), value: String(each) })),
  ]
})
const info = computed(() => {
  const base = 'After this long without using the admin, you\'re asked to sign in again. The page and changes not saved yet are kept.'
  if (limit.value === undefined) {
    return `${base} The site's limit for you isn't known here, so a longer time may be refused.`
  }
  return limit.value === MOST && siteDefault.value !== MOST ? base : `${base} You can choose up to ${idleMinutesLabel(limit.value)}.`
})

const saving = ref(false)
const refused = ref<string>()
const state = computed<CwaFieldState>(() => {
  if (saving.value) {
    return { status: 'saving', waiting: false, slow: false }
  }
  return refused.value ? { status: 'error', waiting: false, slow: false, error: { kind: 'violation', message: refused.value } } : { status: 'idle', waiting: false, slow: false }
})

async function saveInactivity(value: string | null | undefined) {
  const minutes = value && value !== SITE_DEFAULT ? Number(value) : null
  if (minutes === chosen.value) {
    return
  }
  saving.value = true
  refused.value = undefined
  const { user, fieldErrors, failure } = await writeOwnUser($cwa, { idleTimeoutMinutes: minutes }, ['idleTimeoutMinutes'])
  saving.value = false
  if (!user) {
    refused.value = fieldErrors.idleTimeoutMinutes
    refused.value || toast.show({ tone: 'error', title: 'Your inactivity time wasn\'t saved.', description: failure })
    return
  }
  account.value = { ...account.value, idleTimeoutMinutes: user.idleTimeoutMinutes ?? null, effectiveIdleTimeoutMinutes: user.effectiveIdleTimeoutMinutes ?? null }
  await $cwa.auth.refreshUser()
}

const inactivityModel = {
  model: computed({
    get: () => chosen.value === null ? SITE_DEFAULT : String(chosen.value),
    set: saveInactivity,
  }),
  state,
  retry: () => saveInactivity(chosen.value === null ? SITE_DEFAULT : String(chosen.value)),
  reset: () => {
    refused.value = undefined
  },
} as unknown as ResourceModelField<string>

const signingOut = ref(false)

async function confirmSignOutEverywhere() {
  const go = await confirm({
    title: 'Sign out everywhere?',
    lines: [
      { text: 'This ends every session you have, on every device and browser, this one included.', emphasis: 'strong' },
      { text: 'Every assistant connected to your account is disconnected, and has to be allowed again.' },
      { text: 'Changes not saved yet in your other tabs and windows are lost.' },
    ],
    keep: 'Cancel',
    go: 'Sign out everywhere',
    tone: 'danger',
  })
  if (!go) {
    return
  }
  signingOut.value = true
  try {
    await signOutEverywhere($cwa)
  }
  catch (error) {
    signingOut.value = false
    toast.show({ tone: 'error', title: 'You weren\'t signed out everywhere.', description: signOutEverywhereRefusal(error) })
    return
  }
  sessionLock($cwa).stop()
  await $cwa.auth.refreshUser()
  await navigateTo(loginPath, { replace: true })
}
</script>

<template>
  <CwaUiFormSection
    v-if="offersInactivity"
    title="Inactivity"
    data-testid="account-inactivity"
  >
    <CwaUiSelect
      :model="inactivityModel"
      label="Ask me to sign in again after"
      :options="options"
      :info="info"
      data-testid="account-inactivity-select"
    />
  </CwaUiFormSection>
  <CwaUiFormSection
    title="Sign out everywhere"
    description="Ends every session you have, this one included, and disconnects every assistant connected to your account."
    data-testid="account-sign-out-everywhere"
  >
    <div>
      <CwaUiButton
        tone="danger"
        label="Sign out everywhere"
        :loading="signingOut"
        data-testid="account-sign-out-everywhere-button"
        @click="confirmSignOutEverywhere"
      />
    </div>
  </CwaUiFormSection>
</template>
