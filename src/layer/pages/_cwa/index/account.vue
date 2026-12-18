<!-- My profile: quick links and account settings. -->
<template>
  <ListHeading title="My profile" />
  <div
    class="cwa:mx-auto cwa:w-full cwa:max-w-6xl cwa:px-4 cwa:pb-16 cwa:sm:px-8"
    data-testid="account-page"
  >
    <div
      v-if="loading && !account"
      class="cwa:grid cwa:min-h-40 cwa:max-w-[48rem] cwa:place-items-center"
      aria-busy="true"
      data-testid="account-loading"
    >
      <Spinner size="md" />
      <span class="cwa:sr-only">Loading your account</span>
    </div>
    <CwaUiAlert
      v-else-if="loadFailed || !account"
      tone="danger"
      title="Your account couldn't be loaded."
      data-testid="account-load-error"
      class="cwa:max-w-[48rem]"
    >
      <p class="cwa:m-0">
        Check your connection, then try again.
      </p>
      <template #actions>
        <CwaUiButton
          label="Try again"
          data-testid="account-retry"
          @click="reload"
        />
      </template>
    </CwaUiAlert>
    <div
      v-else
      :class="hasTabs ? 'cwa:md:grid cwa:md:grid-cols-[11.25rem_minmax(0,48rem)] cwa:md:gap-9' : 'cwa:max-w-[48rem]'"
    >
      <TabStrip
        v-if="hasTabs"
        :id="tabsId"
        v-model="tab"
        :tabs="shownTabs"
        class="cwa:max-md:mb-section"
      />
      <div class="cwa:min-w-0">
        <div
          v-if="hasQuickLinks"
          v-show="tab === 'quick-links'"
          :id="`${tabsId}-quick-links-panel`"
          role="tabpanel"
          :aria-labelledby="`${tabsId}-quick-links`"
        >
          <p class="cwa:mt-0 cwa:mb-section-head cwa:text-helper cwa:text-fg-muted">
            Choose and order the quick links in your admin bar and menu. Only you see this choice.
          </p>
          <TopBarSettings
            :model-value="topBar"
            @update:model-value="saveTopBar"
          />
        </div>
        <div
          v-show="tab === 'account'"
          :id="`${tabsId}-account-panel`"
          :role="hasTabs ? 'tabpanel' : undefined"
          :aria-labelledby="hasTabs ? `${tabsId}-account` : undefined"
        >
          <CwaUiFormSection
            title="Email"
            :description="`Your email is ${account.emailAddress}.`"
          >
            <form
              class="cwa:grid cwa:grid-cols-1 cwa:gap-y-stack"
              data-testid="account-email-form"
              @submit.prevent="submitEmail"
            >
              <CwaUiInput
                v-model="newEmail"
                label="New email"
                type="email"
                width="full"
                autocomplete="email"
                :invalid="emailErrors.newEmailAddress"
              />
              <CwaReveal :when="!!newEmail && emailPasswordNeeded">
                <CwaUiInput
                  v-model="emailPassword"
                  label="Your current password"
                  info="Changing your email needs your password."
                  type="password"
                  autocomplete="current-password"
                  :invalid="emailPasswordError"
                />
              </CwaReveal>
              <div>
                <CwaUiButton
                  type="submit"
                  label="Change email"
                  :loading="submittingEmail && !cancelling"
                  :disabled="!newEmail || (emailPasswordNeeded && !emailPassword)"
                  :disabled-reason="!newEmail ? 'Enter the new email first.' : 'Enter your current password first.'"
                  data-testid="account-change-email"
                />
              </div>
            </form>
            <CwaUiAlert
              v-if="pending"
              tone="info"
              :title="`Waiting for ${pending} to be confirmed`"
              data-testid="account-pending-email"
            >
              <p class="cwa:m-0">
                Your email stays {{ account.emailAddress }} until the link sent to the new address is opened.
              </p>
              <template #actions>
                <CwaUiButton
                  :label="resendLabel"
                  :loading="requestingEmail"
                  :disabled="retryIn > 0"
                  :disabled-reason="retryIn > 0 ? resendWait : undefined"
                  data-resend-email
                  @click="resendVerifyEmail(account.username, 'new')"
                />
                <CwaUiButton
                  tone="danger"
                  label="Cancel change"
                  :loading="cancelling"
                  data-cancel-email-change
                  @click="cancelEmailChange"
                />
              </template>
            </CwaUiAlert>
            <CwaUiAlert
              v-else-if="account.emailAddressVerified === false"
              tone="warning"
              title="Email not verified"
              data-testid="account-unverified-email"
            >
              <template #actions>
                <CwaUiButton
                  :label="resendLabel"
                  :loading="requestingEmail"
                  :disabled="retryIn > 0"
                  :disabled-reason="retryIn > 0 ? resendWait : undefined"
                  data-resend-email
                  @click="resendVerifyEmail(account.username, 'current')"
                />
              </template>
            </CwaUiAlert>
            <p
              v-if="requestError"
              role="status"
              data-email-request-error
              class="cwa:m-0 cwa:flex cwa:items-start cwa:gap-1.5 cwa:text-helper cwa:text-danger-fg"
            >
              <StateGlyph
                kind="error"
                class="cwa:mt-0.5"
              />
              <span>{{ requestError }}</span>
            </p>
            <p
              v-else-if="requestSent"
              role="status"
              data-email-request-sent
              class="cwa:m-0 cwa:flex cwa:items-start cwa:gap-1.5 cwa:text-helper cwa:text-fg-muted"
            >
              <StateGlyph
                kind="saved"
                class="cwa:mt-0.5"
              />
              <span>Verification email sent.</span>
            </p>
          </CwaUiFormSection>
          <CwaUiFormSection title="Password">
            <form
              class="cwa:grid cwa:grid-cols-1 cwa:gap-y-stack"
              data-testid="account-password-form"
              @submit.prevent="submitPassword"
            >
              <CwaUiInput
                v-if="passwordNeeded"
                v-model="oldPassword"
                label="Current password"
                type="password"
                autocomplete="current-password"
                :invalid="oldPasswordError"
              />
              <CwaUiInput
                v-model="password"
                label="New password"
                type="password"
                revealable
                autocomplete="new-password"
                :invalid="passwordErrors.password"
                password-rules
              />
              <CwaUiInput
                v-model="repeatPassword"
                label="Repeat new password"
                type="password"
                revealable
                autocomplete="new-password"
                :invalid="passwordErrors.repeatPassword"
              />
              <div>
                <CwaUiButton
                  type="submit"
                  label="Change password"
                  :loading="submittingPassword"
                  :disabled="(passwordNeeded && !oldPassword) || !password || !repeatPassword"
                  :disabled-reason="passwordNeeded ? 'Fill in all three passwords first.' : 'Fill in both passwords first.'"
                  data-testid="account-change-password"
                />
              </div>
              <p
                v-if="saved"
                role="status"
                data-password-saved
                class="cwa:m-0 cwa:flex cwa:items-start cwa:gap-1.5 cwa:text-helper cwa:text-fg-muted"
              >
                <StateGlyph
                  kind="saved"
                  class="cwa:mt-0.5"
                />
                <span>Your password has been changed.</span>
              </p>
            </form>
          </CwaUiFormSection>
          <SessionSettings v-model:account="account" />
          <PersonalDataDownload hash="#account" />
          <AccountErasure
            v-if="account.canDeleteSelf !== false"
            hash="#account"
          />
        </div>
        <div
          v-show="tab === 'security'"
          :id="`${tabsId}-security-panel`"
          :role="hasTabs ? 'tabpanel' : undefined"
          :aria-labelledby="hasTabs ? `${tabsId}-security` : undefined"
        >
          <TwoFactorSettings v-model:available="hasSecurity" />
          <LinkedAccounts v-model:available="hasLinkedAccounts" />
        </div>
        <div
          v-if="$cwa.auth.hasRole('ROLE_CMS_ADMIN')"
          v-show="tab === 'assistants'"
          :id="`${tabsId}-assistants-panel`"
          role="tabpanel"
          :aria-labelledby="`${tabsId}-assistants`"
        >
          <AssistantConnections v-model:available="hasAssistants" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, provide, ref, useId, watch } from 'vue'
