<template>
  <div>site hero</div>
</template>

<script setup lang="ts">
defineProps<{ iri: string }>()
defineCwaConfig({
  name: 'Site hero',
  styles: { wide: { label: 'Widest', classes: 'site-wide' } },
})
</script>
