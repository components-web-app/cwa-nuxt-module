<template>
  <CwaUiDialog
    v-if="localResourceData || isLoading || loadFailed"
    placement="right"
    :title="dialogTitle"
    :tabs="tabs"
    :form="form"
    :loading="isLoading"
    :load-failed="loadFailed"
    noun="user"
    :create-noun="isAdding ? 'user' : undefined"
    data-testid="user-dialog"
    @close="$emit('close')"
    @retry="loadResource()"
    @save="save()"
  >
    <template #details>
      <CwaUiFormSection>
        <CwaUiInput
          field="username"
          label="Username"
          autocomplete="off"
        />
        <CwaUiToggle
          field="enabled"
          label="User enabled"
          info="A disabled user can't sign in."
          :disabled="isSelf"
          disabled-reason="You can't disable your own account."
        />
      </CwaUiFormSection>
      <CwaUiFormSection title="Email">
        <CwaUiInput
          :model="emailModel"
          label="Email"
          type="email"
          width="full"
          autocomplete="off"
        />
        <CwaReveal :when="isChangingEmail">
          <CwaUiInput
            :model="oldPasswordModel"
            label="Your current password"
            info="Changing the email needs your own password."
            type="password"
            autocomplete="current-password"
          />
        </CwaReveal>
        <CwaUiAlert
          v-if="resource?.newEmailAddress"
          tone="info"
          :title="`Waiting for ${resource.newEmailAddress} to be confirmed`"
          data-testid="user-pending-email"
        >
          <p class="cwa:m-0">
            The email stays {{ resource.emailAddress }} until the link sent to the new address is opened.
          </p>
          <template #actions>
            <CwaUiButton
              :label="resendLabel"
              :loading="requestingEmail"
              :disabled="retryIn > 0"
              :disabled-reason="retryIn > 0 ? resendWait : undefined"
              data-resend-email
              @click="resendVerifyEmail(resource.username, 'new')"
            />
            <CwaUiButton
              tone="danger"
              label="Cancel change"
              :loading="cancellingEmailChange"
              data-cancel-email-change
              @click="cancelEmailChange"
            />
          </template>
        </CwaUiAlert>
        <CwaUiAlert
          v-else-if="!isAdding && resource?.emailAddressVerified === false"
          tone="warning"
          title="Email not verified"
          data-testid="user-unverified-email"
        >
          <template #actions>
            <CwaUiButton
              :label="resendLabel"
              :loading="requestingEmail"
              :disabled="retryIn > 0"
              :disabled-reason="retryIn > 0 ? resendWait : undefined"
              data-resend-email
              @click="resendVerifyEmail(resource!.username, 'current')"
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
      <CwaUiFormSection title="Access">
        <CwaUiSelect
          :model="roleModel"
          label="Role"
          :options="roleOptions"
          :disabled="isSelf"
          disabled-reason="You can't change your own role."
        />
        <CwaUiToggle
          v-for="extensionRole in extensionRoleToggles"
          :key="extensionRole.role"
          :label="extensionRole.label"
          :model-value="extensionRole.on"
          :disabled="!!extensionRole.disabledReason"
          :disabled-reason="extensionRole.disabledReason"
          @update:model-value="setExtensionRole(extensionRole.role, !!$event)"
        />
        <CwaUiToggle
          v-if="!isAdding && resource && 'ssoOnly' in resource"
          field="ssoOnly"
          label="Sign in with linked accounts only"
          info="Their password is deleted, so they can sign in only with an account they've linked in My profile. Turning it off later needs a password reset."
          :description="linkedProviders"
          :disabled="!!ssoOnlyBlocked"
          :disabled-reason="ssoOnlyBlocked"
          data-testid="user-sso-only"
        />
      </CwaUiFormSection>
      <CwaUiFormSection
        v-if="!isAdding && resource && 'twoFactorEnabled' in resource"
        title="Two-factor sign-in"
        data-testid="user-two-factor"
      >
        <p
          class="cwa:m-0 cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-2 cwa:text-control"
          data-testid="user-two-factor-state"
        >
          <CwaUiBadge :tone="resource.twoFactorEnabled ? 'success' : undefined">
            {{ resource.twoFactorEnabled ? 'On' : 'Off' }}
          </CwaUiBadge>
          <span
            v-if="resource.twoFactorEnabled && twoFactorMethodNames"
            class="cwa:text-fg-secondary"
          >{{ twoFactorMethodNames }}</span>
        </p>
        <div>
          <CwaUiButton
            tone="danger"
            label="Reset two-factor sign-in"
            :loading="resettingTwoFactor"
            :disabled="isSelf || !resource.twoFactorEnabled"
            :disabled-reason="isSelf ? 'Manage your own two-factor sign-in in My profile.' : 'Two-factor sign-in is off for this user.'"
            data-testid="user-two-factor-reset"
            @click="resetUserTwoFactor"
          />
        </div>
      </CwaUiFormSection>
      <CwaUiFormSection
        v-if="!isAdding && resource && 'effectiveIdleTimeoutMinutes' in resource"
        title="Sessions"
        data-testid="user-sessions"
      >
        <CwaUiNumber
          field="idleTimeoutMinutes"
          label="Inactivity time"
          noun="minutes"
          :min="5"
          :max="1440"
          optional
          :info="idleInfo"
          data-testid="user-idle-timeout"
        />
        <div>
          <CwaUiButton
            tone="danger"
            label="Sign out everywhere"
            :loading="signingOutEverywhere"
            :disabled="isSelf"
            disabled-reason="Sign yourself out everywhere from My profile."
            data-testid="user-sign-out-everywhere"
            @click="signOutUserEverywhere"
          />
        </div>
      </CwaUiFormSection>
      <CwaUiFormSection
        v-if="isAdding"
        title="Password"
      >
        <CwaUiInput
          field="plainPassword"
          label="Password"
          type="password"
          revealable
          autocomplete="new-password"
          password-rules
        />
        <CwaUiInput
          field="repeatPassword"
          label="Repeat password"
          type="password"
          revealable
          autocomplete="new-password"
        />
      </CwaUiFormSection>
    </template>
    <template #password>
      <CwaUiFormSection
        description="Sets a new password for this user. Leave it empty to keep theirs."
      >
        <CwaUiInput
          field="plainPassword"
          label="New password"
          type="password"
          revealable
          autocomplete="new-password"
          password-rules
        />
        <CwaUiInput
          field="repeatPassword"
          label="Repeat password"
          type="password"
          revealable
          autocomplete="new-password"
        />
      </CwaUiFormSection>
    </template>
    <template #info>
      <CwaUiFormSection>
        <ResourceIdDetail
          :iri="localResourceData?.['@id']"
          data-testid="user-id"
        />
      </CwaUiFormSection>
      <CwaUiFormSection
        title="History"
        :columns="2"
      >
        <dl
          v-for="entry in history"
          :key="entry.label"
          class="cwa:m-0"
        >
          <dt class="cwa:text-label cwa:text-fg">
            {{ entry.label }}
          </dt>
          <dd class="cwa:m-0 cwa:mt-1.5 cwa:text-control cwa:text-fg-secondary">
            {{ entry.value }}
          </dd>
        </dl>
      </CwaUiFormSection>
      <CwaUiFormSection
        v-if="securityLogLink"
        title="Security log"
        description="Sign-ins, failed sign-ins and changes to this account, whoever made them."
        data-testid="user-security-log"
      >
        <div>
          <NuxtLink
            :to="securityLogLink"
            :class="linkButton"
            data-testid="user-security-log-link"
          >
            Open this user's security log
          </NuxtLink>
        </div>
      </CwaUiFormSection>
      <PersonalDataDownload
        v-if="resource?.['@id'] && $cwa.auth.hasRole('ROLE_USER_ADMIN')"
        :user="{ iri: resource['@id'], name: username || 'this user' }"
        :disabled-reason="isSelf ? 'Download your own data in My profile.' : undefined"
      />
      <CwaUiFormSection
        title="Delete this user"
        description="They can no longer sign in, and their account is removed. Their entries in the security log and change history stay, without their name."
        data-testid="user-delete-section"
      >
        <div>
          <CwaUiButton
            tone="danger"
            label="Delete user"
            :loading="isUpdating"
            :disabled="isSelf"
            disabled-reason="You can't delete your own account."
            data-testid="user-delete"
            @click="handleDeleteClick"
          />
        </div>
      </CwaUiFormSection>
      <AccountErasure
        v-if="resource?.['@id'] && $cwa.auth.hasRole('ROLE_USER_ADMIN')"
        :user="{ iri: resource['@id'], name: username || 'this user', email: (resource.emailAddress as string | undefined) || undefined }"
        :disabled-reason="isSelf ? 'Delete your own account in My profile.' : undefined"
        @forgotten="forgotten"
      />
    </template>
  </CwaUiDialog>
