<!-- The two-factor setup step: choose a method, turn it on and save the recovery codes. -->
<template>
  <AuthTemplate
    ref="template"
    :title="codes ? 'Save your recovery codes' : 'Protect your account'"
    :submitting="submitting"
    :submit-button-text="codes || !otpauthUri ? 'Continue' : 'Turn on'"
    :hide-submit="loading || (!otpauthUri && !confirmPassword && !choosing)"
    :error="error"
    :main="main"
    @submit="submit"
  >
    <template v-if="codes">
      <RecoveryCodes
        :codes="codes"
        :site="site"
      />
      <CwaUiToggle
        v-model="saved"
        label="I've saved my recovery codes"
        data-testid="two-factor-codes-saved"
      />
    </template>
    <template v-else>
      <p class="cwa:m-0 cwa:text-fg-secondary">
        {{ siteName }} requires two-step sign-in for your account. {{ confirmPassword ? `Enter your password, then ${next}.` : `${next[0]!.toUpperCase()}${next.slice(1)}${methods.length > 1 ? '.' : ' to continue.'}` }}
      </p>
      <div
        v-if="loading"
        class="cwa:grid cwa:min-h-40 cwa:place-items-center"
        aria-busy="true"
        data-testid="two-factor-setup-loading"
      >
        <Spinner size="md" />
        <span class="cwa:sr-only">{{ choosing || method === 'passkey' ? 'Setting up two-factor sign-in' : 'Getting your authenticator key' }}</span>
      </div>
      <CwaUiInput
        v-else-if="confirmPassword && !otpauthUri"
        v-model="password"
        label="Password"
        name="password"
        type="password"
        autocomplete="current-password"
        :invalid="passwordError"
        required
      />
      <TotpSetup
        v-else-if="otpauthUri"
        v-model="code"
        :otpauth-uri="otpauthUri"
        :invalid="codeError"
      />
      <EnrolMethodChoice
        v-if="methods.length > 1 && !otpauthUri"
        v-model="method"
        :methods="methods"
        label="How you'll confirm it's you"
      />
    </template>
    <div>
      <button
        v-if="!codes"
        type="button"
        class="cwa:inline-flex cwa:min-h-target cwa:cursor-pointer cwa:items-center cwa:border-0 cwa:bg-transparent cwa:p-0 cwa:text-label cwa:text-fg-muted cwa:underline cwa:underline-offset-4 cwa:outline-1 cwa:outline-transparent cwa:hover:text-fg cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg"
        data-testid="two-factor-restart"
        @click="$emit('restart')"
      >
        {{ restartText }}
      </button>
    </div>
    <template
      v-if="canSkip && !codes"
      #after
    >
      <div class="cwa:mt-stack cwa:flex cwa:flex-col cwa:items-center">
        <button
          type="button"
          class="cwa:inline-flex cwa:min-h-target cwa:cursor-pointer cwa:items-center cwa:border-0 cwa:bg-transparent cwa:p-0 cwa:text-label cwa:text-fg-muted cwa:underline cwa:underline-offset-4 cwa:outline-1 cwa:outline-transparent cwa:hover:text-fg cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg"
          :aria-disabled="skipping ? 'true' : undefined"
          :aria-describedby="showSkipOnce ? skipOnceId : undefined"
          data-testid="two-factor-skip"
          @click="skip"
        >
          {{ setupSkipLabel(skipDays) }}
        </button>
        <p
          v-if="showSkipOnce"
          :id="skipOnceId"
          class="cwa:m-0 cwa:text-label cwa:text-fg-muted"
          data-testid="two-factor-skip-once"
        >
          You can only do this once
        </p>
      </div>
    </template>
  </AuthTemplate>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useId, useTemplateRef, watch } from 'vue'
import AuthTemplate from './AuthTemplate.vue'
import CwaUiToggle from '../../../ui/Toggle.vue'
import CwaUiInput from '../../../ui/Input.vue'
import Spinner from '../../../ui/Spinner.vue'
import TotpSetup from '../../../core/two-factor/TotpSetup.vue'
import RecoveryCodes from '../../../core/two-factor/RecoveryCodes.vue'
import EnrolMethodChoice from '../../../core/two-factor/EnrolMethodChoice.vue'
import { confirmTotp, enrolOptions, readTwoFactorStatus, registerFirstPasskey, setupSkipLabel, skipTwoFactorSetup, startPasskeyEnrolment, startTotp, twoFactorRefusal } from '#cwa/api/auth/two-factor'
import type { TwoFactorEnrolMethod } from '#cwa/api/auth/two-factor'
import { canUsePasskeys, createPasskey, PasskeyError } from '#cwa/api/auth/passkeys'
import { useCwa } from '#cwa/composables/public/cwa'

