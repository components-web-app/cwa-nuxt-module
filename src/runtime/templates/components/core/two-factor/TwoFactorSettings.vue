<script setup lang="ts">
import { computed, nextTick, onMounted, provide, ref, shallowRef, useTemplateRef } from 'vue'
import type { Component } from 'vue'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import CwaUiInput from '#cwa/templates/components/ui/Input.vue'
import OrphanRow from '../admin/OrphanRow.vue'
import RecoveryCodes from './RecoveryCodes.vue'
import EnrolMethodChoice from './EnrolMethodChoice.vue'
import { createAnnouncer } from '#cwa/templates/components/core/ui/field-context'
import { moveFocus } from '#cwa/templates/components/core/ui/move-focus'
import { announceKey } from '#cwa/templates/components/core/ui/field-keys'
import {
  addTotp,
  confirmAddedTotp,
  confirmTotp,
  deletePasskey,
  disableTwoFactor,
  enrolOptions,
  passkeyCreationOptions,
  readTwoFactorStatus,
  regenerateRecoveryCodes,
  registerFirstPasskey,
  registerPasskey,
  startPasskeyEnrolment,
  startTotp,
  stepUpPassword,
  stepUpRefusal,
  twoFactorRefusal,
  LAST_FACTOR,
} from '#cwa/api/two-factor'
import type { TwoFactorEnrolMethod, TwoFactorPasskey, TwoFactorProof, TwoFactorStatus } from '#cwa/api/two-factor'
import { canUsePasskeys, createPasskey, PasskeyError } from '#cwa/api/passkeys'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import type { CwaConfirmLine, CwaConfirmOptions } from '#cwa/composables/cwa-confirm'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { useSsoStepUp } from '#cwa/composables/sso-step-up'
import type { SsoStepUp } from '#cwa/composables/sso-step-up'
import { needsSsoReauthentication } from '#cwa/api/sso'
import { formatDateTime, formatDay } from '#cwa/resources/date-time-input'

const totpSetup = shallowRef<Component>()

async function loadTotpSetup() {
  totpSetup.value ??= (await import('./TotpSetup.vue')).default
}

const available = defineModel<boolean>('available')

const $cwa = useCwa()
const confirm = useCwaConfirm()
const toast = useCwaToast()
const stepUp = useSsoStepUp()
const { message, announce } = createAnnouncer()
provide(announceKey, announce)

const status = shallowRef<TwoFactorStatus>()
const loadFailed = ref(false)
const offered = ref(true)
const otpauthUri = ref<string>()
const code = ref('')
const codeError = ref<string>()
const turningOn = ref(false)
const codes = ref<string[]>()
const busy = ref<string>()
const passkeyName = ref('')
const passkeyNameError = ref<string>()
const browserHasPasskeys = ref(false)
const site = ref('')
const choosing = ref(false)
const method = ref<TwoFactorEnrolMethod>('totp')
const adding = ref(false)
const root = useTemplateRef<HTMLElement>('root')
const newCodesSection = useTemplateRef<{ $el: HTMLElement }>('newCodesSection')

async function focusIn(selector: string) {
  await nextTick()
  root.value?.querySelector<HTMLElement>(selector)?.focus()
}

async function focusCodeField() {
  await loadTotpSetup()
  await focusIn('[data-testid="two-factor-setup-form"] input')
}

async function focusNewCodes() {
  await nextTick()
  const section = newCodesSection.value?.$el
  const headingId = section?.getAttribute('aria-labelledby')
  moveFocus(headingId ? section!.ownerDocument.getElementById(headingId) : undefined)
}

const focusTurnOn = () => focusIn('[data-testid="two-factor-turn-on"]')

const enrolMethods = computed(() => status.value ? enrolOptions(status.value, browserHasPasskeys.value) : [])
const lastFactor = computed(() => !!status.value?.enabled && !status.value.methods.includes('totp') && status.value.passkeys.length === 1)
const offersTotp = computed(() => !!status.value?.enabled && !status.value.methods.includes('totp') && status.value.enrolMethods.includes('totp'))

const methodNames: Record<string, string> = { totp: 'Authenticator app', passkey: 'Passkeys', recovery: 'Recovery codes' }
const onMethods = computed(() => status.value?.methods.map(method => methodNames[method]).filter(Boolean).join(', '))

