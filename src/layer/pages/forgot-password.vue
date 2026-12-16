<!-- The page that asks for a password reset email. -->
<template>
  <CwaAuthForgotPasswordPage
    v-model="credentials"
    :error="error"
    :submitting="submitting"
    :success="success"
    @submit="doSubmit"
  />
</template>

<script setup lang="ts">
import { useCwaForgotPassword, useHead } from '#imports'
import { CwaAuthForgotPasswordPage } from '#components'

const { doSubmit, credentials, error, submitting, success } = useCwaForgotPassword()

useHead({
  bodyAttrs: {
    class: 'cwa:h-full',
  },
  htmlAttrs: {
    class: 'cwa:h-full cwa:bg-stone-950',
  },
})
</script>
