<template>
  <div>base hero</div>
</template>

<script setup lang="ts">
defineProps<{ iri: string }>()
defineCwaConfig({
  name: 'Base hero',
  description: 'What base says of a hero',
  icon: 'lucide:star',
  styles: {
    dark: { label: 'Dark', classes: 'base-dark' },
    wide: { label: 'Wide', classes: 'base-wide' },
  },
})
</script>