</template>

<script setup lang="ts">
import ResourceIdDetail from '#cwa/templates/components/core/admin/ResourceIdDetail.vue'
import PersonalDataDownload from '#cwa/templates/components/core/admin/PersonalDataDownload.vue'
import AccountErasure from '#cwa/templates/components/core/admin/AccountErasure.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useItemPage } from '#cwa-layer/_composables/useItemPage'
import { useCwaResendVerifyEmail } from '#cwa/composables/useCwaResendVerifyEmail'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import { formatCountdown } from '#cwa/api/retry-after'
import { useSsoStepUp } from '#cwa/composables/sso-step-up'
import { needsSsoReauthentication, readSsoProviders } from '#cwa/api/sso'
import { definePageMeta } from '#imports'
// @ts-ignore
import { extensionAdminRoles as builtExtensionAdminRoles } from '#build/cwa-extension-areas'
import { rolesForLevel, userRoleLevel, userRoleLevels } from '#cwa/admin/user-roles'
import type { UserRoleLevel } from '#cwa/admin/user-roles'
import CwaUiDialog from '#cwa/templates/components/ui/Dialog.vue'
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import CwaUiInput from '#cwa/templates/components/ui/Input.vue'
import CwaUiToggle from '#cwa/templates/components/ui/Toggle.vue'
import CwaReveal from '#cwa/templates/components/core/ui/Reveal.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import CwaUiNumber from '#cwa/templates/components/ui/Number.vue'
import { idleMinutesLabel, signOutEverywhereRefusal, signUserOutEverywhere } from '#cwa/api/sessions'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import type { CwaConfirmFactor, CwaConfirmRefused } from '#cwa/composables/cwa-confirm'
import { resetTwoFactor, stepUpPassword, stepUpRefusal, TWO_FACTOR_CODE, twoFactorRefusal } from '#cwa/api/two-factor'
import StateGlyph from '#cwa/templates/components/core/ui/StateGlyph.vue'
import type { MenuEntry } from '#cwa/templates/components/core/ui/menu-entries'
import type { DialogTab } from '#cwa/templates/components/core/ui/dialog-form'
import { buttonLooks } from '#cwa/templates/components/ui/kit-looks'
import type { RouteLocationRaw } from 'vue-router'
import type { ResourceModelField } from '#cwa/resources/model-editors'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'

