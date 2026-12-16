<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, toValue, useId, watch } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { allInstances, boundsOf, onInstancesChange } from '#cwa/admin/manageable-instances'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { CwaResourceTypes, getPublishedResourceState, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import InfoTooltip from '#cwa/templates/components/core/ui/InfoTooltip.vue'
import { useHoverTip } from '#cwa/templates/components/core/ui/hover-tip'
import { useNuxtApp } from '#app/nuxt'

const RADIUS_PX = 7
const REDRAW_EVENTS = ['scroll', 'resize', 'transitionend', 'animationend']

const $cwa = useCwa()
const teleportTarget: Element | string = useNuxtApp().vueApp._container ?? 'body'
const { open, hide, onPointerenter, onPointerleave } = useHoverTip()
const redrawCount = ref(0)
const hovered = shallowRef<{ id: string, dot: HTMLElement }>()
const idPrefix = useId()
const ids = new WeakMap<object, string>()
let lastId = 0

function idOf(instance: object) {
  const id = ids.get(instance) ?? `${idPrefix}-${++lastId}`
  ids.set(instance, id)
  return id
}

function isSelected(elements: HTMLElement[]) {
  const item = $cwa.admin.resourceStackManager.currentStackItem.value
  if (!item || getResourceTypeFromIri(item.iri) === CwaResourceTypes.COMPONENT_GROUP) {
    return false
  }
  return toValue(item.domElements)?.some(element => elements.includes(element))
}

const drafts = computed(() => {
  void redrawCount.value
  return allInstances($cwa).flatMap(({ iri, elements: instance }) => {
    const data = getResourceTypeFromIri(iri) === CwaResourceTypes.COMPONENT ? $cwa.resources.getResource(iri).value?.data : undefined
    const elements = instance.value
    if (!data || getPublishedResourceState({ data }) !== false || isSelected(elements)) {
      return []
    }
    const scheduledFor = formatDateTime(data._metadata?.publishable?.publishedAt)
    return [{
      id: idOf(instance),
      elements,
      scheduled: !!scheduledFor,
      text: scheduledFor ? `Draft, scheduled to go live on ${scheduledFor}.` : 'Draft. Visitors don\'t see this version.',
    }]
  })
})

function isClipped(element: HTMLElement, x: number, y: number) {
  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(parent)
    const box = parent.getBoundingClientRect()
    if ((overflowX !== 'visible' && (x < box.left || x > box.right)) || (overflowY !== 'visible' && (y < box.top || y > box.bottom))) {
      return true
    }
  }
  return false
}

const dots = computed(() => {
  void redrawCount.value
  return drafts.value.flatMap((draft) => {
    const shown = draft.elements.filter(element => element.isConnected && element.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
    const bounds = boundsOf(shown)
    if (!bounds) {
      return []
    }
    const right = Number.parseFloat(bounds.left) + Number.parseFloat(bounds.width)
    const top = Number.parseFloat(bounds.top)
    if (isClipped(shown[0]!, right - window.scrollX - 1, top - window.scrollY + 1)) {
      return []
    }
    const reachesEdge = right - window.scrollX + RADIUS_PX > document.documentElement.clientWidth
    return [{ ...draft, target: shown[0]!, style: { top: `${top + RADIUS_PX}px`, left: `${reachesEdge ? right - RADIUS_PX : right}px` } }]
  })
})

const tip = computed(() => dots.value.find(dot => dot.id === hovered.value?.id)?.text)

watch(tip, text => !text && hide())

function enter(event: PointerEvent, id: string, target: HTMLElement) {
  hovered.value = { id, dot: event.currentTarget as HTMLElement }
  event.pointerType === 'mouse' && target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
  onPointerenter(event)
}

function select(target: HTMLElement) {
  hide()
  $cwa.admin.resourceStackManager.selectFromModule(() => target.dispatchEvent(new Event('click', { bubbles: true, cancelable: true })))
}

function openStack(event: MouseEvent, target: HTMLElement) {
  hide()
  const { clientX, clientY } = event
  const unhandled = target.dispatchEvent(new MouseEvent('contextmenu', { clientX, clientY, button: 2, bubbles: true, cancelable: true }))
  !unhandled && event.preventDefault()
}

const described = new Map<HTMLElement, string>()

function describe(wanted: Map<HTMLElement, string>) {
  for (const [element, id] of described) {
    if (wanted.get(element) !== id) {
      element.removeAttribute('aria-describedby')
      described.delete(element)
    }
  }
  for (const [element, id] of wanted) {
    if (!element.hasAttribute('aria-describedby')) {
      element.setAttribute('aria-describedby', id)
      described.set(element, id)
    }
  }
}

watch(dots, () => describe(new Map(dots.value.flatMap(dot => dot.elements.map(element => [element, dot.id] as const)))), { immediate: true, flush: 'post' })

function redraw() {
  redrawCount.value++
}

let frame: number | undefined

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

const stopInstances = onInstancesChange($cwa, redrawAfterRender)

const resizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(redraw)
let observed: HTMLElement[] = []
watch(() => drafts.value.flatMap(draft => draft.elements), (elements) => {
  if (!resizes || (observed.length && elements.length === observed.length - 1 && elements.every((element, index) => element === observed[index + 1]))) {
    return
  }
  resizes.disconnect()
  observed = [document.body, ...elements]
  observed.forEach(element => resizes.observe(element))
}, { immediate: true })

watch(() => [$cwa.resources.displayPageIri.value, $cwa.resources.isLoading.value], redrawAfterRender)

onMounted(() => {
  $cwa.admin.eventBus.on('redrawFocus', redraw)
  REDRAW_EVENTS.forEach(event => window.addEventListener(event, redraw, true))
})

onBeforeUnmount(() => {
  frame !== undefined && cancelAnimationFrame(frame)
  resizes?.disconnect()
  stopInstances()
  hide()
  describe(new Map())
  $cwa.admin.eventBus.off('redrawFocus', redraw)
  REDRAW_EVENTS.forEach(event => window.removeEventListener(event, redraw, true))
})
</script>

<template>
  <Teleport
    v-if="dots.length"
    :to="teleportTarget"
  >
    <div
      v-for="dot of dots"
      :key="dot.id"
      :style="dot.style"
      aria-hidden="true"
      data-cwa-draft-marker
      data-testid="draft-marker"
      :data-scheduled="dot.scheduled || undefined"
      class="cwa:absolute cwa:z-peer-outline cwa:size-2.5 cwa:-translate-1/2 cwa:cursor-pointer cwa:rounded-full cwa:ring-2 cwa:ring-surface cwa:select-none"
      :class="dot.scheduled ? 'cwa:bg-accent-fg' : 'cwa:bg-warning'"
      @pointerenter="enter($event, dot.id, dot.target)"
      @pointerleave="onPointerleave"
      @click.stop="select(dot.target)"
      @contextmenu.stop="openStack($event, dot.target)"
    >
      <span
        :id="dot.id"
        class="cwa:sr-only"
      >{{ dot.text }}</span>
    </div>
  </Teleport>
  <InfoTooltip
    v-if="tip"
    v-model:open="open"
    :text="tip"
    :reference="hovered?.dot"
    data-testid="draft-marker-tooltip"
    @pointerenter="onPointerenter"
    @pointerleave="onPointerleave"
  />
</template>