import type { Ref } from 'vue'
import ListHeading from '#cwa/templates/components/core/admin/ListHeading.vue'
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import CwaUiInput from '#cwa/templates/components/ui/Input.vue'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaReveal from '#cwa/templates/components/core/ui/Reveal.vue'
import TabStrip from '#cwa/templates/components/core/ui/TabStrip.vue'
import Spinner from '#cwa/templates/components/ui/Spinner.vue'
import StateGlyph from '#cwa/templates/components/core/ui/StateGlyph.vue'
import { formSurfaceKey, sectionHeadingKey } from '#cwa/templates/components/core/ui/field-keys'
import { useCwaAccount } from '#cwa/composables/cwa-account'
import { useCwaChangeEmail } from '#cwa/composables/cwa-change-email'
import { useCwaChangePassword } from '#cwa/composables/cwa-change-password'
import { useCwaResendVerifyEmail } from '#cwa/composables/cwa-resend-verify-email'
import { formatCountdown } from '#cwa/api/retry-after'
import { writeOwnUser } from '#cwa/admin/account/own-user-write'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import AssistantConnections from '#cwa/templates/components/core/admin/AssistantConnections.vue'
import SessionSettings from '#cwa/templates/components/core/admin/SessionSettings.vue'
import PersonalDataDownload from '#cwa/templates/components/core/admin/PersonalDataDownload.vue'
import AccountErasure from '#cwa/templates/components/core/admin/AccountErasure.vue'
import TopBarSettings from '#cwa/templates/components/core/admin/TopBarSettings.vue'
import TwoFactorSettings from '#cwa/templates/components/core/two-factor/TwoFactorSettings.vue'
import LinkedAccounts from '#cwa/templates/components/core/sso/LinkedAccounts.vue'
import { useSsoStepUp } from '#cwa/composables/internal/sso-step-up'
import type { DialogTab } from '#cwa/templates/components/core/ui/dialog-form'
import { useHashTab } from '#cwa-layer/_composables/useHashTab'
import { definePageMeta, useHead } from '#imports'

