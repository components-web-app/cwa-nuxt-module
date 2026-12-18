// Opens a touch screen's keyboard during the tap itself with a stand-in field, until the editor the tap opens can take the focus.
const HOLD = 'data-cwa-keyboard-hold'

export interface KeyboardHold {
  moveTo: (point: { x: number, y: number }) => void
  handTo: (editor: HTMLElement) => void
  typeInto: (editor: HTMLElement) => void
  release: () => void
}

export function isKeyboardHold(node: EventTarget | null) {
  return node instanceof HTMLInputElement && node.hasAttribute(HOLD)
}

export function holdKeyboard(point: { x: number, y: number }): KeyboardHold | undefined {
  if (!window.matchMedia?.('(pointer: coarse)').matches) {
    return
  }
  const field = document.createElement('input')
  field.setAttribute(HOLD, '')
  field.setAttribute('aria-hidden', 'true')
  field.tabIndex = -1
  field.autocomplete = 'off'
  Object.assign(field.style, {
    position: 'absolute',
    width: '1px',
    height: '20px',
    margin: '0',
    padding: '0',
    border: '0',
    outline: 'none',
    opacity: '0',
    fontSize: '16px',
    pointerEvents: 'none',
  })
  const moveTo = ({ x, y }: { x: number, y: number }) => {
    Object.assign(field.style, { left: `${x + window.scrollX}px`, top: `${y + window.scrollY - 10}px` })
  }
  moveTo(point)
  document.body.appendChild(field)
  field.focus({ preventScroll: true })
  return {
    moveTo,
    handTo(editor) {
      document.activeElement === field && editor.focus({ preventScroll: true })
    },
    typeInto(editor) {
      const typed = field.value
      field.value = ''
      typed && document.activeElement === editor && document.execCommand('insertText', false, typed)
    },
    release: () => field.remove(),
  }
}
