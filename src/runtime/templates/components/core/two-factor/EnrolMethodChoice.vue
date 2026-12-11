<script setup lang="ts">
import { computed } from 'vue'
import CwaUiSegmented from '../../ui/Segmented.vue'
import type { TwoFactorEnrolMethod } from '#cwa/api/two-factor'

const { methods } = defineProps<{
  methods: TwoFactorEnrolMethod[]
}>()

const method = defineModel<TwoFactorEnrolMethod>({ required: true })

const labels: Record<TwoFactorEnrolMethod, string> = { totp: 'Authenticator app', passkey: 'Passkey' }
const explanations: Record<TwoFactorEnrolMethod, string> = {
  totp: 'Enter a 6-digit code from an app such as Google Authenticator, Microsoft Authenticator, 1Password or Bitwarden.',
  passkey: 'Use your fingerprint, face, screen lock or a security key. Your browser asks you to create the passkey next.',
}

const options = computed(() => methods.map(value => ({ value, label: labels[value] })))

function choose(value: string | null | undefined) {
  const chosen = methods.find(candidate => candidate === value)
  if (chosen) {
    method.value = chosen
  }
}
</script>

<template>
  <CwaUiSegmented
    :model-value="method"
    label="Confirm it's you with"
    :options="options"
    :description="explanations[method]"
    data-testid="two-factor-method"
    @update:model-value="choose"
  />
</template>
