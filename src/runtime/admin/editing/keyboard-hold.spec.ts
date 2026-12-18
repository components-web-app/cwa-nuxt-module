// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { holdKeyboard, isKeyboardHold } from './keyboard-hold'

let coarse = true

beforeEach(() => {
  coarse = true
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' && coarse }))
  vi.stubGlobal('scrollX', 5)
  vi.stubGlobal('scrollY', 1000)
})

afterEach(() => {
  document.body.replaceChildren()
  Reflect.deleteProperty(document, 'execCommand')
  vi.unstubAllGlobals()
})

function editable() {
  const editor = document.body.appendChild(document.createElement('div'))
  editor.setAttribute('contenteditable', 'true')
  editor.tabIndex = 0
  return editor
}

describe('holdKeyboard: iOS opens its keyboard only for a focus made during the tap, before an editor that loads can take it', () => {
  test('focuses an unseen field at the tap before returning, too large a type for iOS to zoom in on', () => {
    holdKeyboard({ x: 40, y: 300 })
    const field = document.activeElement as HTMLInputElement
    expect(isKeyboardHold(field)).toBe(true)
    expect(field.style).toMatchObject({ position: 'absolute', left: '45px', top: '1290px', opacity: '0', pointerEvents: 'none', fontSize: '16px' })
    expect(field.getAttribute('aria-hidden')).toBe('true')
    expect(field.tabIndex).toBe(-1)
  })

  test('moves with the text it stands in for, as the page shifts under it when the top bar slides away, so iOS keeps the right place in view', () => {
    const hold = holdKeyboard({ x: 40, y: 300 })!
    vi.stubGlobal('scrollY', 1050)
    hold.moveTo({ x: 40, y: 246 })
    expect((document.activeElement as HTMLElement).style).toMatchObject({ left: '45px', top: '1286px' })
  })

  test('does nothing with a mouse, which has no keyboard to open', () => {
    coarse = false
    expect(holdKeyboard({ x: 40, y: 300 })).toBeUndefined()
    expect(document.querySelector('input')).toBeNull()
  })

  test('hands the focus straight to the editor, so the keyboard never closes in between', () => {
    const editor = editable()
    const hold = holdKeyboard({ x: 40, y: 300 })!
    let from: EventTarget | null = null
    editor.addEventListener('focusin', (event) => {
      from = event.relatedTarget
    })
    hold.handTo(editor)
    expect(document.activeElement).toBe(editor)
    expect(isKeyboardHold(from)).toBe(true)
  })

  test('never takes the focus from something that has taken it since, such as a dialog', () => {
    const editor = editable()
    const button = document.body.appendChild(document.createElement('button'))
    const hold = holdKeyboard({ x: 40, y: 300 })!
    button.focus()
    hold.handTo(editor)
    expect(document.activeElement).toBe(button)
  })

  test('types what was typed while the editor loaded into it, once, as ordinary typing', () => {
    const execCommand = vi.fn()
    Object.assign(document, { execCommand })
    const editor = editable()
    const hold = holdKeyboard({ x: 40, y: 300 })!
    ;(document.activeElement as HTMLInputElement).value = 'Hello'
    hold.handTo(editor)
    expect(execCommand).not.toHaveBeenCalled()
    hold.typeInto(editor)
    hold.typeInto(editor)
    expect(execCommand).toHaveBeenCalledExactlyOnceWith('insertText', false, 'Hello')
  })

  test('types nothing when nothing was typed, or when something else has the focus', () => {
    const execCommand = vi.fn()
    Object.assign(document, { execCommand })
    const editor = editable()
    const quiet = holdKeyboard({ x: 40, y: 300 })!
    quiet.handTo(editor)
    quiet.typeInto(editor)

    const hold = holdKeyboard({ x: 40, y: 300 })!
    ;(document.activeElement as HTMLInputElement).value = 'Hello'
    document.body.appendChild(document.createElement('button')).focus()
    hold.handTo(editor)
    hold.typeInto(editor)
    expect(execCommand).not.toHaveBeenCalled()
  })

  test('leaves nothing behind once released', () => {
    holdKeyboard({ x: 40, y: 300 })!.release()
    expect(document.querySelector('input')).toBeNull()
  })
})
