<template>
  <AuthTemplate
    :title="codes ? 'Save your recovery codes' : 'Set up two-factor sign-in'"
    :submitting="submitting"
    :submit-button-text="codes || !otpauthUri ? 'Continue' : 'Turn on'"
    :hide-submit="!otpauthUri && !confirmPassword"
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
        {{ confirmPassword ? 'Your account now needs a second step when you sign in. Enter your password, then set up an authenticator app.' : 'Your account needs a second step when you sign in. Set up an authenticator app to continue.' }}
      </p>
      <CwaUiInput
        v-if="confirmPassword && !otpauthUri"
        v-model="password"
        label="Password"
        name="password"
        type="password"
        autocomplete="current-password"
        :invalid="passwordError"
        required
      />
      <div
        v-else-if="loading"
        class="cwa:grid cwa:min-h-40 cwa:place-items-center"
        aria-busy="true"
        data-testid="two-factor-setup-loading"
      >
        <Spinner size="md" />
        <span class="cwa:sr-only">Getting your authenticator key</span>
      </div>
      <TotpSetup
        v-else-if="otpauthUri"
        v-model="code"
        :otpauth-uri="otpauthUri"
        :invalid="codeError"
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
  </AuthTemplate>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import AuthTemplate from './_parts/AuthTemplate.vue'
import CwaUiToggle from '../../ui/Toggle.vue'
import CwaUiInput from '../../ui/Input.vue'
import Spinner from '../../ui/Spinner.vue'
import TotpSetup from '../../core/two-factor/TotpSetup.vue'
import RecoveryCodes from '../../core/two-factor/RecoveryCodes.vue'
import { confirmTotp, startTotp, twoFactorRefusal } from '#cwa/api/two-factor'
import { useCwa } from '#cwa/composables/cwa'

const { main = true, confirmPassword = false, restartText = '< Back to sign in' } = defineProps<{
  main?: boolean
  confirmPassword?: boolean
  restartText?: string
}>()

const emit = defineEmits<{ done: [], restart: [] }>()

const $cwa = useCwa()
const loading = ref(!confirmPassword)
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

onMounted(async () => {
  site.value = window.location.host
  if (confirmPassword) {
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

async function start() {
  submitting.value = true
  error.value = undefined
  try {
    otpauthUri.value = await startTotp($cwa, password.value)
  }
  catch (caught) {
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
    codes.value = await confirmTotp($cwa, code.value.trim())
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
