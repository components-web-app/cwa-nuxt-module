// Pads an admin surface by the on-screen keyboard's height while focus is inside it.
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { isTypedField, keyboardInset } from './keyboard-inset'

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
