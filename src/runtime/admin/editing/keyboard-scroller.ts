// In edit mode, keeps the caret clear of the manager bar, which on a phone hides while the on-screen keyboard moves, so iOS can scroll the page itself, and sits on the keyboard while typing.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { opensAsSheet, prefersReducedMotion } from '../../templates/components/core/ui/sheet-media'
import { isTypedField, keyboardShown, pageHeight } from './keyboard-inset'
import { isKeyboardHold } from './keyboard-hold'
import { keyboardCover } from './keyboard-cover'

export const SHOW_AFTER_FOCUS = 250
export const SHOW_AFTER_SWITCH = 600
export const SHOW_AFTER_MOTION = 300
export const HANDOVER_WAIT = 100
export const SHOW_AFTER_LEAVING = 1200
export const HIDE_FADE = 'opacity 120ms ease-out'
export const SHOW_FADE = 'opacity 320ms ease-in-out'
export const KEYBOARD_HEIGHT_KEY = 'cwa-keyboard-height'
const KEYBOARD_GUESS = 0.47

function storedKeyboard() {
  try {
    return Number(localStorage.getItem(KEYBOARD_HEIGHT_KEY)) || 0
  }
  catch {
    return 0
  }
}

function besideCaret({ startContainer: node, startOffset: at }: Range) {
  const range = document.createRange()
  const child = node.childNodes[at - 1] ?? node.childNodes[at]
  if (node instanceof Text) {
    range.setStart(node, Math.max(0, at - 1))
    range.setEnd(node, Math.min(node.length, Math.max(1, at)))
  }
  else {
    range.selectNode(child ?? node)
  }
  return range.getBoundingClientRect()
}

function caretBox(el: HTMLElement) {
  const selection = window.getSelection()
  const range = selection?.rangeCount && el.contains(selection.anchorNode) ? selection.getRangeAt(0) : undefined
  const box = range && [range.getBoundingClientRect(), besideCaret(range)].find(({ height }) => height)
  return box ?? el.getBoundingClientRect()
}

