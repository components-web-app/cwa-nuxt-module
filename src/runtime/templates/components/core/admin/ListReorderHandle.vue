<!-- A list row's drag handle, which also moves the row with the up and down arrow keys. -->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import GripIcon from '../../ui/icon/GripIcon.vue'
import type { ListReorderContext } from '#cwa/admin/reorder/list-reorder'

const { reorder, iri, name } = defineProps<{
  reorder: ListReorderContext
  iri: string
  name: string
}>()

const cell = useTemplateRef<HTMLElement>('cell')
let unregister: (() => void) | undefined

function onKeydown(event: KeyboardEvent) {
  const by = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : undefined
  if (by && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    event.preventDefault()
    reorder.nudge(iri, by, name)
  }
}

onMounted(() => {
  const row = cell.value?.closest<HTMLElement>('[role="row"]')
  unregister = row ? reorder.register(iri, row) : undefined
})

onBeforeUnmount(() => unregister?.())
</script>

<template>
  <div
    ref="cell"
    role="cell"
    class="cwa:absolute cwa:inset-y-0 cwa:start-1 cwa:z-[1] cwa:flex cwa:items-center"
  >
    <div role="application">
      <button
        type="button"
        :aria-label="`Move ${name}`"
        :aria-disabled="reorder.enabled() ? undefined : 'true'"
        title="Drag, or press the up or down arrow key"
        data-testid="list-row-handle"
        class="cwa:grid cwa:size-8 cwa:text-fg-muted cwa:hover:text-fg cwa:cursor-grab cwa:active:cursor-grabbing cwa:touch-none cwa:select-none cwa:place-items-center cwa:pointer-coarse:size-hit cwa:outline-1 cwa:outline-transparent cwa:focus-visible:outline-2 cwa:focus-visible:-outline-offset-2 cwa:focus-visible:outline-accent-fg"
        @pointerdown="reorder.press($event, iri, name)"
        @keydown="onKeydown"
      >
        <GripIcon
          aria-hidden="true"
          class="cwa:size-5"
        />
      </button>
    </div>
  </div>
</template>
