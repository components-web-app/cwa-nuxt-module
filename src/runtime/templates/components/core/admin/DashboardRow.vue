<template>
  <li class="cwa:relative cwa:flex cwa:min-h-16 cwa:items-center cwa:gap-4 cwa:border-b cwa:border-line cwa:px-4 cwa:py-2.5 cwa:hover:bg-field-hover">
    <span
      aria-hidden="true"
      data-testid="dashboard-row-icon"
      class="cwa:flex cwa:size-7 cwa:shrink-0 cwa:items-center cwa:justify-center cwa:text-fg-muted cwa:[&>svg]:max-h-full cwa:[&>svg]:max-w-full"
    >
      <slot name="icon" />
    </span>
    <span class="cwa:flex cwa:min-w-0 cwa:flex-1 cwa:flex-col cwa:gap-0.5">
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
        class="cwa:text-helper cwa:text-fg-muted"
      >{{ description }}</span>
    </span>
    <span
      v-if="to"
      aria-hidden="true"
      data-testid="dashboard-row-chevron"
      class="cwa:flex cwa:shrink-0 cwa:text-fg-muted"
    >
      <ChevronDownIcon class="cwa:size-4 cwa:-rotate-90" />
    </span>
  </li>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import ChevronDownIcon from '#cwa/templates/components/ui/icon/ChevronDownIcon.vue'

const { label, to, description } = defineProps<{
  label: string
  to?: RouteLocationRaw
  description?: string
}>()

const emit = defineEmits<{
  select: []
}>()

defineSlots<{
  icon: () => unknown
}>()

const descriptionId = useId()
const describedBy = computed(() => description ? descriptionId : undefined)

const controlClass = 'cwa:truncate cwa:text-control cwa:font-medium cwa:text-fg cwa:outline-0 cwa:after:absolute cwa:after:inset-0 cwa:after:content-[\'\'] cwa:focus-visible:after:outline-2 cwa:focus-visible:after:-outline-offset-2 cwa:focus-visible:after:outline-accent-fg'
</script>
