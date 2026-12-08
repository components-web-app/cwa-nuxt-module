<template>
  <CwaComponentGroup
    reference="base-main"
    :location="iri"
  />
</template>

<script setup lang="ts">
defineProps<{ iri: string }>()
</script>
