// Tracks whether a row can scroll sideways either way, and scrolls it a step.
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Ref } from 'vue'
import { prefersReducedMotion } from './sheet-media'

export type ScrollDirection = -1 | 1

export const SCROLL_STEP = 0.8

export const FADE_PX = 40

export function useScrollOverflow(element: Readonly<Ref<HTMLElement | null | undefined>>) {
  const start = ref(false)
  const end = ref(false)
  let observer: ResizeObserver | undefined
  let observed: HTMLElement | undefined

  function measure() {
    const el = element.value
    if (!el) {
      return
    }
    start.value = el.scrollLeft > 1
    end.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
  }

  function step(direction: ScrollDirection) {
    const el = element.value
    el?.scrollBy({ left: direction * el.clientWidth * SCROLL_STEP, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }

  function reveal(child: HTMLElement) {
    const el = element.value
    if (!el) {
      return
    }
    const left = child.offsetLeft
    const right = left + child.offsetWidth
    const from = el.scrollLeft
    let to = from
    if (left - FADE_PX < from) {
      to = Math.max(0, left - FADE_PX)
    }
    else if (right + FADE_PX > from + el.clientWidth) {
      to = right + FADE_PX - el.clientWidth
    }
    if (to !== from) {
      el.scrollTo({ left: to, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    }
  }

  onMounted(() => {
    observed = element.value ?? undefined
    if (!observed) {
      return
    }
    observed.addEventListener('scroll', measure, { passive: true })
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure)
      observer.observe(observed)
    }
    measure()
  })

  onBeforeUnmount(() => {
    observed?.removeEventListener('scroll', measure)
    observer?.disconnect()
  })

  return { start, end, measure, step, reveal }
}
