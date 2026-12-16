<!-- A muted link below an auth form, such as Forgot password. -->
<template>
  <NuxtLink
    :to="props.linkTo"
    :class="[focusRing, 'cwa:inline-flex cwa:min-h-target cwa:items-center cwa:text-label cwa:text-fg-muted cwa:underline cwa:underline-offset-4 cwa:hover:text-fg']"
  >
    {{ props.linkText }}
  </NuxtLink>
</template>

<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'

const props = defineProps<{ linkText: string, linkTo: string }>()
</script>
