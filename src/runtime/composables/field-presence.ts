// Reports which field of a resource this tab has focused, for presence, and lists the peers focused on it.
import { computed } from 'vue'
import type { Ref } from 'vue'
import type Cwa from '#cwa/cwa'
import { realtimeView } from '#cwa/resources/realtime-view'
import type { FocusedPeer } from '#cwa/admin/realtime/presence'

export function useFieldPresence($cwa: Cwa, iri: Ref<string | undefined>, field: () => string, owner: string) {
  const realtime = realtimeView($cwa)
  const focusOwner = Symbol(owner)
  const focusedBy = computed<FocusedPeer[]>(() => iri.value && realtime.view.value ? realtime.view.value.focusedBy(iri.value, field()) : [])
  let stopWatchingOutside: (() => void) | undefined

  function focus() {
    const focusIri = iri.value
    focusIri && realtime.load().then(view => view?.focus(focusOwner, focusIri, field()))
  }

  function blur() {
    stopWatchingOutside?.()
    stopWatchingOutside = undefined
    realtime.load().then(view => view?.blur(focusOwner))
  }

  function holds(root: Element, node: EventTarget | Element | null) {
    if (!(node instanceof Node)) {
      return false
    }
    if (root.contains(node)) {
      return true
    }
    const controls = [root, ...root.querySelectorAll('[aria-controls]')].flatMap(control => control.getAttribute('aria-controls')?.split(' ') ?? [])
    return controls.some(id => !!id && !!document.getElementById(id)?.contains(node))
  }

  function watchOutside(root: Element) {
    if (stopWatchingOutside) {
      return
    }
    const outside = (down: Event) => {
      holds(root, down.target) || holds(root, document.activeElement) || blur()
    }
    const focusMoved = (event: Event) => {
      holds(root, event.target) || (event.target instanceof Node && event.target.contains(root)) || blur()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', focusMoved, true)
    stopWatchingOutside = () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', focusMoved, true)
    }
  }

  const focusListeners = {
    onFocusin: () => focus(),
    onFocusout: (event: FocusEvent) => {
      const root = event.currentTarget as Element
      if (!holds(root, event.relatedTarget)) {
        blur()
      }
      else if (!root.contains(event.relatedTarget as Node)) {
        watchOutside(root)
      }
    },
    onPointerdown: (event: PointerEvent) => {
      focus()
      watchOutside(event.currentTarget as Element)
    },
  }

  return { focus, blur, focusedBy, focusListeners }
}
