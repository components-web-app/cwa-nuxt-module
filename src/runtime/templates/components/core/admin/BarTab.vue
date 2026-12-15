<!-- The tab that tucks or shows the admin header or manager bar on a short screen. -->
<script setup lang="ts">
import ChevronDownIcon from '../../ui/icon/ChevronDownIcon.vue'

const { label, side, expanded, controls } = defineProps<{
  label: string
  side: 'top' | 'bottom'
  expanded: boolean
  controls: string
}>()

const emit = defineEmits<{ click: [] }>()
</script>

<template>
  <button
    type="button"
    :aria-label="label"
    :aria-expanded="expanded ? 'true' : 'false'"
    :aria-controls="controls"
    class="cwa:admin-font cwa:absolute cwa:left-4 cwa:flex cwa:h-6 cwa:w-12 cwa:cursor-pointer cwa:items-center cwa:justify-center cwa:bg-surface cwa:text-fg-muted cwa:shadow-[0_0_12px_rgb(0_0_0/0.25)] cwa:outline-1 cwa:outline-transparent cwa:transition-colors cwa:duration-(--cwa-duration-fast) cwa:motion-reduce:transition-none cwa:hover:text-fg cwa:focus-visible:outline-2 cwa:focus-visible:-outline-offset-2 cwa:focus-visible:outline-accent-fg cwa:pointer-coarse:h-8 cwa:pointer-coarse:w-14"
    :class="side === 'top' ? 'cwa:top-full cwa:rounded-b-md' : 'cwa:bottom-full cwa:rounded-t-md'"
    @click="emit('click')"
  >
    <ChevronDownIcon
      aria-hidden="true"
      class="cwa:size-4 cwa:transition-[rotate] cwa:duration-(--cwa-duration-base) cwa:motion-reduce:transition-none"
      :class="{ 'cwa:rotate-180': side === 'top' ? expanded : !expanded }"
    />
  </button>
</template>