async function load() {
  try {
    status.value = await readTwoFactorStatus($cwa)
    loadFailed.value = false
    available.value = true
  }
  catch (error) {
    loadFailed.value = true
    offered.value = !!status.value || !(error instanceof TypeError || [403, 404].includes((error as { statusCode?: number }).statusCode ?? 0))
    available.value = offered.value
  }
}

onMounted(() => {
  site.value = window.location.host
  browserHasPasskeys.value = canUsePasskeys()
  load()
})

async function changed(success: string) {
  await load()
  announce(success)
  toast.show({ tone: 'success', title: success })
  await $cwa.auth.refreshUser()
}

function failedToast(title: string, error: unknown) {
  toast.show({ tone: 'error', title, description: error instanceof PasskeyError ? error.message : twoFactorRefusal(error).message })
}

async function signInAgainFor(step: SsoStepUp, failure: unknown) {
  if (!failure || !needsSsoReauthentication(failure)) {
    return failure
  }
  await stepUp.reauthenticate(step)
  return undefined
}

async function withProof(button: SsoStepUp, options: Omit<CwaConfirmOptions, 'password'>, act: (proof: TwoFactorProof) => Promise<void>) {
  let failure: unknown
  let done = false
  const step = { ...button, hash: '#security' }
  if (!await stepUp.ready(step)) {
    return { done, failure }
  }
  await confirm({
    ...options,
    password: stepUpPassword($cwa, {
      twoFactor: { methods: status.value?.methods ?? [] },
      submit: async (password, factor) => {
        try {
          await act({ password, code: factor ?? '' })
          done = true
          return undefined
        }
        catch (error) {
          const refusal = stepUpRefusal(error, factor ? 'code' : 'password')
          if (refusal) {
            return refusal
          }
          failure = error
          return undefined
        }
      },
    }, $cwa.auth.user),
  })
  return { done, failure: await signInAgainFor(step, failure) }
}

function turnOn() {
  if (enrolMethods.value.length > 1) {
    method.value = enrolMethods.value[0]!
    choosing.value = true
    return focusIn('[data-testid="two-factor-method"] [role="radio"][aria-checked="true"]')
  }
  return turnOnWith(enrolMethods.value[0] ?? 'totp')
}

function cancelChoosing() {
  choosing.value = false
  return focusTurnOn()
}

async function chosen() {
  choosing.value = false
  await turnOnWith(method.value)
  if (!otpauthUri.value && !codes.value) {
    await focusTurnOn()
  }
}

async function turnOnWith(chosenMethod: TwoFactorEnrolMethod) {
  let failure: unknown
  let options: Record<string, unknown> | undefined
  const step = { button: 'Turn on', hash: '#security' }
  if (!await stepUp.ready(step)) {
    return
  }
  await confirm({
    title: 'Turn on two-factor sign-in',
    description: chosenMethod === 'passkey'
      ? 'After your password, you\'ll confirm it\'s you with a passkey each time you sign in. After you confirm, your browser asks you to create the passkey. Any connected assistants will be disconnected.'
      : 'After your password, you\'ll enter a code from an authenticator app each time you sign in. Any connected assistants will be disconnected.',
    keep: 'Cancel',
    go: 'Continue',
    tone: 'accent',
    password: {
      ...($cwa.auth.user?.ssoOnly === true ? { given: '' } : {}),
      submit: async (password) => {
        try {
          if (chosenMethod === 'passkey') {
            options = await startPasskeyEnrolment($cwa, password || undefined)
          }
          else {
            otpauthUri.value = await startTotp($cwa, password || undefined)
          }
          return undefined
        }
        catch (error) {
          const refusal = stepUpRefusal(error, 'password')
          if (refusal?.password) {
            return refusal.password
          }
          failure = error
          return undefined
        }
      },
    },
  })
  failure = await signInAgainFor(step, failure)
  if (otpauthUri.value) {
    await focusCodeField()
  }
  if (!failure && options) {
    try {
      codes.value = await registerFirstPasskey($cwa, await createPasskey(options))
      await focusNewCodes()
      await changed('Two-factor sign-in is on')
    }
    catch (error) {
      if (!(error instanceof PasskeyError && error.cancelled)) {
        failure = error
      }
    }
  }
  if (failure) {
    failedToast('Two-factor sign-in wasn\'t turned on.', failure)
  }
}

