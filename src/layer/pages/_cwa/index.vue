<template>
  <div class="cwa:flex cwa:flex-col cwa:h-full cwa:max-sm:pb-[calc(3.5rem+1px+env(safe-area-inset-bottom))]">
    <main
      id="cwa-admin-main"
      tabindex="-1"
      class="cwa:bg-stone-800 cwa:text-white cwa:grow cwa:outline-none"
    >
      <NuxtPage />
    </main>
    <div class="cwa:text-stone-600 cwa:p-6 cwa:flex cwa:justify-center">
      <NuxtLink
        to="https://cwa.rocks"
        target="_blank"
        rel="noopener"
      >
        <CwaLogo class="cwa:h-5 cwa:w-auto" /><span class="cwa:sr-only">Components Web App</span>
      </NuxtLink>
    </div>
    <BottomBar />
  </div>
</template>

<script lang="ts" setup>
import { definePageMeta, useHead } from '#imports'
import cwaAdmin from '#cwa-layer/middleware/cwa-admin'
import BottomBar from '#cwa/templates/components/main/admin/header/_parts/BottomBar.vue'

definePageMeta({
  middleware: cwaAdmin,
  cwa: {
    disabled: true,
    admin: true,
  },
  layout: 'cwa-root-layout',
})

useHead({
  htmlAttrs: {
    class: 'cwa:scroll-pt-18 cwa:max-sm:scroll-pb-[calc(3.5rem+1px+env(safe-area-inset-bottom))]',
  },
  bodyAttrs: {
    class: 'cwa:bg-stone-800',
  },
})
</script>
