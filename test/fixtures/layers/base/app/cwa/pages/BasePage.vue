<template>
  <BaseMain :iri="iri" />
</template>

<script setup lang="ts">
import BaseMain from '~/parts/Main.vue'

defineProps<{ iri: string }>()
</script>
