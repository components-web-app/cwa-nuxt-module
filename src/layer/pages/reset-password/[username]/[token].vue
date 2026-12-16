<!-- The page that sets a new password from a reset link. -->
<template>
  <CwaAuthResetPasswordPage
    v-model="passwords"
    :error="error"
    :submitting="submitting"
    :success="success"
    :input-errors="inputErrors"
    @submit="resetPassword"
  />
</template>

<script setup lang="ts">
import { useHead, useCwaResetPassword } from '#imports'

const {
  error,
  submitting,
  success,
  passwords,
  inputErrors,
  resetPassword,
} = useCwaResetPassword()

useHead({
  title: 'Reset password',
  bodyAttrs: {
    class: 'cwa:h-full',
  },
  htmlAttrs: {
    class: 'cwa:h-full cwa:bg-stone-950',
  },
})
</script>
