// Finds the control a click lands on; a link inside text being edited is part of that text.
const EDITED = '[contenteditable]:not([contenteditable="false"])'
const CONTROLS = `a[href], button, input, select, textarea, summary, label, [role="button"], [role="tab"], ${EDITED}`

export function clickedControl(node: Element): HTMLElement | undefined {
  const control = node.closest<HTMLElement>(CONTROLS)
  const editable = control?.parentElement?.closest<HTMLElement>('[contenteditable]')
  return (control instanceof HTMLAnchorElement && editable?.matches(EDITED) ? editable : control) ?? undefined
}
