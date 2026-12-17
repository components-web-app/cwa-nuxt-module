// Measures the on-screen keyboard and keeps focused admin surfaces and typed page text clear of it.
import { onBeforeUnmount, onMounted, ref } from 'vue'

const KEYBOARD_MIN = 100

let fullHeight = 0

export function pageHeight(): number {
  const now = window.innerHeight
  const visual = window.visualViewport
  const collapsed = !!visual && isTypedField(document.activeElement) && Math.abs(now - visual.height) <= 1 && now < fullHeight - KEYBOARD_MIN
  if (!collapsed) {
    fullHeight = now
  }
  return fullHeight
}

export function keyboardShown(): boolean {
  const visual = window.visualViewport
  return !!visual && (visual.scale ?? 1) <= 1.01 && pageHeight() - visual.height > KEYBOARD_MIN
}

export function keyboardInset(): number {
  const visual = window.visualViewport
  return visual ? Math.max(0, Math.round(pageHeight() - visual.height - visual.offsetTop)) : 0
}

export function useKeyboardInsetWhileFocused(root: () => HTMLElement | null | undefined) {
  const inset = ref(0)
  let listening = false

  function measure() {
    inset.value = isTypedField(document.activeElement) ? keyboardInset() : 0
  }

  function listen(on: boolean) {
    const visual = window.visualViewport
    if (!visual || on === listening) {
      return
    }
    listening = on
    const method = on ? 'addEventListener' : 'removeEventListener'
    visual[method]('resize', measure)
    visual[method]('scroll', measure)
  }

  function follow(inside: boolean) {
    listen(inside)
    inside ? measure() : (inset.value = 0)
  }

  function onFocusIn(e: FocusEvent) {
    follow(!!root()?.contains(e.target as Node))
  }

  function onFocusOut(e: FocusEvent) {
    const next = e.relatedTarget as Node | null
    if (!next || !root()?.contains(next)) {
      follow(false)
    }
  }

  onMounted(() => {
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('focusin', onFocusIn)
    document.removeEventListener('focusout', onFocusOut)
    listen(false)
  })

  return inset
}

const TYPED_INPUT = /^(?:text|search|email|url|tel|number|password)$/

export function isTypedField(node: EventTarget | null): node is HTMLElement {
  return node instanceof HTMLElement
    && !node.closest('[role="dialog"], [role="alertdialog"]')
    && (node.isContentEditable || node instanceof HTMLTextAreaElement || (node instanceof HTMLInputElement && TYPED_INPUT.test(node.type)))
}

function typedInto(node: EventTarget | null, outside: HTMLElement | null | undefined) {
  return isTypedField(node) && !outside?.contains(node) ? node : undefined
}

function caretTop(el: HTMLElement) {
  const selection = window.getSelection()
  const range = selection?.rangeCount && el.contains(selection.anchorNode) ? selection.getRangeAt(0) : undefined
  const box = range?.getBoundingClientRect()
  return box?.height ? box.top : el.getBoundingClientRect().top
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
    if (!visual || !target?.isConnected || keyboardInset() === 0) {
      return
    }
    wait(false)
    const top = caretTop(target)
    const shownTop = visual.offsetTop
    if (top >= shownTop && top <= shownTop + visual.height / 2) {
      return
    }
    scroller().scrollBy({ top: Math.round(top - (shownTop + visual.height / 3)) })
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
