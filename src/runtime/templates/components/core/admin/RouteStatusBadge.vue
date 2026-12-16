<!-- A route's live status badge: live, scheduled, ended or not live. -->
<script setup lang="ts">
import { computed } from 'vue'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import ClockGlyph from '#cwa/templates/components/core/ui/ClockGlyph.vue'
import { routeStatus } from '#cwa/templates/components/core/admin/route-publication'
import type { CwaRouteLiveAt } from '#cwa/templates/components/core/admin/route-publication'

const { publication, now } = defineProps<{
  publication: CwaRouteLiveAt
  now?: Date
}>()

const status = computed(() => routeStatus(publication, now ?? new Date()))
</script>

<template>
  <CwaUiBadge
    :tone="status.tone"
    :icon="status.clock ? ClockGlyph : undefined"
    :dot="!status.clock"
    data-route-publication
  >
    {{ status.text }}
  </CwaUiBadge>
</template>
