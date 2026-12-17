// A downward drag or flick that slides a sheet or the manager bar away, springing back when it is too short.
import { ref, watch } from 'vue'

const SLOP = 6
const FLICK = 0.5

export function useSwipeDown(element: () => HTMLElement | undefined, onSwipe: () => void) {
  const offset = ref<number>()
  const dragging = ref(false)
  const sliding = ref(false)
  let gesture: { id: number, startY: number, lastY: number, lastAt: number, velocity: number } | undefined
  let swallowClick = false

  function start(event: PointerEvent, blocked = false) {
    swallowClick = false
    if (blocked || !event.isPrimary || event.button !== 0) {
      return
    }
    gesture = { id: event.pointerId, startY: event.clientY, lastY: event.clientY, lastAt: performance.now(), velocity: 0 }
  }

  function begin() {
    dragging.value = true
    sliding.value = false
    element()?.setPointerCapture?.(gesture!.id)
  }

  function move(event: PointerEvent) {
    if (!gesture || event.pointerId !== gesture.id) {
      return
    }
    const distance = event.clientY - gesture.startY
    if (!dragging.value) {
      if (distance < -SLOP) {
        gesture = undefined
        return
      }
      if (distance <= SLOP) {
        return
      }
      begin()
    }
    const at = performance.now()
    gesture.velocity = at > gesture.lastAt ? (event.clientY - gesture.lastY) / (at - gesture.lastAt) : gesture.velocity
    gesture.lastY = event.clientY
    gesture.lastAt = at
    offset.value = Math.max(0, distance)
  }

  function end(event: PointerEvent, reducedMotion: boolean) {
    if (!gesture || event.pointerId !== gesture.id) {
      return
    }
    const { velocity } = gesture
    gesture = undefined
    if (!dragging.value) {
      return
    }
    dragging.value = false
    const moved = offset.value ?? 0
    swallowClick = moved > SLOP
    const height = element()?.getBoundingClientRect().height ?? 0
    if (event.type === 'pointerup' && (moved > Math.max(80, height * 0.25) || velocity > FLICK)) {
      onSwipe()
      return
    }
    if (reducedMotion) {
      offset.value = 0
      return
    }
    sliding.value = true
    offset.value = 0
  }

  function reset() {
    gesture = undefined
    offset.value = undefined
    sliding.value = false
    dragging.value = false
  }

  function onClickCapture(event: MouseEvent) {
    if (swallowClick) {
      swallowClick = false
      event.preventDefault()
      event.stopPropagation()
    }
  }

  watch(element, (current, previous) => {
    previous instanceof HTMLElement && previous.removeEventListener('click', onClickCapture, true)
    current instanceof HTMLElement && current.addEventListener('click', onClickCapture, true)
  }, { flush: 'post' })

  return { offset, dragging, sliding, start, move, end, reset }
}