definePageMeta({
  name: '_cwa-account',
  pageTransition: false,
  hashIsTab: true,
})

useHead({
  title: 'My profile',
})

provide(formSurfaceKey, { unsaved: () => false, register: () => () => {} })
provide(sectionHeadingKey, 'h2')

const { account, loading, loadFailed, reload } = useCwaAccount()

const tabs: [DialogTab, ...DialogTab[]] = [
  { key: 'quick-links', label: 'Quick links' },
  { key: 'account', label: 'Account settings' },
  { key: 'security', label: 'Sign-in security' },
  { key: 'assistants', label: 'Assistants' },
]
const tabsId = useId()
const hashTab = useHashTab(tabs)
const hasQuickLinks = computed(() => !!account.value && 'adminPreferences' in account.value)
const hasAssistants = ref(false)
const hasSecurity = ref(false)
const hasLinkedAccounts = ref(false)
const shown: Record<string, () => boolean> = {
  'quick-links': () => hasQuickLinks.value,
  'account': () => true,
  'security': () => hasSecurity.value || hasLinkedAccounts.value,
  'assistants': () => hasAssistants.value,
}
const shownTabs = computed(() => tabs.filter(({ key }) => shown[key]!()))
const hasTabs = computed(() => shownTabs.value.length > 1)
const tab = computed({
  get: () => shownTabs.value.some(({ key }) => key === hashTab.value) ? hashTab.value : shownTabs.value[0]!.key,
  set: (key) => {
    hashTab.value = key
  },
})

const $cwa = useCwa()
const toast = useCwaToast()
const ssoStepUp = useSsoStepUp()

function savedTopBar() {
  const topBar = account.value?.adminPreferences?.topBar
  return Array.isArray(topBar) ? topBar as string[] : null
}

const topBar = ref<string[] | null>(null)
watch(account, () => {
  topBar.value = savedTopBar()
}, { immediate: true })

async function saveTopBar(next: string[] | null) {
  topBar.value = next
  const adminPreferences = next ? { ...account.value?.adminPreferences, topBar: next } : null
  const { user, failure } = await writeOwnUser($cwa, { adminPreferences }, ['adminPreferences'])
  if (!user) {
    topBar.value = savedTopBar()
    toast.show({ tone: 'error', title: 'Your quick links weren\'t saved.', description: failure })
    return
  }
  account.value = { ...account.value!, adminPreferences: user.adminPreferences }
  await $cwa.auth.refreshUser()
}

const {
  newEmail,
  oldPassword: emailPassword,
  passwordNeeded: emailPasswordNeeded,
  submit: submitEmail,
  cancel,
  pending,
  submitting: submittingEmail,
  fieldErrors: emailErrors,
} = useCwaChangeEmail()

onMounted(async () => {
  const landed = await ssoStepUp.showLanding()
  if (landed?.keep && !newEmail.value) {
    newEmail.value = landed.keep
  }
})

const {
  oldPassword,
  passwordNeeded,
  password,
  repeatPassword,
  submit: submitPassword,
  submitting: submittingPassword,
  fieldErrors: passwordErrors,
  saved,
} = useCwaChangePassword()

function rejectedWhileUnchanged(errors: Ref<Record<string, string>>, typed: Ref<string>) {
  const rejected = ref<string>()
  watch(errors, (next) => {
    rejected.value = next.oldPassword ? typed.value : undefined
  })
  return computed(() => rejected.value !== undefined && rejected.value === typed.value ? errors.value.oldPassword : undefined)
}

const emailPasswordError = rejectedWhileUnchanged(emailErrors, emailPassword)
const oldPasswordError = rejectedWhileUnchanged(passwordErrors, oldPassword)

const cancelling = ref(false)

async function cancelEmailChange() {
  cancelling.value = true
  try {
    await cancel()
  }
  finally {
    cancelling.value = false
  }
}

const {
  resendVerifyEmail,
  submitting: requestingEmail,
  error: requestError,
  success: requestSent,
  retryIn,
} = useCwaResendVerifyEmail()

const resendLabel = computed(() => retryIn.value > 0 ? `Resend verification email (${formatCountdown(retryIn.value)})` : 'Resend verification email')
const resendWait = computed(() => `You can send another in ${formatCountdown(retryIn.value)}.`)
</script>
