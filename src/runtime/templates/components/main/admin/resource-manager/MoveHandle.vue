<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, useTemplateRef } from 'vue'
import { resourcesConfig } from '#build/cwa-config'
import { useCwa } from '#cwa/composables/cwa'
import { boxBeside, editableViewport, HANDLE_GAP_PX, HANDLE_PX, placeHandle } from '#cwa/admin/move-handle'
import type { HandleSide, MovablePosition } from '#cwa/admin/move-handle'
import { createPositionDrag } from '#cwa/admin/position-drag'
import type { PositionDragState } from '#cwa/admin/position-drag'
import InfoTooltip from '#cwa/templates/components/core/ui/InfoTooltip.vue'
import { useHoverTip } from '#cwa/templates/components/core/ui/hover-tip'
import GripIcon from '#cwa/templates/components/ui/icon/GripIcon.vue'

const GHOST_MAX_WIDTH_PX = 280
const GHOST_MAX_HEIGHT_PX = 160

const { movable, element, componentIri, redrawCount } = defineProps<{
  movable: MovablePosition
  element: HTMLElement
  componentIri: string
  redrawCount: number
}>()

const emit = defineEmits<{
  dragging: [positionIri: string | undefined]
  moved: [move: { from: number, to: number }]
}>()

const $cwa = useCwa()
const grip = useTemplateRef<HTMLElement>('grip')
const { open, hide, onPointerenter, onPointerleave } = useHoverTip()
const drag = shallowRef<PositionDragState>()
const grabbed = ref({ width: 0, height: 0, x: 0, y: 0 })

const positions = computed(() => $cwa.resources.getOrderedPositionsForGroup(movable.groupIri) ?? [])
const boxOf = (positionIri: string) => boxBeside($cwa, positionIri, element)

const name = computed(() => {
  const type = $cwa.resources.getResource(componentIri).value?.data?.['@type']
  return type && (resourcesConfig[type]?.name || type)
})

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

const ghostStyle = computed(() => drag.value && {
  ...inDocument({ top: drag.value.y - grabbed.value.y, left: drag.value.x - grabbed.value.x }),
  width: `${grabbed.value.width}px`,
  height: `${grabbed.value.height}px`,
})

const positionDrag = createPositionDrag({
  positions: () => positions.value,
  boxOf,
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

function press(event: PointerEvent) {
  const box = boxOf(movable.positionIri)
  if (!box) {
    return
  }
  const width = Math.min(box.right - box.left, GHOST_MAX_WIDTH_PX)
  const height = Math.min(box.bottom - box.top, GHOST_MAX_HEIGHT_PX)
  grabbed.value = {
    width,
    height,
    x: Math.max(0, Math.min(event.clientX - box.left, width - HANDLE_PX / 2)),
    y: Math.max(0, Math.min(event.clientY - box.top, height - HANDLE_PX / 4)),
  }
  positionDrag.start(event, movable.positionIri, event.currentTarget as HTMLElement)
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
    :class="drag ? 'cwa:cursor-grabbing cwa:opacity-0' : 'cwa:cursor-grab'"
    aria-hidden="true"
    data-cwa-move-handle
    data-testid="move-handle"
    class="cwa:group/handle cwa:absolute cwa:z-peer-outline cwa:touch-none cwa:select-none"
    @pointerdown="press"
    @mousedown.prevent
    @click.stop="select"
    @contextmenu.stop="openStack"
    @pointerenter="!drag && onPointerenter($event)"
    @pointerleave="onPointerleave"
  >
    <div
      ref="grip"
      class="cwa:flex cwa:size-6 cwa:items-center cwa:justify-center cwa:rounded-sm cwa:bg-surface cwa:text-fg cwa:shadow-md cwa:ring-1 cwa:ring-white/25 cwa:group-hover/handle:text-accent-fg"
    >
      <GripIcon class="cwa:size-4" />
    </div>
  </div>
  <div
    v-if="ghostStyle"
    :style="ghostStyle"
    aria-hidden="true"
    data-testid="move-ghost"
    class="cwa:pointer-events-none cwa:absolute cwa:z-manager-focus cwa:rounded-sm cwa:bg-highlight/15 cwa:outline-1 cwa:outline-solid cwa:outline-highlight"
  >
    <span class="cwa:absolute cwa:top-0 cwa:left-0 cwa:rounded-tl-sm cwa:rounded-br-sm cwa:bg-highlight cwa:px-1.5 cwa:text-flag cwa:whitespace-nowrap cwa:text-white">{{ name }}</span>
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
    text="Drag to reorder"
    :reference="grip ?? undefined"
    :side="place ? tooltipSideOf[place.side] : undefined"
    data-testid="move-handle-tooltip"
  />
</template>
