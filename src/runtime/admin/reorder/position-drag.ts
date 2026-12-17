// Pointer dragging of positions: the drop target, the drop line and the ghost.
import { createDragGhost } from '#cwa/admin/reorder/drag-ghost'

export interface DragBox {
  top: number
  bottom: number
  left: number
  right: number
}

export interface DropLine extends DragBox {
  vertical: boolean
}

export interface PositionDragState {
  positionIri: string
  targetIndex: number
  line: DropLine | undefined
}

export interface PositionDragOptions {
  positions: () => string[]
  boxOf: (positionIri: string) => DragBox | undefined
  ghostOf: (positionIri: string) => { elements: HTMLElement[], container: HTMLElement }
  viewport: () => { top: number, bottom: number }
  onReorder: (event: { positionIri: string, from: number, to: number }) => void
  onChange: (state: PositionDragState | undefined) => void
}

export const DRAG_THRESHOLD = 4
const SCROLL_EDGE_PX = 60
const SCROLL_PX_PER_MS = 0.78
const LINE_PX = 3
const LINE_GAP_PX = 6

export function inSameRow(box: DragBox, other: DragBox) {
  const overlap = Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top)
  return overlap > Math.min(box.bottom - box.top, other.bottom - other.top) / 2
}

function distance(box: DragBox, x: number, y: number) {
  return Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom))
}

export function dropTarget(order: string[], positionIri: string, boxOf: PositionDragOptions['boxOf'], x: number, y: number): { targetIndex: number, line: DropLine | undefined } {
  const from = order.indexOf(positionIri)
  const shown = order.flatMap((iri, index) => {
    const box = boxOf(iri)
    return box ? [{ box, index }] : []
  })
  if (!shown.length) {
    return { targetIndex: from, line: undefined }
  }
  const nearest = shown.reduce((best, each) => distance(each.box, x, y) < distance(best.box, x, y) ? each : best)
  const { box } = nearest
  const at = shown.indexOf(nearest)
  const vertical = shown.some(each => each !== nearest && inSameRow(each.box, box))
  const [start, end] = vertical ? ['left', 'right'] as const : ['top', 'bottom'] as const
  const beside = (each?: { box: DragBox }) => each && (vertical ? inSameRow(each.box, box) : each.box.left < box.right && each.box.right > box.left) ? each.box : undefined
  const previous = beside(shown[at - 1])
  const next = beside(shown[at + 1])
  const reversed = next ? next[start] < box[start] : !!previous && previous[start] > box[start]
  const atEnd = (vertical ? x : y) > (box[start] + box[end]) / 2
  const after = atEnd !== reversed
  const insertAt = nearest.index + (after ? 1 : 0)
  const targetIndex = insertAt > from ? insertAt - 1 : insertAt
  if (targetIndex === from) {
    return { targetIndex, line: undefined }
  }
  const edge = atEnd ? box[end] : box[start]
  const neighbour = after ? next : previous
  const facing = neighbour && (atEnd ? neighbour[start] : neighbour[end])
  const hasGap = facing !== undefined && (atEnd ? facing >= edge : facing <= edge)
  const middle = hasGap ? (edge + facing) / 2 : edge + (atEnd ? LINE_GAP_PX : -LINE_GAP_PX)
  return { targetIndex, line: { ...box, [start]: middle - LINE_PX / 2, [end]: middle + LINE_PX / 2, vertical } }
}

function attempt(action: () => void) {
  try {
    action()
  }
  catch {
    return
  }
}

export function createPositionDrag(options: PositionDragOptions) {
  let end: ((commit: boolean) => void) | undefined

  function start(down: PointerEvent, positionIri: string, handle: HTMLElement) {
    end?.(false)
    if (down.button !== 0) {
      return
    }
    const pointerId = down.pointerId
    const order = options.positions()
    const from = order.indexOf(positionIri)
    if (from === -1) {
      return
    }
    let dragging = false
    let targetIndex = from
    let x = down.clientX
    let y = down.clientY
    let frame: number | undefined
    let ghost: ReturnType<typeof createDragGhost> | undefined
    let lastFrame: number | undefined

    const update = () => {
      const target = dropTarget(order, positionIri, options.boxOf, x, y)
      targetIndex = target.targetIndex
      ghost?.moveTo(x, y)
      options.onChange({ positionIri, ...target })
    }

    const scrollAtEdge = (now: number) => {
      frame = requestAnimationFrame(scrollAtEdge)
      const elapsed = Math.min(now - (lastFrame ?? now), 50)
      lastFrame = now
      const { top, bottom } = options.viewport()
      const depth = y > bottom - SCROLL_EDGE_PX ? y - bottom + SCROLL_EDGE_PX : Math.min(y - top - SCROLL_EDGE_PX, 0)
      const boxes = depth ? order.flatMap(iri => options.boxOf(iri) ?? []) : []
      if (boxes.some(box => depth > 0 ? box.bottom > bottom : box.top < top)) {
        window.scrollBy({ top: Math.max(-1, Math.min(1, depth / SCROLL_EDGE_PX)) * SCROLL_PX_PER_MS * elapsed, behavior: 'instant' })
      }
    }

    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) {
        return
      }
      x = event.clientX
      y = event.clientY
      if (!dragging) {
        if (Math.max(Math.abs(x - down.clientX), Math.abs(y - down.clientY)) < DRAG_THRESHOLD) {
          return
        }
        dragging = true
        const { elements, container } = options.ghostOf(positionIri)
        ghost = createDragGhost(elements, container, down.clientX, down.clientY)
        attempt(() => handle.setPointerCapture?.(pointerId))
        window.addEventListener('scroll', update, true)
        frame = requestAnimationFrame(scrollAtEdge)
      }
      update()
    }
    const up = (event: PointerEvent) => {
      if (event.pointerId === pointerId) {
        dragging && swallowNextClick()
        finish(true)
      }
    }
    const cancel = (event: PointerEvent) => {
      if (event.pointerId === pointerId) {
        finish(false)
      }
    }
    const keydown = (event: KeyboardEvent) => {
      if (dragging && event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        window.addEventListener('pointerup', swallowNextClick, { capture: true, once: true })
        finish(false)
      }
    }
    const nativeDrag = (event: Event) => event.preventDefault()

    function finish(commit: boolean) {
      end = undefined
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', cancel, true)
      window.removeEventListener('keydown', keydown, true)
      window.removeEventListener('dragstart', nativeDrag, true)
      window.removeEventListener('scroll', update, true)
      frame !== undefined && cancelAnimationFrame(frame)
      if (!dragging) {
        return
      }
      ghost?.remove()
      attempt(() => handle.releasePointerCapture?.(pointerId))
      options.onChange(undefined)
      if (commit && targetIndex !== from && options.positions().join() === order.join()) {
        options.onReorder({ positionIri, from, to: targetIndex })
      }
    }

    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', cancel, true)
    window.addEventListener('keydown', keydown, true)
    window.addEventListener('dragstart', nativeDrag, true)
    end = finish
  }

  function stop() {
    end?.(false)
  }

  return { start, stop, isHeld: () => !!end }
}

function swallowNextClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    window.removeEventListener('click', swallow, true)
  }
  window.addEventListener('click', swallow, true)
  setTimeout(() => window.removeEventListener('click', swallow, true), 0)
}