definePageMeta({
  name: '_cwa-users-user-iri',
})

const emit = defineEmits<{
  close: []
  reload: []
}>()

const $cwa = useCwa()
const confirm = useCwaConfirm()
const ssoStepUp = useSsoStepUp()
onMounted(ssoStepUp.showLanding)
const toast = useCwaToast()

const IDLE: CwaFieldState = { status: 'idle', waiting: false, slow: false }

const { isAdding, isLoading, loadFailed, loadResource, isUpdating, localResourceData, formatDate, deleteResource, saveResource, lastFailure, resource, form } = useItemPage({
  createEndpoint: '/users',
  emit,
  resourceType: 'User',
  defaultResource: {
    enabled: true,
    roles: ['ROLE_USER'],
  },
  excludeFields: ['repeatPassword'],
  savedTitle: () => 'User saved',
  validate: (data) => {
    if (data?.plainPassword && data.plainPassword !== data.repeatPassword) {
      return { repeatPassword: 'The passwords don\'t match.' }
    }
    return undefined
  },
  dismissStoredErrors: true,
})

const isSelf = computed(() => !isAdding.value && !!$cwa.auth.user?.['@id'] && $cwa.auth.user['@id'] === localResourceData.value?.['@id'])

const emailField = computed(() => isAdding.value ? 'emailAddress' : 'newEmailAddress')

