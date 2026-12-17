<!-- The /_cwa admin area's frame: its guard, main region and phone bottom bar. -->
<template>
  <div class="cwa:admin-font cwa:grid cwa:grid-cols-[minmax(0,1fr)] cwa:grid-rows-[1fr_auto] cwa:h-full cwa:max-sm:pb-[calc(3.5rem+1px+env(safe-area-inset-bottom))]">
    <main
      id="cwa-admin-main"
      tabindex="-1"
      class="cwa:bg-stone-800 cwa:text-white cwa:outline-none"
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
    admin: true,
  },
  layout: 'cwa-root-layout',
})

useHead({
  htmlAttrs: {
    class: 'cwa:max-sm:scroll-pb-[calc(3.5rem+1px+env(safe-area-inset-bottom))]',
  },
  bodyAttrs: {
    class: 'cwa:bg-stone-800',
  },
})
</script>
