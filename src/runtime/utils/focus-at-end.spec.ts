// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { focusAtEnd } from './focus-at-end'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('focusAtEnd', () => {
  test('focuses editable text with the caret after its last character', () => {
    const element = document.createElement('span')
    element.setAttribute('contenteditable', 'true')
    element.textContent = 'Shaker kitchens'
    document.body.append(element)

    focusAtEnd(element)

    const range = window.getSelection()!.getRangeAt(0)
    expect(document.activeElement).toBe(element)
    expect(range.collapsed).toBe(true)
    expect(range.startContainer).toBe(element)
    expect(range.startOffset).toBe(element.childNodes.length)
  })

  test('only focuses an element that is not editable, leaving the selection alone', () => {
    const element = document.createElement('button')
    document.body.append(element)
    window.getSelection()!.removeAllRanges()

    focusAtEnd(element)

    expect(document.activeElement).toBe(element)
    expect(window.getSelection()!.rangeCount).toBe(0)
  })
})
