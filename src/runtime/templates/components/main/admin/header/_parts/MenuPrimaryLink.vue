<!-- A main admin menu entry: an icon beside its label. -->
<template>
  <NuxtLink
    :to="to"
    :class="[focusRing, 'cwa:transition cwa:font-medium cwa:text-neutral-400 cwa:hover:text-white cwa:flex cwa:gap-x-2 cwa:items-center cwa:pointer-coarse:min-h-hit']"
  >
    <div class="cwa:w-10">
      <slot />
    </div>
    <span>
      {{ label }}
    </span>
  </NuxtLink>
</template>

<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'
import type { RouteLocationRaw } from 'vue-router'

defineProps<{ label: string, to: RouteLocationRaw }>()

defineSlots<{
  default(): any
}>()
</script>
