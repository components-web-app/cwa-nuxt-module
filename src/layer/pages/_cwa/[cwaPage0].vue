<!-- Renders any CWA resource by its IRI at its resource link. -->
<script setup lang="ts">
import { definePageMeta } from '#imports'
import { options } from '#build/cwa-options'

definePageMeta({
  name: '_cwa-resource-page',
  cwa: {
    fetch: true,
  },
  layout: options.layoutName || 'cwa-root-layout',
})
</script>

<template>
  <CwaRootPage v-bind="$props" />
</template>