export function useKeyboardScroller(bar: () => HTMLElement | null | undefined, spacer: () => HTMLElement | null | undefined, active: () => boolean, selected: (node: Node) => boolean): { inset: Ref<number>, hidden: Ref<boolean> } {
  const inset = ref(0)
  const hidden = ref(false)
  const cover = keyboardCover()
  let lastKeyboard = 0
  let checked: HTMLElement | undefined
  let showTimer: ReturnType<typeof setTimeout> | undefined
  let handoverTimer: ReturnType<typeof setTimeout> | undefined
  let fadeTimer: ReturnType<typeof setTimeout> | undefined
  let listening = false
  let tapping = false
  let tappedBar = false
  let tappedY = 0
  let retapped = false

  const onPhone = () => active() && opensAsSheet()
  const inBar = (node: EventTarget | null) => !!bar()?.contains(node as Node | null)
  const pageText = (node: EventTarget | null): node is HTMLElement => isTypedField(node) && !inBar(node)

  watch(hidden, (now) => {
    const element = bar()
    const transition = now ? HIDE_FADE : SHOW_FADE
    cover.fade(!now, transition)
    if (!element) {
      return
    }
    element.style.transition = transition
    clearTimeout(fadeTimer)
    now || (fadeTimer = setTimeout(() => hidden.value || (element.style.transition = ''), 320))
  }, { flush: 'sync' })

  function showAfter(ms: number) {
    clearTimeout(showTimer)
    showTimer = setTimeout(show, ms)
  }

  function hideFor(ms: number) {
    hidden.value = true
    showAfter(ms)
  }

  function show() {
    if (isKeyboardHold(document.activeElement)) {
      onPhone() && hideFor(SHOW_AFTER_FOCUS)
      return
    }
    if (!retapped && clearCaret() && onPhone()) {
      hideFor(SHOW_AFTER_MOTION)
      return
    }
    hidden.value = false
    update()
  }

  function rememberKeyboard() {
    if (!keyboardShown()) {
      return
    }
    lastKeyboard = Math.round(pageHeight() - window.visualViewport!.height)
    try {
      localStorage.setItem(KEYBOARD_HEIGHT_KEY, String(lastKeyboard))
    }
    catch { return }
  }

  const pressesBar = (node: EventTarget | null) => onPhone() && keyboardShown() && inBar(node) && !isTypedField(node) && isTypedField(document.activeElement)

  function onMousedown(e: MouseEvent) {
    pressesBar(e.target) && e.preventDefault()
    tapping = true
    tappedY = e.clientY
    tappedBar = inBar(e.target)
    if (!(e.target as Element).closest?.('[role="menu"]')) {
      retapped = active() && selected(e.target as Node)
    }
    setTimeout(() => {
      tapping = false
    })
  }

  function onClick(e: MouseEvent) {
    const field = document.activeElement as HTMLElement
    if (!pressesBar(e.target) || !inBar(field)) {
      return
    }
    if (!(e.target as Element).closest('[data-cwa-focus-handover]')) {
      field.blur()
      return
    }
    clearTimeout(handoverTimer)
    handoverTimer = setTimeout(() => field.blur(), HANDOVER_WAIT)
  }

  function lineToShow(el: HTMLElement, line: number, resting: number) {
    if (tapping && !tappedBar) {
      return tappedY - line / 2
    }
    const caret = caretBox(el)
    return caret.height < el.getBoundingClientRect().height ? caret.top : resting
  }

  function scrollBeforeKeyboard(el: HTMLElement, behavior: ScrollBehavior = 'auto') {
    if (retapped) {
      return
    }
    const keyboard = lastKeyboard || storedKeyboard() || Math.round(window.innerHeight * KEYBOARD_GUESS)
    const box = el.getBoundingClientRect()
    const line = Math.min(box.height, parseFloat(getComputedStyle(el).lineHeight) || box.height)
    const resting = (window.innerHeight - keyboard - line) / 2
    const top = Math.max(box.top, Math.min(lineToShow(el, line, resting), box.bottom - line))
    const by = Math.round(top - resting)
    Math.abs(by) > 2 && window.scrollBy({ top: by, behavior })
  }

  function clearCaret() {
    const el = document.activeElement
    if (!bar() || !pageText(el) || checked === el) {
      return false
    }
    const typing = keyboardShown()
    const { top, bottom, height } = caretBox(el)
    const shownBottom = (typing ? window.visualViewport!.height : window.innerHeight) - (spacer()?.offsetHeight ?? 0)
    const covered = bottom > shownBottom || (top < 0 && onPhone())
    if (!covered || height > shownBottom) {
      checked = typing ? el : checked
      return false
    }
    checked = el
    window.scrollBy(onPhone()
      ? { top: Math.round(top - shownBottom / 3) }
      : { top: Math.round(bottom + height - shownBottom), behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    return true
  }

  function update() {
    rememberKeyboard()
    const element = bar()
    const typing = keyboardShown() && isTypedField(document.activeElement)
    inset.value = typing && element ? Math.max(0, Math.round(element.getBoundingClientRect().bottom - window.visualViewport!.height)) : 0
    if (!typing || !element || !onPhone()) {
      cover.hide()
      return
    }
    cover.place(element, spacer(), pageHeight() - window.visualViewport!.height, !hidden.value)
  }

  function onMotion(e: Event) {
    if (onPhone() && pageText(document.activeElement) && (keyboardShown() || e.type === 'resize')) {
      hideFor(keyboardShown() ? SHOW_AFTER_MOTION : SHOW_AFTER_LEAVING)
    }
    update()
  }

  function listen(on: boolean) {
    const visual = window.visualViewport
    if (!visual || on === listening) {
      return
    }
    listening = on
    const method = on ? 'addEventListener' : 'removeEventListener'
    visual[method]('resize', onMotion)
    visual[method]('scroll', onMotion)
    window[method]('scroll', onMotion)
  }

  function onFocusIn(e: FocusEvent) {
    if (!isTypedField(e.target)) {
      return
    }
    listen(true)
    if (onPhone() && pageText(e.target)) {
      if (keyboardShown() && inBar(e.relatedTarget)) {
        showAfter(SHOW_AFTER_SWITCH)
      }
      else if (keyboardShown() || isKeyboardHold(e.relatedTarget)) {
        hideFor(SHOW_AFTER_SWITCH)
      }
      else if (tapping || isKeyboardHold(e.target)) {
        hideFor(SHOW_AFTER_FOCUS)
        if (tappedBar) {
          requestAnimationFrame(() => document.activeElement === e.target && scrollBeforeKeyboard(e.target as HTMLElement))
        }
        else {
          scrollBeforeKeyboard(e.target)
        }
      }
      else {
        scrollBeforeKeyboard(e.target, prefersReducedMotion() ? 'auto' : 'smooth')
      }
    }
    else if (active() && pageText(e.target)) {
      showAfter(SHOW_AFTER_FOCUS)
    }
    update()
  }

  function onFocusOut(e: FocusEvent) {
    checked = undefined
    if (isTypedField(e.relatedTarget)) {
      return
    }
    if (onPhone() && keyboardShown() && !inBar(e.relatedTarget)) {
      hideFor(SHOW_AFTER_LEAVING)
    }
    listen(false)
    inset.value = 0
    cover.hide()
  }

  function reset() {
    clearTimeout(showTimer)
    hidden.value = false
    inset.value = 0
    cover.hide()
  }

  watch(active, now => now || reset())

  onMounted(() => {
    document.addEventListener('mousedown', onMousedown, true)
    document.addEventListener('click', onClick, true)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('mousedown', onMousedown, true)
    document.removeEventListener('click', onClick, true)
    document.removeEventListener('focusin', onFocusIn)
    document.removeEventListener('focusout', onFocusOut)
    clearTimeout(showTimer)
    clearTimeout(handoverTimer)
    clearTimeout(fadeTimer)
    listen(false)
    cover.remove()
  })

  return { inset, hidden }
}
