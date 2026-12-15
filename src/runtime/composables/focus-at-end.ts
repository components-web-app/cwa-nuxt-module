export function focusAtEnd(element: HTMLElement) {
  element.focus({ preventScroll: true })
  const selection = window.getSelection?.()
  if (!selection || !element.isContentEditable) {
    return
  }
  const range = document.createRange()
  range.selectNodeContents(element)
  range.collapse(false)
  selection.removeAllRanges()
  selection.addRange(range)
}
