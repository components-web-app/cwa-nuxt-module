<!-- Authenticator app setup step: QR code, key to type in and the code to confirm it. -->
<script setup lang="ts">
import { computed } from 'vue'
import CwaUiInput from '../../ui/Input.vue'
import CopyButton from '../ui/CopyButton.vue'
import TotpQr from './TotpQr.vue'

const { otpauthUri, invalid } = defineProps<{
  otpauthUri: string
  invalid?: string
}>()

const code = defineModel<string>({ default: '' })

const secret = computed(() => {
  try {
    return new URL(otpauthUri).searchParams.get('secret') ?? ''
  }
  catch {
    return ''
  }
})

const grouped = computed(() => secret.value.match(/.{1,4}/g)?.join(' ') ?? '')
</script>

<template>
  <div
    class="cwa:flex cwa:flex-col cwa:gap-y-stack"
    data-testid="totp-setup"
  >
    <ol class="cwa:m-0 cwa:flex cwa:list-decimal cwa:flex-col cwa:gap-y-stack cwa:ps-5 cwa:text-fg-secondary">
      <li>
        <p class="cwa:m-0">
          Scan this QR code with your authenticator app, such as Google Authenticator, Microsoft Authenticator, 1Password or Bitwarden.
        </p>
        <div class="cwa:mt-3 cwa:inline-block cwa:bg-white cwa:p-2">
          <TotpQr :value="otpauthUri" />
        </div>
        <p class="cwa:mt-3 cwa:mb-0">
          Can't scan it? Enter this key in the app instead:
        </p>
        <p class="cwa:mt-1 cwa:mb-0 cwa:flex cwa:items-start cwa:gap-x-2">
          <code
            class="cwa:min-w-0 cwa:font-mono cwa:text-control cwa:break-all cwa:text-fg"
            data-testid="totp-secret"
          >{{ grouped }}</code>
          <CopyButton
            :text="secret"
            label="Copy key"
            copied="Key copied"
            failed="The key couldn't be copied. Select it and copy it yourself."
            class="cwa:-my-1 cwa:shrink-0"
          />
        </p>
      </li>
      <li>
        <p class="cwa:m-0">
          Enter the 6-digit code the app shows to turn it on.
        </p>
        <CwaUiInput
          v-model="code"
          class="cwa:mt-3"
          label="Code from the app"
          name="code"
          inputmode="numeric"
          autocomplete="one-time-code"
          width="sm"
          :invalid="invalid"
          required
        />
      </li>
    </ol>
  </div>
</template>
