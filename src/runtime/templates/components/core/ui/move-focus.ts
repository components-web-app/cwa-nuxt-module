// Moves focus to an element, making it focusable for that moment if it is not already.
export function moveFocus(element: HTMLElement | null | undefined) {
  if (!element) {
    return
  }
  if (!element.hasAttribute('tabindex') && element.tabIndex < 0) {
    element.setAttribute('tabindex', '-1')
    element.addEventListener('blur', () => element.removeAttribute('tabindex'), { once: true })
  }
  element.focus()
}
