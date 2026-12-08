<template>
  <CwaComponentGroup
    reference="parts-footer"
    :location="iri"
  />
</template>

<script setup lang="ts">
defineProps<{ iri: string }>()
</script>