const emailModel = {
  ...form.model<string>('newEmailAddress'),
  get field() {
    return emailField.value
  },
  state: computed(() => form.model<string>(emailField.value).state?.value),
  model: computed({
    get: () => localResourceData.value?.newEmailAddress || localResourceData.value?.emailAddress,
    set: (value: string | null | undefined) => {
      const local = localResourceData.value
      if (local) {
        local[emailField.value] = value
      }
    },
  }),
} as unknown as ResourceModelField<string>

const isChangingEmail = computed(() => {
  const newEmailAddress = localResourceData.value?.newEmailAddress
  return !isAdding.value && !!newEmailAddress && newEmailAddress !== resource.value?.newEmailAddress
})

const oldPassword = ref<string>()
const rejectedPassword = ref<string>()

watch(() => form.fieldErrors.oldPassword, (error) => {
  rejectedPassword.value = error ? (oldPassword.value ?? '') : undefined
})

watch(isChangingEmail, (changing) => {
  if (!changing) {
    oldPassword.value = undefined
  }
})

const oldPasswordModel = {
  ...form.model<string>('oldPassword'),
  model: oldPassword,
  state: computed<CwaFieldState>(() => {
    const message = form.fieldErrors.oldPassword
    if (!message || rejectedPassword.value !== (oldPassword.value ?? '')) {
      return IDLE
    }
    return { status: 'error', waiting: false, slow: false, error: { kind: 'violation', message } }
  }),
} as unknown as ResourceModelField<string>

function withoutCodeError() {
  if (TWO_FACTOR_CODE in form.fieldErrors) {
    const { [TWO_FACTOR_CODE]: _, ...shown } = form.fieldErrors
    form.fieldErrors = shown
  }
}

function emailRefusal(codeSent: boolean) {
  const refusal = lastFailure.value ? stepUpRefusal(lastFailure.value, codeSent ? 'code' : 'password') : undefined
  if (!refusal?.twoFactor) {
    return undefined
  }
  form.formError = undefined
  return refusal
}

async function stepUpEmail(password: string, asked: CwaConfirmRefused) {
  let saved: Awaited<ReturnType<typeof saveResource>>
  await confirm({
    title: 'Confirm it\'s you',
    description: `Changing ${username.value || 'this user'}'s email needs your second factor too.`,
    keep: 'Cancel',
    go: 'Save',
    tone: 'accent',
    password: stepUpPassword($cwa, {
      given: password,
      error: asked,
      submit: async (_given, code?: CwaConfirmFactor) => {
        saved = await saveResource(false, { oldPassword: password, [TWO_FACTOR_CODE]: code })
        return saved ? undefined : emailRefusal(!!code)
      },
    }),
  })
  return saved
}

