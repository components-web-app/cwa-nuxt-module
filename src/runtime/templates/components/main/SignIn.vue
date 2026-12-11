<template>
  <TwoFactorPage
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
  <TwoFactorSetupPage
    v-else-if="step === 'setup'"
    @done="finishSignIn"
    @skipped="finishSignIn"
    @restart="restart"
  />
  <LoginPage
    v-else
    v-model="credentials"
    :error="error"
    :submitting="submitting"
    submit-button-text="Sign in"
    :home-path="homePath"
    :forgot-password-path="forgotPasswordPath"
    @submit="signIn"
  >
    <template
      v-if="sso"
      #after
    >
      <SsoSignIn :redirect="redirectTarget" />
    </template>
  </LoginPage>
</template>

<script setup lang="ts">
import { defineAsyncComponent, provide } from 'vue'
import LoginPage from './auth/LoginPage.vue'
import { signInCardKey } from './auth/_parts/sign-in-card'
import { useCwaLogin } from '#cwa/composables/login'

const TwoFactorPage = defineAsyncComponent(() => import('./auth/TwoFactorPage.vue'))
const TwoFactorSetupPage = defineAsyncComponent(() => import('./auth/TwoFactorSetupPage.vue'))
const SsoSignIn = defineAsyncComponent(() => import('../core/sso/SsoSignIn.vue'))

const props = withDefaults(defineProps<{
  redirect?: string
  homePath?: string | false
  forgotPasswordPath?: string | false
  sso?: boolean
}>(), {
  redirect: undefined,
  homePath: '/',
  forgotPasswordPath: '/forgot-password',
  sso: true,
})

const emit = defineEmits<{ signedIn: [] }>()

const slots = defineSlots<{
  header?(): any
}>()

provide(signInCardKey, { header: () => slots.header?.() })

const { error, submitting, signIn, credentials, step, challenge, code, trustDevice, twoFactorError, locked, verify, finishSignIn, restart, redirectTarget } = useCwaLogin({
  redirect: () => props.redirect,
  onSignedIn: () => emit('signedIn'),
})
</script>
