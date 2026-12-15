<!-- CwaSignIn: the sign-in form with its code, setup and provider steps. -->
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
    :take-focus="stepChanged"
    @verify="verify"
    @restart="restart"
  />
  <TwoFactorSetupPage
    v-else-if="step === 'setup'"
    :take-focus="stepChanged"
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
    :take-focus="stepChanged"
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
import { defineAsyncComponent, provide, ref, watch } from 'vue'
import LoginPage from './auth/_parts/LoginPage.vue'
import { signInCardKey } from './auth/_parts/sign-in-card'
import { useCwaLogin } from '#cwa/composables/public/cwa-login'

const TwoFactorPage = defineAsyncComponent(() => import('./auth/_parts/TwoFactorPage.vue'))
const TwoFactorSetupPage = defineAsyncComponent(() => import('./auth/_parts/TwoFactorSetupPage.vue'))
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

const stepChanged = ref(false)
watch(step, () => {
  stepChanged.value = true
})
</script>