const ssoProviderIds = computed(() => Array.isArray(resource.value?.ssoProviders) ? (resource.value.ssoProviders as unknown[]).filter((id): id is string => typeof id === 'string') : undefined)
const ssoLabels = ref<Record<string, string>>()
watch(() => !!ssoProviderIds.value?.length, async (linked) => {
  if (!linked || ssoLabels.value) {
    return
  }
  try {
    ssoLabels.value = Object.fromEntries((await readSsoProviders($cwa)).map(provider => [provider.id, provider.name]))
  }
  catch {
    ssoLabels.value = {}
  }
}, { immediate: true })
const linkedProviders = computed(() => {
  if (!ssoProviderIds.value) {
    return undefined
  }
  if (!ssoProviderIds.value.length) {
    return 'No linked accounts'
  }
  return ssoLabels.value ? `Linked: ${ssoProviderIds.value.map(id => ssoLabels.value![id] ?? id).join(', ')}` : undefined
})
const ssoOnlyBlocked = computed(() => {
  if (isSelf.value) {
    return 'You can\'t change this for your own account.'
  }
  if (ssoProviderIds.value?.length === 0 && resource.value?.ssoOnly !== true) {
    return 'They have no linked account yet. They can link one in My profile.'
  }
  return undefined
})

async function confirmSsoOnly() {
  if (localResourceData.value?.ssoOnly !== true || resource.value?.ssoOnly === true) {
    return true
  }
  const name = username.value || 'this user'
  return confirm({
    title: `Let “${name}” sign in with linked accounts only?`,
    lines: [
      { text: 'They are signed out everywhere, and their password is deleted.', emphasis: 'strong' },
      { text: 'They can then sign in only with an account they have linked. Turning this off later doesn\'t bring the password back: they have to reset it.' },
    ],
    keep: 'Cancel',
    go: 'Save and sign them out',
    tone: 'danger',
  })
}

async function save() {
  if (!await confirmSsoOnly()) {
    return undefined
  }
  const password = isChangingEmail.value ? oldPassword.value : undefined
  let savedResource = await saveResource(false, password ? { oldPassword: password, [TWO_FACTOR_CODE]: undefined } : undefined)
  const asked = !savedResource && password ? emailRefusal(false) : undefined
  if (password && asked) {
    savedResource = await stepUpEmail(password, asked)
  }
  withoutCodeError()
  if (savedResource) {
    oldPassword.value = undefined
    if (localResourceData.value && !isAdding.value) {
      delete localResourceData.value.repeatPassword
    }
  }
  return savedResource
}

const extensionAdminRoles = builtExtensionAdminRoles as { role: string, label: string }[]

const cannotGrant = 'You can\'t grant a role you don\'t have.'
const canGrant = (roles: string[]) => roles.every(role => $cwa.auth.hasRole(role))

const roleOptions = computed<MenuEntry[]>(() => userRoleLevels.map(level => ({
  label: level.label,
  value: level.value,
  description: level.description,
  ...(canGrant(level.roles) ? {} : { disabled: true, disabledReason: cannotGrant }),
})))

const reachedRoles = computed<string[]>(() => Array.isArray(localResourceData.value?.roles) ? localResourceData.value.roles : [])
const currentLevel = computed(() => userRoleLevel(reachedRoles.value))
const chosenExtensionRoles = computed(() => currentLevel.value.reachesExtensionRoles ? [] : extensionAdminRoles.map(entry => entry.role).filter(role => reachedRoles.value.includes(role)))

function writeRoles(level: UserRoleLevel, extensionRoles: string[]) {
  if (localResourceData.value) {
    localResourceData.value.roles = rolesForLevel(level, extensionRoles)
  }
}

const roleModel = {
  ...form.model<string[]>('roles'),
  model: computed({
    get: () => currentLevel.value.value,
    set: (value: string | null | undefined) => {
      const level = userRoleLevels.find(entry => entry.value === value)
      if (level) {
        writeRoles(level, chosenExtensionRoles.value)
      }
    },
  }),
} as unknown as ResourceModelField<string>

