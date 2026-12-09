// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { placeRemoteCaretLabels } from './remote-caret-labels'

function boxed<T extends HTMLElement>(element: T, top: number, height: number) {
  element.getBoundingClientRect = () => ({ top, height, bottom: top + height }) as DOMRect
  return element
}

function caretAt(top: number, editorHeight: number) {
  const component = document.createElement('article')
  component.innerHTML = '<div contenteditable="true"><p>Some <span contenteditable="false" data-remote-cursor="sam"><span>Sam</span></span>text</p></div>'
  document.body.append(component)
  boxed(component.querySelector<HTMLElement>('[contenteditable=true]')!, 200, editorHeight)
  const caret = boxed(component.querySelector<HTMLElement>('[data-remote-cursor]')!, top, 20)
  boxed(caret.firstElementChild as HTMLElement, 0, 15)
  return { component, caret }
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('the name on another admin\'s text cursor', () => {
  test.each([
    { on: 'the first line', top: 204, height: 84, clearTop: 72, place: 'below' },
    { on: 'a later line', top: 232, height: 84, clearTop: 72, place: 'above' },
    { on: 'the last line', top: 260, height: 84, clearTop: 72, place: 'above' },
    { on: 'the only line', top: 204, height: 28, clearTop: 72, place: 'none' },
    { on: 'a first line with padding above it', top: 212, height: 84, clearTop: 72, place: 'above' },
    { on: 'a later line whose place above is under the header or the name tag', top: 232, height: 84, clearTop: 224, place: 'below' },
  ])('on $on is $place', ({ top, height, clearTop, place }) => {
    const { component, caret } = caretAt(top, height)

    placeRemoteCaretLabels([component], clearTop)

    expect(caret.dataset.cwaCaretLabel).toBe(place)
    expect(component.textContent).toBe('Some Samtext')
  })
})
