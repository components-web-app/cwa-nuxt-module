<!-- One Dashboard card: an icon, a link or button, a description and an optional total. -->
<template>
  <li
    class="cwa:relative cwa:grid cwa:min-h-14 cwa:grid-cols-[1.5rem_minmax(0,1fr)_minmax(3rem,auto)] cwa:content-start cwa:items-start cwa:gap-x-3.5 cwa:bg-surface cwa:px-4.5 cwa:py-4 cwa:text-fg-muted"
    :class="hoverLine"
  >
    <span
      aria-hidden="true"
      data-testid="dashboard-card-icon"
      class="cwa:flex cwa:size-6 cwa:items-center cwa:justify-center cwa:[&>svg]:max-h-full cwa:[&>svg]:max-w-full"
    >
      <slot name="icon" />
    </span>
    <span class="cwa:flex cwa:min-w-0 cwa:flex-col cwa:gap-0.5">
      <NuxtLink
        v-if="to"
        :to="to"
        :aria-describedby="describedBy"
        :class="controlClass"
      >{{ label }}</NuxtLink>
      <button
        v-else
        type="button"
        :aria-describedby="describedBy"
        :class="[controlClass, 'cwa:cursor-pointer cwa:border-0 cwa:bg-transparent cwa:p-0 cwa:text-start']"
        @click="emit('select')"
      >
        {{ label }}
      </button>
      <span
        v-if="description"
        :id="descriptionId"
        class="cwa:text-helper"
      >{{ description }}</span>
    </span>
    <span
      v-if="total !== undefined"
      :id="totalId"
      data-testid="dashboard-card-total"
      class="cwa:pointer-events-none cwa:text-end cwa:text-control-lg cwa:font-semibold cwa:text-fg cwa:tabular-nums"
    >{{ total.toLocaleString() }} <span class="cwa:sr-only">in total.</span></span>
  </li>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue'
import { hoverLine } from '#cwa/templates/components/core/ui/kit-looks'
import type { RouteLocationRaw } from 'vue-router'

const { label, to, description, total } = defineProps<{
  label: string
  to?: RouteLocationRaw
  description?: string
  total?: number
}>()

const emit = defineEmits<{
  select: []
}>()

defineSlots<{
  icon: () => unknown
}>()

const descriptionId = useId()
const totalId = useId()
const describedBy = computed(() => [total !== undefined && totalId, description && descriptionId].filter(Boolean).join(' ') || undefined)

const controlClass = 'cwa:truncate cwa:text-control-lg cwa:font-semibold cwa:text-fg cwa:outline-0 cwa:after:absolute cwa:after:inset-0 cwa:after:content-[\'\'] cwa:focus-visible:after:outline-2 cwa:focus-visible:after:outline-offset-2 cwa:focus-visible:after:outline-accent-fg'
</script>
