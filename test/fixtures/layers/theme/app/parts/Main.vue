<template>
  <CwaComponentGroup
    reference="theme-main"
    :location="iri"
  />
</template>

<script setup lang="ts">
defineProps<{ iri: string }>()
</script>
