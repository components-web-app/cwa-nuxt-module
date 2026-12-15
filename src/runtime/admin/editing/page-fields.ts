// Finds the page settings field or tab that an element marked data-cwa-page-field or data-cwa-page-tab opens.
import type Cwa from '#cwa/cwa'
import { instancesAt } from '#cwa/admin/editing/manageable-instances'
import { publishBlocked } from '#cwa/admin/saving/publish-permission'

const MARKED = '[data-cwa-page-field], [data-cwa-page-tab]'
const CONTROLS = 'a[href], button, input, select, textarea, summary, label, [role="button"], [role="tab"], [contenteditable]:not([contenteditable="false"])'
const NATIVELY_FOCUSABLE = 'a[href], button, input, select, textarea, summary, [contenteditable]:not([contenteditable="false"])'

export interface PageFieldTarget {
  iri: string
  tab?: string
  field?: string
}

export function pageFieldTarget($cwa: Cwa, marked: HTMLElement): PageFieldTarget | undefined {
  if (publishBlocked($cwa)) {
    return
  }
  const iri = marked.closest<HTMLElement>('[data-cwa-page]')?.dataset.cwaPage || $cwa.resources.displayPageIri.value
  if (!iri) {
    return
  }
  const { cwaPageTab: tab, cwaPageField: field } = marked.dataset
  return { iri, ...(tab && { tab }), ...(field && { field }) }
}

export function pageFieldAt($cwa: Cwa, node: EventTarget | null): HTMLElement | undefined {
  const marked = node instanceof Element ? node.closest<HTMLElement>(MARKED) : undefined
  if (!marked || !pageFieldTarget($cwa, marked)) {
    return
  }
  const hasDeeperResource = instancesAt($cwa, node as Node).some(({ elements }) =>
    elements.value.some(element => element !== marked && marked.contains(element) && element.contains(node as Node)))
  return hasDeeperResource ? undefined : marked
}

export function pageFieldControl(marked: HTMLElement, node: Element): { link?: HTMLAnchorElement, ownControl: boolean } {
  const control = node.closest(CONTROLS)
  if (control instanceof HTMLAnchorElement) {
    return { link: control, ownControl: false }
  }
  return { ownControl: !!control && control !== marked && marked.contains(control) }
}

export function listenForPageFieldKeys(open: (marked: HTMLElement) => boolean) {
  const reachable = new Map<HTMLElement, string[]>()

  function release(element: HTMLElement) {
    reachable.get(element)?.forEach(attribute => element.removeAttribute(attribute))
    reachable.delete(element)
  }

  function refresh() {
    const marked = new Set([...document.querySelectorAll<HTMLElement>(MARKED)].filter(element => !element.matches(NATIVELY_FOCUSABLE)))
    for (const element of [...reachable.keys()]) {
      marked.has(element) || release(element)
    }
    for (const element of marked) {
      if (reachable.has(element)) {
        continue
      }
      const values: Record<string, string> = { 'tabindex': '0', 'aria-description': 'Edit in page settings' }
      const added = Object.keys(values).filter(attribute => !element.hasAttribute(attribute))
      added.forEach(attribute => element.setAttribute(attribute, values[attribute]!))
      reachable.set(element, added)
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (!reachable.has(event.target as HTMLElement) || (event.key !== 'Enter' && event.key !== ' ') || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.isComposing) {
      return
    }
    open(event.target as HTMLElement) && event.preventDefault()
  }

  refresh()
  const observer = new MutationObserver(refresh)
  observer.observe(document.body, { subtree: true, childList: true, attributeFilter: ['data-cwa-page-field', 'data-cwa-page-tab'] })
  document.addEventListener('keydown', onKeydown, true)

  return () => {
    observer.disconnect()
    document.removeEventListener('keydown', onKeydown, true)
    ;[...reachable.keys()].forEach(release)
  }
}
