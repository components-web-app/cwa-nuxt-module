<template>
  <div style="display: contents">
    <LazyCwaAuthTwoFactorPage
      v-if="step === 'code'"
      v-model:code="code"
      v-model:trust-device="trustDevice"
      :methods="challenge?.methods ?? []"
      :trusted-device-days="challenge?.trustedDeviceDays"
      :submitting="submitting"
      :locked="locked"
      :error="twoFactorError"
      @verify="verify"
      @restart="restart"
    />
    <LazyCwaAuthTwoFactorSetupPage
      v-else-if="step === 'setup'"
      @done="finishSignIn"
      @restart="restart"
    />
    <CwaAuthLoginPage
      v-else
      v-model="credentials"
      :error="error"
      :submitting="submitting"
      submit-button-text="Sign in"
      @submit="signIn"
    />
  </div>
</template>

<script setup lang="ts">
import { CwaAuthLoginPage, LazyCwaAuthTwoFactorPage, LazyCwaAuthTwoFactorSetupPage } from '#components'
import { useCwaLogin, useHead } from '#imports'

const { error, submitting, signIn, credentials, step, challenge, code, trustDevice, twoFactorError, locked, verify, finishSignIn, restart } = useCwaLogin()

useHead({
  title: 'Login',
  bodyAttrs: {
    class: 'cwa:h-full',
  },
  htmlAttrs: {
    class: 'cwa:h-full cwa:bg-stone-950',
  },
})
</script>
