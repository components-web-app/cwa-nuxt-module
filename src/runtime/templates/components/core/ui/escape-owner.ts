// Tells when a key pressed in a scope belongs to an open control in it or a layer above it.
export function belongsToOpenControl(event: KeyboardEvent, scope: HTMLElement | null | undefined) {
  return !!(event.target as Element | null)?.closest?.('[aria-expanded="true"]') || layerAbove(scope)
}

function layerAbove(scope: HTMLElement | null | undefined) {
  return !!scope && [...document.querySelectorAll<HTMLElement>('[data-dismissable-layer]')].some(layer => layer !== scope
    && !layer.closest('[hidden]')
    && !!(scope.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING))
}