async function startAddingTotp() {
  busy.value = 'totp'
  let uri: string | undefined
  const { failure } = await withProof({ button: 'Add authenticator app' }, {
    title: 'Add an authenticator app',
    lines: [
      { text: 'You\'ll be able to confirm it\'s you with a code from the app as well as your passkeys. Your recovery codes stay the same.' },
      finalLine,
    ],
    keep: 'Cancel',
    go: 'Continue',
    tone: 'accent',
  }, async (proof) => {
    uri = await addTotp($cwa, proof)
  })
  busy.value = undefined
  if (failure) {
    failedToast('The authenticator app wasn\'t added.', failure)
  }
  else if (uri) {
    adding.value = true
    otpauthUri.value = uri
    await focusCodeField()
  }
}

function savedCodes() {
  codes.value = undefined
  return focusIn('[data-testid="recovery-codes-regenerate"]')
}

function cancelSetup() {
  adding.value = false
  otpauthUri.value = undefined
  code.value = ''
  codeError.value = undefined
}

function cancelSetupForm() {
  const added = adding.value
  cancelSetup()
  return added ? focusIn('[data-testid="two-factor-add-totp"]') : focusTurnOn()
}

async function confirmSetup() {
  if (turningOn.value) {
    return
  }
  turningOn.value = true
  codeError.value = undefined
  const added = adding.value
  try {
    if (added) {
      await confirmAddedTotp($cwa, code.value.trim())
    }
    else {
      codes.value = await confirmTotp($cwa, code.value.trim())
    }
    cancelSetup()
    if (codes.value) {
      await focusNewCodes()
    }
    await changed(added ? 'Authenticator app added' : 'Two-factor sign-in is on')
  }
  catch (error) {
    const refusal = twoFactorRefusal(error, 'code')
    code.value = ''
    if (['field', 'code', 'too_many_attempts', 'too_many_requests'].includes(refusal.kind)) {
      codeError.value = refusal.message
    }
    else {
      failedToast(added ? 'The authenticator app wasn\'t added.' : 'Two-factor sign-in wasn\'t turned on.', error)
    }
  }
  finally {
    turningOn.value = false
  }
}

const finalLine: CwaConfirmLine = { text: 'Confirm with your password and your second factor.', emphasis: 'muted' }

async function turnOff() {
  busy.value = 'off'
  const { done, failure } = await withProof({ button: 'Turn off' }, {
    title: 'Turn off two-factor sign-in?',
    lines: [
      { text: 'Your account will be protected by your password alone, and your recovery codes and passkeys stop working.', emphasis: 'strong' },
      { text: 'Any connected assistants will be disconnected.' },
      finalLine,
    ],
    keep: 'Keep it on',
    go: 'Turn off',
    tone: 'danger',
  }, proof => disableTwoFactor($cwa, proof))
  busy.value = undefined
  codes.value = undefined
  if (failure) {
    failedToast('Two-factor sign-in wasn\'t turned off.', failure)
  }
  else if (done) {
    await changed('Two-factor sign-in is off')
  }
}

async function regenerate() {
  busy.value = 'codes'
  let fresh: string[] | undefined
  const { failure } = await withProof({ button: 'Make new recovery codes' }, {
    title: 'Make new recovery codes?',
    lines: [
      { text: 'Your current recovery codes stop working at once.', emphasis: 'strong' },
      finalLine,
    ],
    keep: 'Keep my codes',
    go: 'Make new codes',
    tone: 'danger',
  }, async (proof) => {
    fresh = await regenerateRecoveryCodes($cwa, proof)
  })
  busy.value = undefined
  if (failure) {
    failedToast('No new recovery codes were made.', failure)
  }
  else if (fresh) {
    codes.value = fresh
    await changed('New recovery codes made')
  }
}

async function addPasskey() {
  const name = passkeyName.value.trim() || 'Passkey'
  busy.value = 'add'
  passkeyNameError.value = undefined
  let options: Record<string, unknown> | undefined
  const { failure } = await withProof({ button: 'Add a passkey' }, {
    title: `Add the passkey “${name}”`,
    description: 'After you confirm, your browser asks you to create the passkey.',
    keep: 'Cancel',
    go: 'Continue',
    tone: 'accent',
  }, async (proof) => {
    options = await passkeyCreationOptions($cwa, proof)
  })
  try {
    if (failure) {
      throw failure
    }
    if (!options) {
      return
    }
    await registerPasskey($cwa, name, await createPasskey(options))
    passkeyName.value = ''
    await changed(`Passkey “${name}” added`)
  }
  catch (error) {
    const refusal = error instanceof PasskeyError ? undefined : twoFactorRefusal(error)
    if (refusal?.kind === 'field' && refusal.field === 'name') {
      passkeyNameError.value = refusal.message
    }
    else if (!(error instanceof PasskeyError && error.cancelled)) {
      failedToast('The passkey wasn\'t added.', error)
    }
  }
  finally {
    busy.value = undefined
  }
}

