// An element in the document whose measured box is the one given, as happy-dom has no layout.
import { vi } from 'vitest'

export interface Box { top: number, left: number, right: number, bottom: number }

export function elementAt(box: Box, parent: HTMLElement = document.body) {
  const element = document.createElement('div')
  element.getBoundingClientRect = vi.fn(() => ({ ...box, width: box.right - box.left, height: box.bottom - box.top }) as DOMRect)
  parent.appendChild(element)
  return element
}
