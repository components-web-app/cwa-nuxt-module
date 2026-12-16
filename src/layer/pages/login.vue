<!-- The login page: CwaSignIn in the auth frame. -->
<template>
  <AuthFrame>
    <CwaSignIn />
  </AuthFrame>
</template>

<script setup lang="ts">
import { CwaSignIn } from '#components'
import { useHead } from '#imports'
import AuthFrame from '#cwa/templates/components/main/auth/_parts/AuthFrame.vue'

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
