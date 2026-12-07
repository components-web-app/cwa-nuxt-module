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
import { useCwaLogin, useHead } from '#imports'

const { error, submitting, signIn, credentials } = useCwaLogin()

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
