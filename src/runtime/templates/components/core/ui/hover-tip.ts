// Open state for a tooltip that shows on mouse hover and hides after a short delay.
import { ref } from 'vue'

const HIDE_DELAY_MS = 150

export function useHoverTip() {
  const open = ref(false)
  let hiding: ReturnType<typeof setTimeout> | undefined

  function show() {
    clearTimeout(hiding)
    open.value = true
  }

  function hide() {
    clearTimeout(hiding)
    open.value = false
  }

  function onPointerenter(event: PointerEvent) {
    event.pointerType === 'mouse' && show()
  }

  function onPointerleave(event: PointerEvent) {
    if (event.pointerType !== 'mouse') {
      return
    }
    clearTimeout(hiding)
    hiding = setTimeout(hide, HIDE_DELAY_MS)
  }

  return { open, show, hide, onPointerenter, onPointerleave }
}
