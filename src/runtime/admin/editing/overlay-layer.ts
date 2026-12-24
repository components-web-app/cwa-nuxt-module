// Teleport target and redraw signal for outlines drawn over the page.
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type Cwa from '#cwa/cwa'
import { useNuxtApp } from '#app/nuxt'
import { appContainer } from '#cwa/admin/editing/app-container'
import { allInstances } from '#cwa/admin/editing/manageable-instances'

export interface OverlayLayerOptions {
  followsPage?: boolean
  captured?: readonly string[]
}

export interface OverlayLayer {
  teleportTarget: HTMLElement | 'body'
  redrawCount: Readonly<Ref<number>>
  redraw: () => void
  redrawAfterRender: () => void
}

export function useOverlayLayer($cwa: Cwa, { followsPage = true, captured = [] }: OverlayLayerOptions = {}): OverlayLayer {
  const teleportTarget = appContainer(useNuxtApp().vueApp) ?? 'body'
  const redrawCount = ref(0)
  let frame: number | undefined

  function redraw() {
    redrawCount.value++
  }

  function redrawAfterRender() {
    redraw()
    void nextTick(() => {
      frame !== undefined && cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = undefined
        redraw()
      })
    })
  }

  followsPage && watch(() => allInstances($cwa), redrawAfterRender)
  followsPage && watch(() => [$cwa.resources.displayPageIri.value, $cwa.resources.isLoading.value], redrawAfterRender)

  let stopRedraw: (() => void) | undefined
  onMounted(() => {
    stopRedraw = $cwa.admin.onRedrawFocus(redraw)
    window.addEventListener('resize', redraw)
    captured.forEach(event => window.addEventListener(event, redraw, true))
  })

  onBeforeUnmount(() => {
    frame !== undefined && cancelAnimationFrame(frame)
    stopRedraw?.()
    window.removeEventListener('resize', redraw)
    captured.forEach(event => window.removeEventListener(event, redraw, true))
  })

  return { teleportTarget, redrawCount, redraw, redrawAfterRender }
}
