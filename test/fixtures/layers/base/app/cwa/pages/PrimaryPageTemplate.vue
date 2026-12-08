<template>
  <div data-page="base">
    <CwaComponentGroup
      reference="base-only"
      :location="iri"
    />
  </div>
</template>

<script setup lang="ts">
defineProps<{ iri: string }>()
defineCwaConfig({ name: 'Base page' })
</script>
