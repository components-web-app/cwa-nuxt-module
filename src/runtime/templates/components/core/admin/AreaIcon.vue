<!-- An admin area's icon, built in or an extension's SVG, scaled to fit its box. -->
<template>
  <span
    aria-hidden="true"
    class="cwa:flex cwa:items-center cwa:justify-center"
  >
    <component
      :is="builtIn.icon"
      v-if="builtIn"
      :style="fit(builtIn.aspect)"
    />
    <span
      v-else-if="svg"
      class="cwa:block cwa:size-full cwa:[&>svg]:size-full"
      v-html="svg"
    />
    <IconComponents
      v-else
      :style="fit(26 / 27)"
    />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { Component } from 'vue'
import IconDashboard from '#cwa/templates/components/core/assets/IconDashboard.vue'
import IconLayouts from '#cwa/templates/components/core/assets/IconLayouts.vue'
import IconPages from '#cwa/templates/components/core/assets/IconPages.vue'
import IconData from '#cwa/templates/components/core/assets/IconData.vue'
import IconRoutes from '#cwa/templates/components/core/assets/IconRoutes.vue'
import IconUsers from '#cwa/templates/components/core/assets/IconUsers.vue'
import IconComponents from '#cwa/templates/components/core/assets/IconComponents.vue'

const { id, svg } = defineProps<{
  id: string
  svg?: string
}>()

const BUILT_IN: Record<string, { icon: Component, aspect: number }> = {
  dashboard: { icon: IconDashboard, aspect: 20 / 20 },
  layouts: { icon: IconLayouts, aspect: 30 / 20 },
  pages: { icon: IconPages, aspect: 18 / 24 },
  data: { icon: IconData, aspect: 26 / 32 },
  routes: { icon: IconRoutes, aspect: 27 / 26 },
  users: { icon: IconUsers, aspect: 32 / 23 },
}

const AREA = 0.6

const builtIn = computed(() => BUILT_IN[id])

function fit(aspect: number) {
  return { width: `${Math.sqrt(AREA * aspect) * 100}%`, height: `${Math.sqrt(AREA / aspect) * 100}%` }
}
</script>
