<template>
  <main class="flex min-h-screen flex-col justify-center bg-neutral-900 px-4 py-12 sm:px-6">
    <CwaSignIn>
      <template #header>
        <CwaUiAlert
          tone="info"
          title="Use the username and password &quot;admin&quot; to log in to this preview version of CWA"
          class="mb-6"
        />
      </template>
    </CwaSignIn>
  </main>
</template>

<script setup lang="ts">
import { useHead } from '#app'

useHead({
  title: 'Login',
  bodyAttrs: {
    class: 'h-full',
  },
  htmlAttrs: {
    class: 'h-full bg-neutral-900',
  },
})
</script>
