<!-- One Dashboard card: an icon, a link or button, a description and an optional total. -->
<template>
  <li class="cwa:relative cwa:flex cwa:min-h-14 cwa:items-center cwa:gap-4 cwa:bg-field cwa:ps-4 cwa:pe-20 cwa:py-2 cwa:text-muted-on-field cwa:hover:bg-button cwa:hover:text-fg-secondary cwa:sm:flex-col cwa:sm:items-start cwa:sm:gap-3 cwa:sm:p-5">
    <span
      aria-hidden="true"
      data-testid="dashboard-card-icon"
      class="cwa:flex cwa:size-7 cwa:shrink-0 cwa:items-center cwa:justify-center cwa:[&>svg]:max-h-full cwa:[&>svg]:max-w-full"
    >
      <slot name="icon" />
    </span>
    <span class="cwa:flex cwa:max-w-full cwa:min-w-0 cwa:flex-col cwa:gap-0.5">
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
      class="cwa:pointer-events-none cwa:absolute cwa:end-4 cwa:top-1/2 cwa:flex cwa:h-8 cwa:min-w-8 cwa:-translate-y-1/2 cwa:items-center cwa:justify-center cwa:bg-surface cwa:px-1.5 cwa:text-helper cwa:text-fg-secondary cwa:tabular-nums cwa:sm:end-4.5 cwa:sm:top-4.5 cwa:sm:translate-y-0"
    >{{ total.toLocaleString() }} <span class="cwa:sr-only">in total.</span></span>
  </li>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue'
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

const controlClass = 'cwa:truncate cwa:text-control cwa:font-medium cwa:text-fg cwa:outline-0 cwa:after:absolute cwa:after:inset-0 cwa:after:content-[\'\'] cwa:focus-visible:after:outline-2 cwa:focus-visible:after:outline-offset-2 cwa:focus-visible:after:outline-accent-fg'
</script>
