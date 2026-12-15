import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type Cwa from '#cwa/cwa'
import { useNuxtApp } from '#app/nuxt'
import { appContainer } from '#cwa/admin/app-container'
import { onInstancesChange } from '#cwa/admin/manageable-instances'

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

  const stopInstances = followsPage ? onInstancesChange($cwa, redrawAfterRender) : undefined
  followsPage && watch(() => [$cwa.resources.displayPageIri.value, $cwa.resources.isLoading.value], redrawAfterRender)

  onMounted(() => {
    $cwa.admin.eventBus.on('redrawFocus', redraw)
    window.addEventListener('resize', redraw)
    captured.forEach(event => window.addEventListener(event, redraw, true))
  })

  onBeforeUnmount(() => {
    frame !== undefined && cancelAnimationFrame(frame)
    stopInstances?.()
    $cwa.admin.eventBus.off('redrawFocus', redraw)
    window.removeEventListener('resize', redraw)
    captured.forEach(event => window.removeEventListener(event, redraw, true))
  })

  return { teleportTarget, redrawCount, redraw, redrawAfterRender }
}
