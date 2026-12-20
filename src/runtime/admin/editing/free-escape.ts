// Tells an Escape that ends a mode from one a dialog or menu is using.
export function isFreeEscape(event: KeyboardEvent) {
  return event.key === 'Escape'
    && !event.defaultPrevented
    && !document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [aria-modal="true"]')
}