const { main = true, confirmPassword = false, restartText = '< Back to sign in', takeFocus = false } = defineProps<{
  main?: boolean
  confirmPassword?: boolean
  restartText?: string
  takeFocus?: boolean
}>()

const emit = defineEmits<{ done: [], restart: [], skipped: [] }>()

const $cwa = useCwa()
const loading = ref(true)
const methods = ref<TwoFactorEnrolMethod[]>([])
const method = ref<TwoFactorEnrolMethod>('totp')
const choosing = computed(() => methods.value.length > 1 || method.value === 'passkey')
const next = computed(() => methods.value.length > 1 ? 'choose how you\'ll confirm it\'s you' : method.value === 'passkey' ? 'set up a passkey' : 'set up an authenticator app')
const password = ref('')
const passwordError = ref<string>()
const submitting = ref(false)
const otpauthUri = ref<string>()
const code = ref('')
const codeError = ref<string>()
const error = ref<string>()
const codes = ref<string[]>()
const saved = ref(false)
const site = ref('')
const canSkip = ref(false)
const skipDays = ref<number | null>(null)
const skipOnce = ref(false)
const skipOnceId = useId()
const showSkipOnce = computed(() => skipOnce.value && skipDays.value !== null)
const skipping = ref(false)
const template = useTemplateRef<InstanceType<typeof AuthTemplate>>('template')

async function showCodes(recoveryCodes: string[]) {
  codes.value = recoveryCodes
  await nextTick()
  template.value?.focusTitle()
}

const siteName = computed(() => $cwa.siteConfig?.config.siteName || site.value)

watch(password, (typed) => {
  if (typed) {
    passwordError.value = undefined
  }
})

watch(code, (typed) => {
  if (typed) {
    codeError.value = undefined
  }
})

async function offered() {
  try {
    const status = await readTwoFactorStatus($cwa)
    canSkip.value = status.canSkipSetup
    skipDays.value = status.setupSkipDays
    skipOnce.value = status.setupSkipDeadlineEnforced
    return enrolOptions(status, canUsePasskeys())
  }
  catch {
    return []
  }
}

onMounted(async () => {
  site.value = window.location.host
  if (takeFocus) {
    template.value?.focusTitle()
  }
  methods.value = await offered()
  method.value = methods.value[0] ?? 'totp'
  if (confirmPassword || choosing.value) {
    loading.value = false
    return
  }
  try {
    otpauthUri.value = await startTotp($cwa)
  }
  catch (caught) {
    error.value = twoFactorRefusal(caught).message
  }
  finally {
    loading.value = false
  }
})

async function skip() {
  if (skipping.value) {
    return
  }
  skipping.value = true
  error.value = undefined
  try {
    await skipTwoFactorSetup($cwa)
    emit('skipped')
  }
  catch (caught) {
    const refusal = twoFactorRefusal(caught)
    if (refusal.kind === 'skip_not_allowed') {
      canSkip.value = false
    }
    error.value = refusal.message
  }
  finally {
    skipping.value = false
  }
}

async function startPasskey(given?: string) {
  await showCodes(await registerFirstPasskey($cwa, await createPasskey(await startPasskeyEnrolment($cwa, given))))
}

async function start() {
  submitting.value = true
  error.value = undefined
  const given = confirmPassword ? password.value : undefined
  try {
    if (method.value === 'passkey') {
      await startPasskey(given)
    }
    else {
      otpauthUri.value = await startTotp($cwa, given)
    }
  }
  catch (caught) {
    if (caught instanceof PasskeyError) {
      error.value = caught.cancelled ? undefined : caught.message
      return
    }
    const refusal = twoFactorRefusal(caught, 'password')
    if (refusal.kind === 'password') {
      passwordError.value = refusal.message
    }
    else {
      error.value = refusal.message
    }
  }
  finally {
    password.value = ''
    submitting.value = false
  }
}

async function submit() {
  if (submitting.value) {
    return
  }
  if (codes.value) {
    if (!saved.value) {
      error.value = 'Save your recovery codes, then confirm you have.'
      return
    }
    emit('done')
    return
  }
  if (!otpauthUri.value) {
    await start()
    return
  }
  submitting.value = true
  error.value = undefined
  try {
    await showCodes(await confirmTotp($cwa, code.value.trim()))
  }
  catch (caught) {
    const refusal = twoFactorRefusal(caught, 'code')
    if (refusal.kind === 'field' || refusal.kind === 'code') {
      codeError.value = refusal.message
    }
    else {
      error.value = refusal.message
    }
    code.value = ''
  }
  finally {
    submitting.value = false
  }
}

watch(saved, () => {
  error.value = undefined
})
</script>