const extensionRoleToggles = computed(() => extensionAdminRoles.map(({ role, label }) => ({
  role,
  label,
  on: currentLevel.value.reachesExtensionRoles || reachedRoles.value.includes(role),
  disabledReason: isSelf.value
    ? 'You can\'t change your own role.'
    : currentLevel.value.reachesExtensionRoles
      ? 'Admins have this role.'
      : canGrant([role]) ? undefined : cannotGrant,
})))

function setExtensionRole(role: string, on: boolean) {
  const others = chosenExtensionRoles.value.filter(entry => entry !== role)
  writeRoles(currentLevel.value, on ? [...others, role] : others)
}

const username = computed(() => (resource.value?.username as string | undefined) || '')

const dialogTitle = computed(() => isAdding.value ? 'New user' : (!localResourceData.value ? 'User' : (username.value || 'No username')))

const tabs = computed<DialogTab[]>(() => isAdding.value
  ? [{ label: 'Details', key: 'details' }]
  : [{ label: 'Details', key: 'details' }, { label: 'Password', key: 'password' }, { label: 'Info', key: 'info' }])

const linkButton = `cwa:inline-flex cwa:h-control cwa:items-center cwa:px-4 cwa:text-label cwa:no-underline cwa:transition-colors cwa:duration-(--cwa-duration-fast) ${buttonLooks.soft.accent.rest} ${buttonLooks.soft.accent.hover} cwa:outline-1 cwa:outline-transparent cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg`

const securityLogLink = computed<RouteLocationRaw | undefined>(() => {
  const iri = resource.value?.['@id'] as string | undefined
  return iri && $cwa.auth.hasRole('ROLE_USER_ADMIN')
    ? { name: '_cwa-settings', query: { target: iri }, hash: '#security' }
    : undefined
})

const history = computed(() => [
  { label: 'Created', value: localResourceData.value?.createdAt ? formatDate(localResourceData.value.createdAt) : '—' },
  { label: 'Updated', value: localResourceData.value?.updatedAt ? formatDate(localResourceData.value.updatedAt) : '—' },
])

async function handleDeleteClick() {
  const email = (resource.value?.emailAddress as string | undefined) || ''
  const confirmed = await confirm({
    title: `Delete “${username.value || email || dialogTitle.value}”?`,
    lines: [
      ...(form.unsavedFields.length ? [{ text: `Your ${form.unsavedFields.length} unsaved ${form.unsavedFields.length === 1 ? 'change is' : 'changes are'} discarded too.` }] : []),
      { text: 'This can\'t be undone.' },
    ],
    keep: 'Don\'t delete',
    go: 'Delete user',
    typed: email.trim() ? { noun: 'email', value: email } : undefined,
  })
  if (!confirmed) {
    return
  }
  return deleteResource(undefined, () => form.discard(), true)
}

