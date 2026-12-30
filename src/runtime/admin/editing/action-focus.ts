// Moves focus to where it belongs after an action removes its own control.
import { nextTick, watch } from 'vue'
import type { InjectionKey } from 'vue'
import { instancesOf } from './manageable-instances'
import { editorHolding, findInlineEditor } from './inline-editors'
import type Cwa from '#cwa/cwa'

export const ACTION_FOCUS_TIMEOUT_MS = 2000

type Leaving = readonly (Element | null | undefined)[]

export function focusIsLost(leaving: Leaving = []) {
  const active = document.activeElement
  return !active || active === document.body || !active.isConnected || leaving.some(element => !!element?.contains(active))
}

export function focusWhenReady(find: () => { focus: () => void } | null | undefined, leaving: Leaving = []) {
  const until = Date.now() + ACTION_FOCUS_TIMEOUT_MS
  const attempt = () => {
    if (!focusIsLost(leaving)) {
      return
    }
    const target = find()
    if (target) {
      target.focus()
      return
    }
    Date.now() < until && requestAnimationFrame(attempt)
  }
  void nextTick(attempt)
}

export function managerBar() {
  return document.querySelector('[data-testid="manager-bar"]')
}

export function focusableOf(elements: readonly HTMLElement[]) {
  return elements.find(element => element.isConnected && element.tabIndex >= 0)
}

export function componentElement($cwa: Cwa, iri: string) {
  for (const elements of instancesOf($cwa, iri)) {
    const element = focusableOf(elements.value)
    if (element) {
      return element
    }
  }
}

export function focusComponent($cwa: Cwa, iri: string, leaving: Leaving = []) {
  focusWhenReady(() => componentElement($cwa, iri), leaving)
}

export interface FocusedText {
  field?: string
}

export function focusedTextIn($cwa: Cwa, iri: string): FocusedText | undefined {
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || !(active.isContentEditable || active.matches('input, textarea'))) {
    return undefined
  }
  if (!instancesOf($cwa, iri).some(elements => elements.value.some(element => element.contains(active)))) {
    return undefined
  }
  return { field: editorHolding($cwa, active)?.key.field }
}

export function focusText($cwa: Cwa, iri: string, text: FocusedText, leaving: Leaving = []) {
  focusWhenReady(() => (text.field && findInlineEditor($cwa, { iri: () => iri, field: text.field })) || componentElement($cwa, iri), leaving)
}

export function selectWhenShown($cwa: Cwa, iri: string) {
  const isShown = () => instancesOf($cwa, iri).length > 0
  const select = () => $cwa.admin.selectResource(iri)
  void nextTick(() => {
    if (isShown()) {
      select()
      return
    }
    const stop = watch(isShown, (shown) => {
      if (shown) {
        clearTimeout(timer)
        stop()
        select()
      }
    })
    const timer = setTimeout(stop, ACTION_FOCUS_TIMEOUT_MS)
  })
}

export const barActionKey: InjectionKey<() => HTMLElement | undefined> = Symbol('cwa-bar-action')
