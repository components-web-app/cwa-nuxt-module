<template>
  <div data-page="theme">
    <ThemeMain :iri="iri" />
  </div>
</template>

<script setup lang="ts">
import ThemeMain from '~/parts/Main.vue'

defineProps<{ iri: string }>()
</script>
