<template>
  <CwaAuthLoginPage
    v-model="credentials"
    :error="error"
    :submitting="submitting"
    submit-button-text="Sign in"
    @submit="signIn"
  />
</template>

<script setup lang="ts">
import { CwaAuthLoginPage } from '#components'
import { useLogin, useHead } from '#imports'

const { error, submitting, signIn, credentials } = useLogin()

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
