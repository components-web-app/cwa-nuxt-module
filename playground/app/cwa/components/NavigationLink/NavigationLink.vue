<template>
  <CwaLink
    :to="resource?.data?.url"
    exact-active-class="text-white!"
    class="md:text-sm font-medium text-white/80 transition no-underline tracking-wide hover:opacity-100 hover:text-gurkha-200 cursor-pointer"
  >
    {{ resource?.data?.label || 'No Link Label' }}
  </CwaLink>
</template>

<script setup lang="ts">
import type { IriProp } from '#cwa/composables/public/cwa-resource'
import { useCwaComponent, defineCwaConfig } from '#imports'

defineCwaConfig({
  name: 'Link',
  description: 'A link to another page or URL',
  icon: 'link',
  group: 'Text',
})

const props = defineProps<IriProp>()
const { resource, exposeMeta } = useCwaComponent(props)
defineExpose(exposeMeta)
</script>
