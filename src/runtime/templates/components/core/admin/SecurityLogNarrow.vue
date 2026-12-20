<!-- The Only this and Hide buttons beside one value of an open security log line. -->
<script setup lang="ts">
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'

const { name, field, hideable = true } = defineProps<{
  name: string
  field: string
  hideable?: boolean
}>()

const emit = defineEmits<{ only: [], hide: [] }>()
</script>

<template>
  <span class="cwa:flex cwa:shrink-0 cwa:gap-1">
    <CwaUiButton
      size="sm"
      label="Only this"
      :aria-label="`Only this: ${name}`"
      :data-testid="`security-filter-${field}`"
      @click="emit('only')"
    />
    <CwaUiButton
      v-if="hideable"
      size="sm"
      label="Hide"
      :aria-label="`Hide: ${name}`"
      :data-testid="`security-hide-${field}`"
      @click="emit('hide')"
    />
  </span>
</template>