async function removePasskey(passkey: TwoFactorPasskey) {
  busy.value = passkey.id
  const { done, failure } = await withProof({ button: 'Remove', beside: `the passkey ${passkey.name}` }, {
    title: `Remove the passkey “${passkey.name}”?`,
    lines: [
      { text: 'You can\'t sign in with it any more. Remove it from your device or password manager too.' },
      finalLine,
    ],
    keep: 'Keep it',
    go: 'Remove',
    tone: 'danger',
  }, proof => deletePasskey($cwa, passkey.id, proof))
  busy.value = undefined
  if (failure) {
    failedToast('The passkey wasn\'t removed.', failure)
  }
  else if (done) {
    await changed(`Passkey “${passkey.name}” removed`)
  }
}
</script>

<template>
  <div
    ref="root"
    data-testid="two-factor-settings"
  >
    <CwaUiAlert
      v-if="loadFailed && !status && offered"
      tone="danger"
      title="Your sign-in security couldn't be loaded."
      data-testid="two-factor-load-error"
    >
      <template #actions>
        <CwaUiButton
          label="Try again"
          @click="load"
        />
      </template>
    </CwaUiAlert>
    <template v-else-if="status">
      <CwaUiFormSection
        title="Two-factor sign-in"
        :description="status.enabled ? 'After your password, you confirm it\'s you with a code from your authenticator app, a passkey or a recovery code.' : `Ask for ${enrolMethods.includes('passkey') ? 'a passkey or ' : ''}a code from an authenticator app after your password, so a stolen password alone can't sign in as you.`"
      >
        <p
          class="cwa:m-0 cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-2 cwa:text-control"
          data-testid="two-factor-state"
        >
          <CwaUiBadge :tone="status.enabled ? 'success' : undefined">
            {{ status.enabled ? 'On' : 'Off' }}
          </CwaUiBadge>
          <span
            v-if="status.enabled && onMethods"
            class="cwa:text-fg-secondary"
          >{{ onMethods }}</span>
          <span
            v-if="status.required"
            class="cwa:text-fg-muted"
          >Required for your account</span>
          <span
            v-if="!status.enabled && status.setupSkip"
            class="cwa:text-fg-muted"
            data-testid="two-factor-skipped"
          >{{ status.setupSkip.until ? `You skipped setup until ${formatDay(status.setupSkip.until)}` : 'You chose not to set it up' }}</span>
        </p>
        <template v-if="otpauthUri">
          <form
            class="cwa:flex cwa:flex-col cwa:gap-y-stack"
            data-testid="two-factor-setup-form"
            @submit.prevent="confirmSetup"
          >
            <component
              :is="totpSetup"
              v-if="totpSetup"
              v-model="code"
              :otpauth-uri="otpauthUri"
              :invalid="codeError"
            />
            <div class="cwa:flex cwa:flex-wrap cwa:gap-actions">
              <CwaUiButton
                type="submit"
                variant="solid"
                :label="adding ? 'Add' : 'Turn on'"
                :loading="turningOn"
                :disabled="!code.trim()"
                disabled-reason="Enter the code from the app first."
                data-testid="two-factor-confirm"
              />
              <CwaUiButton
                label="Cancel"
                data-testid="two-factor-cancel-setup"
                @click="cancelSetupForm"
              />
            </div>
          </form>
        </template>
        <form
          v-else-if="choosing"
          class="cwa:flex cwa:flex-col cwa:gap-y-stack"
          data-testid="two-factor-method-form"
          @submit.prevent="chosen"
        >
          <EnrolMethodChoice
            v-model="method"
            :methods="enrolMethods"
            label="Add a way to confirm it's you"
          />
          <div class="cwa:flex cwa:flex-wrap cwa:gap-actions">
            <CwaUiButton
              type="submit"
              variant="solid"
              label="Continue"
              data-testid="two-factor-method-continue"
            />
            <CwaUiButton
              label="Cancel"
              data-testid="two-factor-cancel-method"
              @click="cancelChoosing"
            />
          </div>
        </form>
        <div
          v-else
          class="cwa:flex cwa:flex-wrap cwa:gap-actions"
        >
          <CwaUiButton
            v-if="!status.enabled"
            variant="solid"
            label="Turn on"
            data-testid="two-factor-turn-on"
            @click="turnOn"
          />
          <CwaUiButton
            v-else
            tone="danger"
            label="Turn off"
            :loading="busy === 'off'"
            :disabled="status.required"
            disabled-reason="Two-factor sign-in is required for your account, so it can't be turned off."
            data-testid="two-factor-turn-off"
            @click="turnOff"
          />
          <CwaUiButton
            v-if="offersTotp"
            label="Add authenticator app"
            :loading="busy === 'totp'"
            data-testid="two-factor-add-totp"
            @click="startAddingTotp"
          />
        </div>
      </CwaUiFormSection>
      <CwaUiFormSection
        v-if="codes"
        ref="newCodesSection"
        title="Your new recovery codes"
      >
        <RecoveryCodes
          :codes="codes"
          :site="site"
        />
        <div>
          <CwaUiButton
            label="I've saved them"
            data-testid="recovery-codes-done"
            @click="savedCodes"
          />
        </div>
      </CwaUiFormSection>
      <CwaUiFormSection
        v-if="status.enabled"
        title="Recovery codes"
        :description="`${status.recoveryCodesRemaining} of your recovery codes ${status.recoveryCodesRemaining === 1 ? 'is' : 'are'} left. Each signs you in once.`"
      >
        <CwaUiAlert
          v-if="status.recoveryCodesRemaining <= 2"
          tone="warning"
          :title="status.recoveryCodesRemaining ? 'You\'re running out of recovery codes.' : 'You have no recovery codes left.'"
          data-testid="recovery-codes-low"
        >
          <p class="cwa:m-0">
            Make new ones, so you can still sign in if you lose your authenticator app.
          </p>
        </CwaUiAlert>
        <div>
          <CwaUiButton
            label="Make new recovery codes"
            :loading="busy === 'codes'"
            data-testid="recovery-codes-regenerate"
            @click="regenerate"
          />
        </div>
      </CwaUiFormSection>
      <CwaUiFormSection
        v-if="status.enabled && status.passkeysAvailable"
        title="Passkeys"
        description="A passkey on your phone, computer or security key can confirm it's you in place of a code."
      >
        <p
          v-if="!status.passkeys.length"
          class="cwa:m-0 cwa:text-control cwa:text-fg-muted"
          data-testid="passkeys-empty"
        >
          You have no passkeys.
        </p>
        <ul
          v-else
          aria-label="Your passkeys"
          class="cwa:m-0 cwa:list-none cwa:p-0"
        >
          <OrphanRow
            v-for="passkey in status.passkeys"
            :key="passkey.id"
            data-testid="passkey-row"
          >
            <bdi class="cwa:text-control cwa:font-semibold cwa:text-fg cwa:wrap-anywhere">{{ passkey.name }}</bdi>
            <span class="cwa:text-helper cwa:text-fg-muted">Added {{ formatDateTime(passkey.createdAt) }}</span>
            <span class="cwa:text-helper cwa:text-fg-muted">{{ passkey.lastUsedAt ? `Last used ${formatDateTime(passkey.lastUsedAt)}` : 'Never used' }}</span>
            <template #actions>
              <CwaUiButton
                tone="danger"
                label="Remove"
                :aria-label="`Remove the passkey ${passkey.name}`"
                :loading="busy === passkey.id"
                :disabled="lastFactor"
                :disabled-reason="LAST_FACTOR"
                @click="removePasskey(passkey)"
              />
            </template>
          </OrphanRow>
        </ul>
        <form
          class="cwa:flex cwa:flex-wrap cwa:items-end cwa:gap-actions"
          data-testid="passkey-add-form"
          @submit.prevent="addPasskey"
        >
          <CwaUiInput
            v-model="passkeyName"
            label="Name of the new passkey"
            placeholder="Such as Work laptop"
            autocomplete="off"
            :invalid="passkeyNameError"
            :disabled="!browserHasPasskeys"
            disabled-reason="This browser can't make passkeys."
          />
          <CwaUiButton
            type="submit"
            label="Add a passkey"
            :loading="busy === 'add'"
            :disabled="!browserHasPasskeys"
            disabled-reason="This browser can't make passkeys. Try another browser or device."
            data-testid="passkey-add"
          />
        </form>
      </CwaUiFormSection>
    </template>
    <p
      role="status"
      aria-live="polite"
      class="cwa:sr-only"
      data-testid="two-factor-announcer"
    >
      {{ message }}
    </p>
  </div>
</template>
