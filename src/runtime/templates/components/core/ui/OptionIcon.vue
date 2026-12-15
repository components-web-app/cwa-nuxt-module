<!-- Shows an option's SVG icon inside selects and segmented controls. -->
<script setup lang="ts">
const { svg } = defineProps<{ svg: string }>()
</script>

<template>
  <span
    aria-hidden="true"
    data-testid="option-icon"
    class="cwa:size-4 cwa:shrink-0 cwa:[&>svg]:block cwa:[&>svg]:size-full"
    v-html="svg"
  />
</template>
