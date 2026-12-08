<template>
  <PartsFooter :iri="iri" />
</template>

<script setup lang="ts">
import PartsFooter from '@fixture/parts/Footer.vue'

defineProps<{ iri: string }>()
</script>
