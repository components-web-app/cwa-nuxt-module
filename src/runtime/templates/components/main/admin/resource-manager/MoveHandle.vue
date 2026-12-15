<!-- The drag handle that reorders a component within its group, with ghost, drop line and Undo. -->
<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, useTemplateRef } from 'vue'
import { useCwa } from '#cwa/composables/public/cwa'
import { boxBeside, editableViewport, elementsBeside, HANDLE_GAP_PX, placeHandle } from '#cwa/admin/reorder/move-handle'
import type { HandleSide, MovablePosition } from '#cwa/admin/reorder/move-handle'
import { createPositionDrag } from '#cwa/admin/reorder/position-drag'
import type { PositionDragState } from '#cwa/admin/reorder/position-drag'
import InfoTooltip from '#cwa/templates/components/core/ui/InfoTooltip.vue'
import { useHoverTip } from '#cwa/templates/components/core/ui/hover-tip'
import GripIcon from '#cwa/templates/components/ui/icon/GripIcon.vue'
import { useNuxtApp } from '#app/nuxt'
import { appContainer } from '#cwa/admin/editing/app-container'
import { publishBlocked } from '#cwa/admin/saving/publish-permission'

const { movable, element, redrawCount } = defineProps<{
  movable: MovablePosition
  element: HTMLElement
  redrawCount: number
}>()

const emit = defineEmits<{
  dragging: [positionIri: string | undefined]
  moved: [move: { from: number, to: number }]
}>()

const $cwa = useCwa()
const { vueApp } = useNuxtApp()
const grip = useTemplateRef<HTMLElement>('grip')
const { open, hide, onPointerenter, onPointerleave } = useHoverTip()
const drag = shallowRef<PositionDragState>()
const blocked = computed(() => publishBlocked($cwa))

const positions = computed(() => $cwa.resources.getOrderedPositionsForGroup(movable.groupIri) ?? [])
const boxOf = (positionIri: string) => boxBeside($cwa, positionIri, element)

function inDocument({ top, left }: { top: number, left: number }) {
  return {
    top: `${top + Math.max(document.body.scrollTop, document.documentElement.scrollTop)}px`,
    left: `${left + Math.max(document.body.scrollLeft, document.documentElement.scrollLeft)}px`,
  }
}

const place = computed(() => {
  void redrawCount
  const box = boxOf(movable.positionIri)
  const others = positions.value.filter(iri => iri !== movable.positionIri).flatMap(iri => boxOf(iri) ?? [])
  if (!box || !others.length) {
    return
  }
  const placed = placeHandle(box, others, editableViewport())
  return { side: placed.side, style: inDocument(placed) }
})

const gapOf: Record<HandleSide, string> = {
  inside: '',
  below: 'paddingTop',
  right: 'paddingLeft',
  above: 'paddingBottom',
}

const tooltipSideOf = { inside: 'top', below: 'bottom', right: 'right', above: 'top' } as const

const handleStyle = computed(() => place.value && {
  ...place.value.style,
  ...(gapOf[place.value.side] ? { [gapOf[place.value.side]]: `${HANDLE_GAP_PX}px` } : {}),
})

const lineStyle = computed(() => {
  const line = drag.value?.line
  return line && { ...inDocument(line), width: `${line.right - line.left}px`, height: `${line.bottom - line.top}px` }
})

const positionDrag = createPositionDrag({
  positions: () => positions.value,
  boxOf,
  ghostOf: positionIri => ({
    elements: elementsBeside($cwa, positionIri, element),
    container: appContainer(vueApp) ?? document.body,
  }),
  viewport: editableViewport,
  onReorder: ({ from, to }) => emit('moved', { from, to }),
  onChange: (state) => {
    if (!state !== !drag.value) {
      hide()
      emit('dragging', state?.positionIri)
    }
    drag.value = state
  },
})

function startDrag(event: PointerEvent) {
  !blocked.value && positionDrag.start(event, movable.positionIri, event.currentTarget as HTMLElement)
}

function select() {
  hide()
  $cwa.admin.resourceStackManager.selectFromModule(() => element.dispatchEvent(new Event('click', { bubbles: true, cancelable: true })))
}

function openStack(event: MouseEvent) {
  hide()
  const { clientX, clientY } = event
  const unhandled = element.dispatchEvent(new MouseEvent('contextmenu', { clientX, clientY, button: 2, bubbles: true, cancelable: true }))
  !unhandled && event.preventDefault()
}

onBeforeUnmount(() => {
  hide()
  positionDrag.stop()
})

defineExpose({ isHeld: positionDrag.isHeld, outside: computed(() => !!place.value && place.value.side !== 'inside') })
</script>

<template>
  <div
    v-if="handleStyle"
    :style="handleStyle"
    :data-side="place!.side"
    :class="drag ? 'cwa:cursor-grabbing cwa:opacity-0' : blocked ? 'cwa:cursor-not-allowed' : 'cwa:cursor-grab'"
    :data-disabled="blocked ? 'true' : undefined"
    aria-hidden="true"
    data-cwa-move-handle
    data-testid="move-handle"
    class="cwa:group/handle cwa:absolute cwa:z-peer-outline cwa:touch-none cwa:select-none"
    @pointerdown="startDrag"
    @mousedown.prevent
    @click.stop="select"
    @contextmenu.stop="openStack"
    @pointerenter="!drag && onPointerenter($event)"
    @pointerleave="onPointerleave"
  >
    <div
      ref="grip"
      class="cwa:flex cwa:size-6 cwa:items-center cwa:justify-center cwa:rounded-sm cwa:bg-surface cwa:text-fg cwa:shadow-md cwa:ring-1 cwa:ring-white/25"
      :class="blocked ? 'cwa:text-fg-disabled' : 'cwa:group-hover/handle:text-accent-fg'"
    >
      <GripIcon class="cwa:size-4" />
    </div>
  </div>
  <div
    v-if="lineStyle"
    :key="String(drag!.line!.vertical)"
    :style="lineStyle"
    :data-direction="drag!.line!.vertical ? 'vertical' : 'horizontal'"
    aria-hidden="true"
    data-testid="move-drop-line"
    class="cwa:pointer-events-none cwa:absolute cwa:z-manager-focus cwa:rounded-full cwa:bg-highlight cwa:motion-safe:transition-[top,left,width,height] cwa:motion-safe:duration-150 cwa:motion-safe:ease-out"
  />
  <InfoTooltip
    v-model:open="open"
    :text="blocked ?? 'Drag to reorder'"
    :reference="grip ?? undefined"
    :side="place ? tooltipSideOf[place.side] : undefined"
    data-testid="move-handle-tooltip"
    data-cwa-move-handle
    @pointerenter="onPointerenter"
    @pointerleave="onPointerleave"
  />
</template>
