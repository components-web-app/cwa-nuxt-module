<!-- Gives the rows inside it their list item's IRI. -->
<script setup lang="ts">
import { provide } from 'vue'
import { listItemKey } from '#cwa/templates/components/core/ui/field-keys'

const { iri } = defineProps<{ iri: string }>()

defineSlots<{ default?(): any }>()

provide(listItemKey, iri)
</script>

<template>
  <slot />
</template>
