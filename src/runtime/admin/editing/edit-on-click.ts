// Replays a selecting click on on-page text, putting the caret or selection in the editor under it.
import { managerBar } from './action-focus'
import type { KeyboardHold } from './keyboard-hold'

export interface EditPoint {
  x: number
  y: number
}

export interface EditAnchor {
  element: Element
  left: number
  top: number
}

export interface EditPoints {
  start: EditPoint
  end?: EditPoint
  anchors?: EditAnchor[]
}

type RectOf = (element: Element) => { left: number, top: number, width: number, height: number }

export interface EditClickDom {
  elementFromPoint: (x: number, y: number) => Element | null
  caretFromPoint: (x: number, y: number) => { node: Node, offset: number } | undefined
  frame: () => Promise<void>
  rectOf: RectOf
}

interface ClickReplayer {
  replayClick: (dispatch: () => void) => void
}

export const EDIT_CARET_FRAMES = 180
export const BAR_CLEARANCE = 48

const browser: EditClickDom = {
  elementFromPoint: (x, y) => document.elementFromPoint(x, y),
  caretFromPoint: (x, y) => {
    const position = document.caretPositionFromPoint?.(x, y)
    if (position) {
      return { node: position.offsetNode, offset: position.offset }
    }
    const range = document.caretRangeFromPoint?.(x, y)
    return range ? { node: range.startContainer, offset: range.startOffset } : undefined
  },
  frame: () => new Promise(resolve => requestAnimationFrame(() => resolve())),
  rectOf: element => element.getBoundingClientRect(),
}

function anchorsOf(from: Element, rectOf: RectOf) {
  const anchors: EditAnchor[] = []
  for (let element: Element | null = from; element; element = element.parentElement) {
    const { left, top } = rectOf(element)
    anchors.push({ element, left, top })
  }
  return anchors
}

function followed(points: EditPoints, dom: EditClickDom): EditPoints {
  for (const anchor of points.anchors ?? []) {
    const now = anchor.element.isConnected ? dom.rectOf(anchor.element) : undefined
    if (now && (now.width || now.height)) {
      return moved(points, anchor, now)
    }
  }
  return points
}

function moved(points: EditPoints, anchor: EditAnchor, now: { left: number, top: number }): EditPoints {
  const move = (point: EditPoint) => ({ x: point.x + now.left - anchor.left, y: point.y + now.top - anchor.top })
  return { start: move(points.start), end: points.end && move(points.end) }
}

export function editClickPoints(event: MouseEvent, down: { target: EventTarget | null, x: number, y: number } | undefined, rectOf: RectOf = browser.rectOf): EditPoints | undefined {
  const { target } = event
  if (!(target instanceof Element) || (target as HTMLElement).isContentEditable) {
    return
  }
  const from = down?.target instanceof Element ? down.target : target
  if (!from.closest('[data-cwa-edit-on-click]')?.contains(target)) {
    return
  }
  const click = { x: event.clientX, y: event.clientY }
  const selection = window.getSelection()
  const anchors = anchorsOf(from, rectOf)
  return down && selection && !selection.isCollapsed ? { start: { x: down.x, y: down.y }, end: click, anchors } : { start: click, anchors }
}

export function openedByTap({ anchors }: EditPoints) {
  const editor = document.activeElement
  const text = anchors?.[0]?.element.closest('[data-cwa-edit-on-click]')
  return editor instanceof HTMLElement && editor.isContentEditable && !!text?.parentElement?.contains(editor)
}

function placeCaret(points: EditPoints, dom: EditClickDom, keyboard?: KeyboardHold) {
  keyboard?.moveTo(points.start)
  const under = dom.elementFromPoint(points.start.x, points.start.y)
  const opened = under?.closest<HTMLElement>('[contenteditable]:not([contenteditable="false"])')
  opened && keyboard?.handTo(opened)
  const editor = document.activeElement
  if (!(editor instanceof HTMLElement) || !editor.isContentEditable || !under || !editor.contains(under)) {
    return false
  }
  const start = dom.caretFromPoint(points.start.x, points.start.y)
  if (start && editor.contains(start.node)) {
    const end = points.end ? dom.caretFromPoint(points.end.x, points.end.y) : undefined
    const to = end && editor.contains(end.node) ? end : start
    window.getSelection()?.setBaseAndExtent(start.node, start.offset, to.node, to.offset)
  }
  keyboard?.typeInto(editor)
  return true
}

function scrollFromBehindBar({ x, y }: EditPoint, dom: EditClickDom) {
  const bar = managerBar() as HTMLElement | null
  if (!bar?.contains(dom.elementFromPoint(x, y))) {
    return false
  }
  window.scrollBy({ top: Math.round(y + BAR_CLEARANCE - window.innerHeight + bar.offsetHeight) })
  return true
}

export async function replayEditClick(stack: ClickReplayer, points: EditPoints, dom: EditClickDom = browser, keyboard?: KeyboardHold) {
  let interrupted = false
  const interrupt = () => {
    interrupted = true
  }
  document.addEventListener('pointerdown', interrupt, true)
  keyboard || document.addEventListener('keydown', interrupt, true)
  try {
    await dom.frame()
    const { x, y } = followed(points, dom).start
    const target = dom.elementFromPoint(x, y)
    if (interrupted || !target) {
      return
    }
    const cancel = (event: Event) => event.preventDefault()
    window.addEventListener('click', cancel, true)
    try {
      stack.replayClick(() => target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, detail: 1, view: window })))
    }
    finally {
      window.removeEventListener('click', cancel, true)
    }
    let scrolled = false
    for (let frame = 0; frame < EDIT_CARET_FRAMES; frame++) {
      await dom.frame()
      scrolled ||= !interrupted && scrollFromBehindBar(followed(points, dom).start, dom)
      if (interrupted || placeCaret(followed(points, dom), dom, keyboard)) {
        return
      }
    }
  }
  finally {
    keyboard?.release()
    document.removeEventListener('pointerdown', interrupt, true)
    document.removeEventListener('keydown', interrupt, true)
  }
}
