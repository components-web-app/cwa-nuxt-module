<!-- A visually hidden polite region that says a message to screen readers. -->
<template>
  <span
    role="status"
    aria-live="polite"
    class="cwa:sr-only"
  >{{ message }}</span>
</template>

<script setup lang="ts">
defineProps<{ message: string }>()
</script>
