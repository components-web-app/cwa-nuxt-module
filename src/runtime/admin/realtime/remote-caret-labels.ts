// Places each peer's text cursor name above or below the caret, or hides it where neither fits.
const OUTLINE_GAP_PX = 3

export function placeRemoteCaretLabels(elements: HTMLElement[], clearTop: number) {
  for (const caret of elements.flatMap(element => [...element.querySelectorAll?.<HTMLElement>('[data-remote-cursor]') ?? []])) {
    const label = caret.firstElementChild
    const editor = caret.closest('[contenteditable="true"]')
    if (!label || !editor) {
      continue
    }
    const { height } = label.getBoundingClientRect()
    const { top, bottom } = caret.getBoundingClientRect()
    const box = editor.getBoundingClientRect()
    const fitsAbove = top - height >= Math.max(box.top - OUTLINE_GAP_PX, clearTop)
    const fitsBelow = bottom + height <= box.bottom + OUTLINE_GAP_PX
    const place = fitsAbove ? 'above' : fitsBelow ? 'below' : 'none'
    caret.dataset.cwaCaretLabel === place || (caret.dataset.cwaCaretLabel = place)
  }
}
