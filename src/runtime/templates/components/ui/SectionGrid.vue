<!-- Lays sections out in up to three columns, each section spanning as many columns or rows as it asks. -->
<script setup lang="ts">
const { columns = 2 } = defineProps<{ columns?: 2 | 3 }>()

defineSlots<{ default?: () => any }>()
</script>

<template>
  <div class="cwa:@container/sections">
    <div
      data-testid="section-grid"
      class="cwa:grid cwa:grid-cols-1 cwa:items-start cwa:gap-x-5 cwa:gap-y-section cwa:*:mt-0! cwa:@2xl/sections:grid-cols-2"
      :class="{ 'cwa:@5xl/sections:grid-cols-3': columns === 3 }"
    >
      <slot />
    </div>
  </div>
</template>
