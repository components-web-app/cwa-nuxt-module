<!-- The sign-in step that asks for a two-factor code, recovery code or passkey. -->
<template>
  <AuthTemplate
    ref="template"
    title="Confirm it's you"
    :submitting="submitting"
    :submit-button-text="recovery ? 'Use recovery code' : 'Verify'"
    :hide-submit="locked"
    :error="error"
    :main="main"
    @submit="$emit('verify', 'code')"
  >
    <p
      class="cwa:m-0 cwa:text-fg-secondary"
      data-testid="two-factor-intro"
    >
      {{ intro }}
    </p>
    <CwaUiInput
      v-if="!locked"
      v-model="code"
      :label="recovery ? 'Recovery code' : 'Authentication code'"
      name="code"
      :inputmode="recovery ? 'text' : 'numeric'"
      :autocomplete="recovery ? 'off' : 'one-time-code'"
      width="full"
      required
      data-testid="two-factor-code"
    />
    <CwaUiToggle
      v-if="!locked && trustedDeviceDays"
      v-model="trustDevice"
      :label="`Trust this browser for ${trustedDeviceDays} days`"
      info="You won't be asked for a code on this browser until then, or until your password or two-factor settings change. Only trust a browser no one else uses."
      data-testid="two-factor-trust"
    />
    <div
      v-if="!locked && (offersPasskey || switchLabel)"
      class="cwa:flex cwa:flex-col cwa:gap-y-2"
    >
      <CwaUiButton
        v-if="offersPasskey"
        label="Use a passkey"
        :disabled="submitting"
        class="cwa:w-full"
        data-testid="two-factor-passkey"
        @click="$emit('verify', 'passkey')"
      />
      <button
        v-if="switchLabel"
        type="button"
        :class="linkClasses"
        data-testid="two-factor-switch"
        @click="toggleRecovery"
      >
        {{ switchLabel }}
      </button>
    </div>
    <div>
      <button
        type="button"
        :class="linkClasses"
        data-testid="two-factor-restart"
        @click="$emit('restart')"
      >
        &lt; Back to sign in
      </button>
    </div>
  </AuthTemplate>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'
import AuthTemplate from './AuthTemplate.vue'
import CwaUiInput from '../../../ui/Input.vue'
import CwaUiToggle from '../../../ui/Toggle.vue'
import CwaUiButton from '../../../ui/Button.vue'
import { canUsePasskeys } from '#cwa/api/auth/passkeys'

const { methods, trustedDeviceDays, locked = false, error = undefined, main = true, takeFocus = false } = defineProps<{
  methods: string[]
  trustedDeviceDays?: number
  submitting: boolean
  locked?: boolean
  error?: string
  main?: boolean
  takeFocus?: boolean
}>()

defineEmits<{ verify: [method: 'code' | 'passkey'], restart: [] }>()

const code = defineModel<string>('code', { default: '' })
const trustDevice = defineModel<boolean>('trustDevice', { default: false })

const linkClasses = 'cwa:inline-flex cwa:min-h-target cwa:cursor-pointer cwa:items-center cwa:border-0 cwa:bg-transparent cwa:p-0 cwa:text-label cwa:text-fg-muted cwa:underline cwa:underline-offset-4 cwa:outline-1 cwa:outline-transparent cwa:hover:text-fg cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg'

const recovery = ref(false)
const browserHasPasskeys = ref(false)

const template = useTemplateRef<InstanceType<typeof AuthTemplate>>('template')

onMounted(() => {
  browserHasPasskeys.value = canUsePasskeys()
  if (!takeFocus) {
    return
  }
  if (locked) {
    template.value?.focusTitle()
  }
  else {
    template.value?.focusField('code')
  }
})

watch(() => locked, (now) => {
  if (now) {
    template.value?.focusError()
  }
}, { flush: 'post' })

const offersPasskey = computed(() => browserHasPasskeys.value && methods.includes('passkey'))
const switchLabel = computed(() => {
  if (recovery.value) {
    return methods.includes('totp') ? 'Use your authenticator app' : undefined
  }
  return methods.includes('recovery') ? 'Use a recovery code' : undefined
})

const intro = computed(() => {
  if (locked) {
    return 'You can\'t sign in with a code right now.'
  }
  return recovery.value
    ? 'Enter one of the recovery codes you saved when you set up two-factor sign-in. Each code works once.'
    : 'Enter the 6-digit code from your authenticator app.'
})

function toggleRecovery() {
  recovery.value = !recovery.value
  code.value = ''
}
</script>
