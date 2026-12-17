<!-- Dims and blurs the layout or the page, whichever is not being edited. -->
<script lang="ts" setup>
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useWindowSize } from '@vueuse/core'
import { useCwa } from '#cwa/composables/cwa'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'

const canvas = useTemplateRef<HTMLCanvasElement | undefined>('canvas')
const windowSize = useWindowSize()

const $cwa = useCwa()
const { source: cloneSource } = useCloneMode($cwa)

interface BoundedElement {
  getBoundingClientRect(): DOMRect
}

const props = defineProps<{
  page: BoundedElement
  layout: BoundedElement & { scrollHeight?: number }
}>()

async function redraw() {
  divElementOverlays.value = []
  nextTick().then(() => {
    drawCanvas()
    divElementOverlays.value = getDivElementOverlays()
  })
}

function getHatchCanvas() {
  const p = document.createElement('canvas')
  p.width = 32
  p.height = 16
  const pctx = p.getContext('2d')
  if (!pctx) {
    return
  }

  const x0 = 36
  const x1 = -4
  const y0 = -2
  const y1 = 18
  const offset = 32

  pctx.strokeStyle = 'rgba(255,255,255, .1)'
  pctx.lineWidth = 5
  pctx.beginPath()
  pctx.moveTo(x0, y0)
  pctx.lineTo(x1, y1)
  pctx.moveTo(x0 - offset, y0)
  pctx.lineTo(x1 - offset, y1)
  pctx.moveTo(x0 + offset, y0)
  pctx.lineTo(x1 + offset, y1)
  pctx.stroke()
  return p
}

function drawCanvas() {
  if (!canvas.value) {
    return
  }
  const ctx = canvas.value.getContext('2d')
  if (!ctx) {
    return
  }

  const width = Math.max(windowSize.width.value, document.body.clientWidth)
  const height = Math.max(windowSize.height.value, document.body.clientHeight, getBoundingRect()[0].height)
  ctx.reset()

  canvas.value.width = width
  canvas.value.height = height
  const hatchCanvas = getHatchCanvas()
  ctx.fillStyle = hatchCanvas ? (ctx.createPattern(hatchCanvas, 'repeat') || 'rgba(0,0,0,0.4)') : 'rgba(0,0,0,0.4)'
  ctx.beginPath()
  if ($cwa.admin.resourceStackManager.isEditingLayout.value) {
    drawLayoutFocus(ctx)
  }
  else {
    drawPageFocus(ctx)
  }
  ctx.fill()
}

function drawPageFocus(ctx: CanvasRenderingContext2D) {
  const [layoutRect] = getBoundingRect()
  const pageCoords = getPageCoords()

  const rightPage = pageCoords.left + pageCoords.width
  const bottomPage = pageCoords.top + pageCoords.height

  const coordsThree = { x: layoutRect.width, y: bottomPage }
  const pageFocusCoords: { x: number, y: number }[] = [
    { x: layoutRect.width, y: 0 },
    coordsThree,
    { x: rightPage, y: bottomPage },
    { x: rightPage, y: pageCoords.top },
    { x: pageCoords.left, y: pageCoords.top },
    { x: pageCoords.left, y: bottomPage },
    coordsThree,
    { x: layoutRect.width, y: layoutRect.height },
    { x: 0, y: layoutRect.height },
  ]

  ctx.moveTo(0, 0)
  for (const coords of pageFocusCoords) {
    ctx.lineTo(coords.x, coords.y)
  }
}

function drawLayoutFocus(ctx: CanvasRenderingContext2D) {
  const pageCoords = getPageCoords()
  ctx.moveTo(pageCoords.left, pageCoords.top)
  ctx.lineTo(pageCoords.left + pageCoords.width, pageCoords.top)
  ctx.lineTo(pageCoords.left + pageCoords.width, pageCoords.top + pageCoords.height)
  ctx.lineTo(pageCoords.left, pageCoords.top + pageCoords.height)
}

function layoutBox() {
  const box = props.layout.getBoundingClientRect() || { width: 0, height: 0, top: 0, left: 0 }
  return { top: box.top, left: box.left, width: box.width, height: Math.max(box.height, props.layout.scrollHeight ?? 0) } as DOMRect
}

function getBoundingRect(): [DOMRect, DOMRect] {
  return [
    layoutBox(),
    (props.page.getBoundingClientRect() || { width: 0, height: 0, top: 0, left: 0 }),
  ]
}

const getPageCoords = () => {
  const [layoutRect, pageRect] = getBoundingRect()
  return {
    top: (pageRect?.top || 0) - (layoutRect?.top || 0),
    left: (pageRect?.left || 0) - (layoutRect?.left || 0),
    width: pageRect?.width || 0,
    height: pageRect?.height || 0,
  }
}

onMounted(() => {
  $cwa.admin.eventBus.on('redrawFocus', redraw)
  watch(canvas, newCanvas => newCanvas && redraw())
})

onBeforeUnmount(() => {
  $cwa.admin.eventBus.off('redrawFocus', redraw)
})

type DivElementOverlayType = {
  top: string
  left: string
  width: string
  height: string
}

function getDivElementOverlays() {
  const pageCoords = getPageCoords()

  const numberToPx = (size: number) => {
    return `${size}px`
  }

  if ($cwa.admin.resourceStackManager.isEditingLayout.value) {
    return [
      {
        top: numberToPx(pageCoords.top),
        left: numberToPx(pageCoords.left),
        width: numberToPx(pageCoords.width),
        height: numberToPx(pageCoords.height),
      },
    ]
  }

  const [layoutRect] = getBoundingRect()

  if (!layoutRect) {
    return
  }

  const rightPage = pageCoords.left + pageCoords.width
  const bottomPage = pageCoords.top + pageCoords.height

  return [
    {
      top: '0',
      left: '0',
      width: numberToPx(layoutRect.width),
      height: numberToPx(pageCoords.top),
    },
    {
      top: numberToPx(pageCoords.top),
      left: '0',
      width: numberToPx(pageCoords.left),
      height: numberToPx(pageCoords.height),
    },
    {
      top: numberToPx(pageCoords.top),
      left: numberToPx(rightPage),
      width: numberToPx(layoutRect.width - rightPage),
      height: numberToPx(pageCoords.height),
    },
    {
      top: numberToPx(bottomPage),
      left: '0',
      width: numberToPx(layoutRect.width),
      height: numberToPx(layoutRect.height - bottomPage),
    },
  ]
}

const divElementOverlays = ref<DivElementOverlayType[] | undefined>(getDivElementOverlays())
</script>

<template>
  <ClientOnly>
    <div
      v-if="!cloneSource"
      id="cwa-layout-page-overlay"
      class="cwa:z-overlay cwa:pointer-events-none cwa:absolute cwa:top-0 cwa:left-0"
    >
      <div
        v-for="(overlay, index) of divElementOverlays"
        :key="`cwa-admin-overlay-${index}`"
        :style="overlay"
        class="cwa:absolute cwa:pointer-events-none cwa:backdrop-blur-[1.5px] cwa:bg-black/30"
      />
      <canvas
        id="cwa-layout-page-overlay"
        ref="canvas"
        class="cwa:absolute cwa:top-0 cwa:left-0 cwa:pointer-events-none"
      />
    </div>
  </ClientOnly>
</template>
