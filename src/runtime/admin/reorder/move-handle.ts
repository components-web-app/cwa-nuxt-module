// Places the move handle on a hovered component and slides it into place after a drop.
import { nextTick } from 'vue'
import type Cwa from '#cwa/cwa'
import { instancesAt, instancesOf } from '#cwa/admin/editing/manageable-instances'
import { inSameRow } from '#cwa/admin/reorder/position-drag'
import type { DragBox } from '#cwa/admin/reorder/position-drag'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import { prefersReducedMotion } from '#cwa/templates/components/core/ui/sheet-media'

export interface MovablePosition {
  positionIri: string
  groupIri: string
}

export type HandleSide = 'inside' | 'below' | 'right' | 'above'

export const HANDLE_PX = 24
export const HANDLE_GAP_PX = 10
const INSIDE_MIN_WIDTH_PX = 120
const INSIDE_MIN_HEIGHT_PX = 40
const LINE_MIN_WIDTH_PX = 240
const INSIDE_RIGHT_PX = 8
const INSIDE_TOP_PX = 22
const DRAFT_DOT_PX = 14
const HEADER_PX = 72
const SLIDE_MS = 200
const PLACED_MS = 700

export function movablePosition($cwa: Cwa, componentIri: string, element: HTMLElement): MovablePosition | undefined {
  const inPage = !!element.closest('[data-cwa-page-area]')
  if (inPage === $cwa.admin.resourceStackManager.isEditingLayout.value) {
    return
  }
  const iris = $cwa.resources.findAllPublishableIris(componentIri)
  const around = instancesAt($cwa, element).map(({ iri }) => iri)
  const isNested = around.some(iri => getResourceTypeFromIri(iri) === CwaResourceTypes.COMPONENT && !iris.includes(iri))
  if (inPage && $cwa.resources.isDataPage.value && !isNested) {
    return
  }
  for (const positionIri of around) {
    const position = getResourceTypeFromIri(positionIri) === CwaResourceTypes.COMPONENT_POSITION ? $cwa.resources.getResource(positionIri).value?.data : undefined
    if (position?.componentGroup && iris.includes(position.component)) {
      return position._metadata?.isDynamicPosition ? undefined : { positionIri, groupIri: position.componentGroup }
    }
  }
}

export function elementsBeside($cwa: Cwa, positionIri: string, element: HTMLElement) {
  const instances = instancesOf($cwa, positionIri).map(instance => instance.value.filter(each => each.nodeType === 1 && each.isConnected))
  for (let parent: HTMLElement | null = element; parent; parent = parent.parentElement) {
    const found = instances.find(elements => elements.some(each => parent!.contains(each)))
    if (found) {
      return found
    }
  }
  return []
}

export function boxBeside($cwa: Cwa, positionIri: string, element: HTMLElement): DragBox | undefined {
  const rects = elementsBeside($cwa, positionIri, element).map(each => each.getBoundingClientRect()).filter(rect => rect.width && rect.height)
  return rects.length
    ? {
        top: Math.min(...rects.map(rect => rect.top)),
        bottom: Math.max(...rects.map(rect => rect.bottom)),
        left: Math.min(...rects.map(rect => rect.left)),
        right: Math.max(...rects.map(rect => rect.right)),
      }
    : undefined
}

export function editableViewport() {
  return {
    top: HEADER_PX,
    bottom: window.innerHeight - (document.getElementById('cwa-manager-spacer')?.offsetHeight ?? 0),
    width: document.documentElement.clientWidth,
  }
}

export function placeHandle(box: DragBox, others: DragBox[], viewport: ReturnType<typeof editableViewport>): { side: HandleSide, top: number, left: number } {
  const height = box.bottom - box.top
  const width = box.right - box.left
  const centredTop = box.top + (height - HANDLE_PX) / 2
  if (height >= INSIDE_MIN_HEIGHT_PX ? width >= INSIDE_MIN_WIDTH_PX : height >= HANDLE_PX && width >= LINE_MIN_WIDTH_PX) {
    const atScreenEdge = box.right + DRAFT_DOT_PX / 2 > viewport.width
    const lowest = box.bottom - HANDLE_PX - INSIDE_RIGHT_PX
    return {
      side: 'inside',
      top: Math.max(Math.min(centredTop, box.top + INSIDE_TOP_PX), Math.min(viewport.top + INSIDE_RIGHT_PX, lowest)),
      left: Math.min(box.right, viewport.width) - HANDLE_PX - INSIDE_RIGHT_PX - (atScreenEdge ? DRAFT_DOT_PX : 0),
    }
  }
  const outside = HANDLE_PX + HANDLE_GAP_PX
  if (!others.some(other => inSameRow(box, other)) && box.right + outside <= viewport.width) {
    return { side: 'right', top: centredTop, left: box.right }
  }
  const left = Math.max(0, Math.min(box.left + (width - HANDLE_PX) / 2, viewport.width - HANDLE_PX))
  return box.bottom + outside <= viewport.bottom
    ? { side: 'below', top: box.bottom, left }
    : { side: 'above', top: box.top - outside, left }
}

export async function slideAfter($cwa: Cwa, { positionIri, groupIri }: MovablePosition, element: HTMLElement, change: () => void) {
  const placed = elementsBeside($cwa, positionIri, element)
  const before = ($cwa.resources.getOrderedPositionsForGroup(groupIri) ?? [])
    .flatMap(iri => elementsBeside($cwa, iri, element))
    .map(each => ({ element: each, rect: each.getBoundingClientRect() }))
  change()
  if (prefersReducedMotion()) {
    return
  }
  await nextTick()
  const slides = before.flatMap(({ element: each, rect }) => {
    const now = each.getBoundingClientRect()
    const x = rect.left - now.left
    const y = rect.top - now.top
    return x || y ? [each.animate([{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], { duration: SLIDE_MS, easing: 'ease-out', composite: 'add' })] : []
  })
  for (const each of placed) {
    each.animate([{ outline: '4px solid rgb(227 10 108 / 0.45)' }, { outline: '4px solid rgb(227 10 108 / 0)' }], { duration: PLACED_MS, easing: 'ease-out' })
  }
  await Promise.allSettled(slides.map(slide => slide.finished))
}
