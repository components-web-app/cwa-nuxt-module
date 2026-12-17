// On a phone, while the keyboard is up, scrolls the page inside the app's container so the manager bar stays on the keyboard.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { opensAsSheet } from '../../templates/components/core/ui/sheet-media'
import { isTypedField, keyboardInset, keyboardShown } from './keyboard-inset'
import { setPageScroller } from './page-offset'

export interface KeyboardScrollTarget {
  scrollBy(options: ScrollToOptions): void
}

interface Held {
  el: HTMLElement
  container: string
  html: string
  body: string
}

const SETTLE_MS = 1000
const EXPECT_KEYBOARD_MS = 1000

const TRANSPARENT = /^(?:transparent|rgba\(0, 0, 0, 0\))$/

function pageBackground() {
  const body = getComputedStyle(document.body).backgroundColor
  return TRANSPARENT.test(body) ? getComputedStyle(document.documentElement).backgroundColor : body
}

export function useKeyboardScroller(container: () => HTMLElement | null | undefined, bar: () => HTMLElement | null | undefined, active: () => boolean): { target: () => KeyboardScrollTarget, inset: Ref<number>, settling: Ref<boolean> } {
  let held: Held | undefined
  let listening = false
  const inset = ref(0)
  const settling = ref(false)
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let lastKeyboard = 0
  let expected = 0
  let expectTimer: ReturnType<typeof setTimeout> | undefined

  function keyboardUp() {
    if (keyboardShown()) {
      lastKeyboard = window.innerHeight - window.visualViewport!.height
      stopExpecting()
      return true
    }
    return expected > 0
  }

  function liftBy() {
    return keyboardShown() ? keyboardInset() : expected
  }

  function stopExpecting() {
    expected = 0
    clearTimeout(expectTimer)
  }

  function listen(on: boolean) {
    const visual = window.visualViewport
    if (!visual || on === listening) {
      return
    }
    listening = on
    const method = on ? 'addEventListener' : 'removeEventListener'
    visual[method]('resize', update)
    visual[method]('scroll', update)
    document[method]('selectionchange', update)
  }

  function wanted() {
    return active() && opensAsSheet() && keyboardUp() && isTypedField(document.activeElement)
  }

  function place(el: HTMLElement) {
    const visual = window.visualViewport
    if (!visual) {
      return
    }
    const height = liftBy()
    el.style.top = `${Math.round(visual.offsetTop)}px`
    el.style.height = `${Math.round(window.innerHeight - visual.offsetTop - height)}px`
    inset.value = height
  }

  function hold(el: HTMLElement) {
    const html = document.documentElement
    const body = document.body
    const y = window.scrollY
    const background = pageBackground()
    const barElement = bar()
    const strip = barElement ? getComputedStyle(barElement).backgroundColor : undefined
    held = { el, container: el.style.cssText, html: html.style.cssText, body: body.style.cssText }
    Object.assign(el.style, { position: 'fixed', left: '0px', right: '0px', overflowY: 'auto', overscrollBehavior: 'contain', backgroundColor: background })
    window.scrollTo(0, 0)
    place(el)
    el.scrollTop = y
    setPageScroller(el)
    requestAnimationFrame(() => held?.el === el && place(el))
    if (strip && !TRANSPARENT.test(strip)) {
      html.style.backgroundColor = strip
      body.style.backgroundColor = strip
    }
  }

  function release() {
    stopExpecting()
    if (!held) {
      return
    }
    const { el } = held
    const y = el.scrollTop
    el.style.cssText = held.container
    document.documentElement.style.cssText = held.html
    document.body.style.cssText = held.body
    held = undefined
    setPageScroller(undefined)
    inset.value = 0
    window.scrollTo(0, y)
  }

  function settle() {
    clearTimeout(settleTimer)
    settling.value = false
    isTypedField(document.activeElement) || listen(false)
  }

  function update() {
    if (settling.value) {
      keyboardShown() || settle()
      return
    }
    if (held) {
      if (!wanted()) {
        release()
        return
      }
      place(held.el)
      window.scrollY && window.scrollTo(0, 0)
      return
    }
    const el = container()
    el && wanted() && hold(el)
  }

  watch(active, now => !now && release())

  function onFocusIn(e: FocusEvent) {
    if (isTypedField(e.target)) {
      settling.value && settle()
      listen(true)
      if (!held && !keyboardShown() && lastKeyboard) {
        expected = lastKeyboard
        clearTimeout(expectTimer)
        expectTimer = setTimeout(() => {
          stopExpecting()
          held && !keyboardShown() && release()
        }, EXPECT_KEYBOARD_MS)
      }
      update()
    }
  }

  function onFocusOut(e: FocusEvent) {
    if (isTypedField(e.relatedTarget)) {
      return
    }
    const wasHeld = !!held
    release()
    if (wasHeld && keyboardShown() && !bar()?.contains(e.relatedTarget as Node | null)) {
      settling.value = true
      settleTimer = setTimeout(settle, SETTLE_MS)
      return
    }
    listen(false)
  }

  onMounted(() => {
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('focusin', onFocusIn)
    document.removeEventListener('focusout', onFocusOut)
    clearTimeout(settleTimer)
    release()
    listen(false)
  })

  return { target: () => held?.el ?? window, inset, settling }
}
