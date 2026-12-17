// Measures the on-screen keyboard and tells typed fields apart.

const KEYBOARD_MIN = 100

let fullHeight = 0

export function pageHeight(): number {
  const now = window.innerHeight
  const visual = window.visualViewport
  const collapsed = !!visual && isTypedField(document.activeElement) && Math.abs(now - visual.height) <= 1 && now < fullHeight - KEYBOARD_MIN
  if (!collapsed) {
    fullHeight = now
  }
  return fullHeight
}

export function keyboardShown(): boolean {
  const visual = window.visualViewport
  return !!visual && (visual.scale ?? 1) <= 1.01 && pageHeight() - visual.height > KEYBOARD_MIN
}

export function keyboardInset(): number {
  const visual = window.visualViewport
  return visual ? Math.max(0, Math.round(pageHeight() - visual.height - visual.offsetTop)) : 0
}

const TYPED_INPUT = /^(?:text|search|email|url|tel|number|password)$/

export function isTypedField(node: EventTarget | null): node is HTMLElement {
  return node instanceof HTMLElement
    && !node.closest('[role="dialog"], [role="alertdialog"]')
    && (node.isContentEditable || node instanceof HTMLTextAreaElement || (node instanceof HTMLInputElement && TYPED_INPUT.test(node.type)))
}