function forgotten() {
  const iri = resource.value?.['@id']
  form.discard()
  if (iri) {
    $cwa.resourcesManager.removeResource({ resource: iri })
  }
  emit('reload')
  emit('close')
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

const twoFactorMethodLabels: Record<string, string> = { totp: 'Authenticator app', passkey: 'Passkeys', recovery: 'Recovery codes' }
const twoFactorMethodNames = computed(() => (Array.isArray(resource.value?.twoFactorMethods) ? resource.value.twoFactorMethods as string[] : []).map(method => twoFactorMethodLabels[method]).filter(Boolean).join(', '))
const resettingTwoFactor = ref(false)

const idleInfo = computed(() => {
  const minutes = resource.value?.defaultIdleTimeoutMinutes
  const siteDefault = minutes === null ? ' The site default for them is no limit.' : typeof minutes === 'number' ? ` The site default for them is ${idleMinutesLabel(minutes)}.` : ''
  return `After this many minutes without using the admin, they're asked to sign in again. From 5 to 1440 (a day). Leave it empty for the site default.${siteDefault}`
})
const signingOutEverywhere = ref(false)

async function signOutUserEverywhere() {
  const iri = resource.value?.['@id']
  if (!iri) {
    return
  }
  const name = username.value || 'this user'
  const confirmed = await confirm({
    title: `Sign “${name}” out everywhere?`,
    lines: [
      { text: 'This ends every session they have, on every device and browser, and they must sign in again.', emphasis: 'strong' },
      { text: 'Every assistant connected to their account is disconnected.' },
      { text: 'Changes they haven\'t saved yet are lost.' },
    ],
    keep: 'Cancel',
    go: 'Sign out everywhere',
    tone: 'danger',
  })
  if (!confirmed) {
    return
  }
  signingOutEverywhere.value = true
  try {
    await signUserOutEverywhere($cwa, iri)
    toast.show({ tone: 'success', title: `${name} is signed out everywhere` })
  }
  catch (error) {
    toast.show({ tone: 'error', title: `${name} wasn't signed out.`, description: signOutEverywhereRefusal(error) })
  }
  finally {
    signingOutEverywhere.value = false
  }
}

async function resetUserTwoFactor() {
  const iri = resource.value?.['@id']
  if (!iri) {
    return
  }
  const step = { button: 'Reset two-factor sign-in' }
  if ($cwa.auth.user?.twoFactorEnabled && !await ssoStepUp.ready(step)) {
    return
  }
  const name = username.value || 'this user'
  let failure: unknown
  let done = false
  const reset = async (proof?: { password: string, twoFactorCode?: CwaConfirmFactor }) => {
    resettingTwoFactor.value = true
    try {
      await resetTwoFactor($cwa, iri, proof)
      done = true
    }
    finally {
      resettingTwoFactor.value = false
    }
  }
  const confirmed = await confirm({
    title: `Reset two-factor sign-in for “${name}”?`,
    lines: [
      { text: 'Their authenticator app, passkeys and recovery codes stop working, and they are signed out everywhere.', emphasis: 'strong' },
      { text: 'Any assistants connected to their account are disconnected.' },
      { text: 'They get an email saying it was reset. They can set it up again in My profile, and must when they next sign in if their role requires it.' },
      { text: 'Do this only when you are sure who asked, such as someone who lost their phone.' },
    ],
    keep: 'Cancel',
    go: 'Reset two-factor sign-in',
    tone: 'danger',
    password: $cwa.auth.user?.twoFactorEnabled
      ? stepUpPassword($cwa, {
          submit: async (password, code) => {
            try {
              await reset({ password, ...(code === undefined ? {} : { twoFactorCode: code }) })
              return undefined
            }
            catch (error) {
              const refusal = stepUpRefusal(error, code ? 'code' : 'password')
              if (refusal) {
                return refusal
              }
              failure = error
              return undefined
            }
          },
        }, $cwa.auth.user)
      : undefined,
  })
  if (confirmed && !done && !failure) {
    try {
      await reset()
    }
    catch (error) {
      failure = error
    }
  }
  if (failure && needsSsoReauthentication(failure)) {
    await ssoStepUp.reauthenticate(step)
    return
  }
  if (failure) {
    toast.show({ tone: 'error', title: 'Two-factor sign-in wasn\'t reset.', description: twoFactorRefusal(failure).message })
    return
  }
  if (done) {
    toast.show({ tone: 'success', title: `Two-factor sign-in reset for ${name}` })
    await loadResource()
  }
}

const cancellingEmailChange = ref(false)

async function cancelEmailChange() {
  const iri = resource.value?.['@id']
  if (!iri) {
    return
  }
  cancellingEmailChange.value = true
  try {
    await $cwa.resourcesManager.updateResource({
      endpoint: iri,
      data: { newEmailAddress: null },
    })
  }
  finally {
    cancellingEmailChange.value = false
  }
}
</script>
