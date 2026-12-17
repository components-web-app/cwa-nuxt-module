// Scrolls text typed on the page clear of the on-screen keyboard.
import { onBeforeUnmount, onMounted } from 'vue'
import { isTypedField, keyboardShown } from './keyboard-inset'

function typedInto(node: EventTarget | null, outside: HTMLElement | null | undefined) {
  return isTypedField(node) && !outside?.contains(node) ? node : undefined
}

function caretBox(el: HTMLElement) {
  const selection = window.getSelection()
  const range = selection?.rangeCount && el.contains(selection.anchorNode) ? selection.getRangeAt(0) : undefined
  const box = range?.getBoundingClientRect()
  return box?.height ? box : el.getBoundingClientRect()
}

function shownBottom(visual: VisualViewport, shownTop: number, bar: HTMLElement | null | undefined) {
  const bottom = shownTop + visual.height
  const barBox = bar?.getBoundingClientRect()
  return barBox?.height ? Math.min(bottom, barBox.top) : bottom
}

export function useTypingClearOfKeyboard(outside: () => HTMLElement | null | undefined, active: () => boolean, scroller: () => { scrollBy(options: ScrollToOptions): void } = () => window) {
  let target: HTMLElement | undefined
  let waiting = false

  function wait(on: boolean) {
    const visual = window.visualViewport
    if (!visual || on === waiting) {
      return
    }
    waiting = on
    visual[on ? 'addEventListener' : 'removeEventListener']('resize', lift)
  }

  function lift() {
    const visual = window.visualViewport
    if (!visual || !target?.isConnected || !keyboardShown()) {
      return
    }
    wait(false)
    const { top, bottom } = caretBox(target)
    const into = scroller()
    const shownTop = into === window ? visual.offsetTop : 0
    if (top >= shownTop && bottom <= shownBottom(visual, shownTop, outside())) {
      return
    }
    into.scrollBy({ top: Math.round(top - (shownTop + visual.height / 3)) })
  }

  function onFocusIn(e: FocusEvent) {
    target = active() ? typedInto(e.target, outside()) : undefined
    wait(!!target)
    target && lift()
  }

  function onFocusOut(e: FocusEvent) {
    if (e.target === target) {
      target = undefined
      wait(false)
    }
  }

  onMounted(() => {
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('focusin', onFocusIn)
    document.removeEventListener('focusout', onFocusOut)
    wait(false)
    target = undefined
  })
}
