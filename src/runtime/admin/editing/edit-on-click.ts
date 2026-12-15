// Replays a selecting click on on-page text, putting the caret or selection in the editor under it.
export interface EditPoint {
  x: number
  y: number
}

export interface EditPoints {
  start: EditPoint
  end?: EditPoint
}

export interface EditClickDom {
  elementFromPoint: (x: number, y: number) => Element | null
  caretFromPoint: (x: number, y: number) => { node: Node, offset: number } | undefined
  frame: () => Promise<void>
}

interface ClickReplayer {
  replayClick: (dispatch: () => void) => void
}

export const EDIT_CARET_FRAMES = 180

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
}

export function editClickPoints(event: MouseEvent, down: { target: EventTarget | null, x: number, y: number } | undefined): EditPoints | undefined {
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
  return down && selection && !selection.isCollapsed ? { start: { x: down.x, y: down.y }, end: click } : { start: click }
}

function placeCaret(points: EditPoints, dom: EditClickDom) {
  const editor = document.activeElement
  const under = dom.elementFromPoint(points.start.x, points.start.y)
  if (!(editor instanceof HTMLElement) || !editor.isContentEditable || !under || !editor.contains(under)) {
    return false
  }
  const start = dom.caretFromPoint(points.start.x, points.start.y)
  if (start && editor.contains(start.node)) {
    const end = points.end ? dom.caretFromPoint(points.end.x, points.end.y) : undefined
    const to = end && editor.contains(end.node) ? end : start
    window.getSelection()?.setBaseAndExtent(start.node, start.offset, to.node, to.offset)
  }
  return true
}

export async function replayEditClick(stack: ClickReplayer, points: EditPoints, dom: EditClickDom = browser) {
  let interrupted = false
  const interrupt = () => {
    interrupted = true
  }
  document.addEventListener('pointerdown', interrupt, true)
  document.addEventListener('keydown', interrupt, true)
  try {
    await dom.frame()
    const { x, y } = points.start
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
    for (let frame = 0; frame < EDIT_CARET_FRAMES; frame++) {
      await dom.frame()
      if (interrupted || placeCaret(points, dom)) {
        return
      }
    }
  }
  finally {
    document.removeEventListener('pointerdown', interrupt, true)
    document.removeEventListener('keydown', interrupt, true)
  }
}
