<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, toValue, useTemplateRef, watch } from 'vue'
import type { Ref } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { boundsOf, instancesAt } from '#cwa/admin/manageable-instances'
import { useCloneMode } from '#cwa/admin/clone-mode'
import { movablePosition, slideAfter } from '#cwa/admin/move-handle'
import { pageFieldAt, pageFieldControl } from '#cwa/admin/page-fields'
import { useReorderUndo } from '#cwa/admin/reorder-undo'
import { toneBehind } from '#cwa/admin/save-outline'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import MoveHandle from '#cwa/templates/components/main/admin/resource-manager/MoveHandle.vue'
import { useNuxtApp } from '#app/nuxt'

interface Hovered {
  elements: Ref<HTMLElement[]>
  component?: { iri: string, element: HTMLElement }
}

const HANDLE_GRACE_MS = 200

const $cwa = useCwa()
const teleportTarget: Element | string = useNuxtApp().vueApp._container ?? 'body'
const { target: cloneTarget, source: cloneSource } = useCloneMode($cwa)
const { offer } = useReorderUndo($cwa)
const handle = useTemplateRef('handle')
const hovered = shallowRef<Hovered>()
const focused = shallowRef<Ref<HTMLElement[]>>()
const focusKey = ref(0)
const dragged = ref<string>()
const hoverKey = ref(0)
const redrawCount = ref(0)
const pointerHovers = typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches

function innermostComponentAt(node: Node): Hovered | undefined {
  let innermost: { iri: string, element: HTMLElement, elements: Ref<HTMLElement[]> } | undefined
  for (const { iri, elements } of instancesAt($cwa, node)) {
    if (getResourceTypeFromIri(iri) !== CwaResourceTypes.COMPONENT) {
      continue
    }
    const element = elements.value.find(candidate => candidate.contains(node))!
    if (!innermost || innermost.element.contains(element)) {
      innermost = { iri, element, elements }
    }
  }
  return innermost && { elements: innermost.elements, component: { iri: innermost.iri, element: innermost.element } }
}

const markedElements = new WeakMap<HTMLElement, Ref<HTMLElement[]>>()

function clickableAt(node: Node): Hovered | undefined {
  const marked = cloneSource.value ? undefined : pageFieldAt($cwa, node)
  if (!marked) {
    return innermostComponentAt(node)
  }
  if (pageFieldControl(marked, node as Element).ownControl) {
    return
  }
  markedElements.has(marked) || markedElements.set(marked, shallowRef([marked]))
  return { elements: markedElements.get(marked)! }
}

let leaving: ReturnType<typeof setTimeout> | undefined
let next: Hovered | undefined

function stay() {
  clearTimeout(leaving)
  leaving = undefined
}

function setHovered(now: Hovered | undefined) {
  stay()
  hovered.value = now
  hoverKey.value++
}

function onMouseOver(event: MouseEvent) {
  if (handle.value?.isHeld() || (event.target instanceof Element && event.target.closest('[data-cwa-draft-marker]'))) {
    return
  }
  if (event.target instanceof Element && event.target.closest('[data-cwa-move-handle]')) {
    stay()
    return
  }
  const now = event.target instanceof Node ? clickableAt(event.target) : undefined
  if (now?.elements === hovered.value?.elements) {
    stay()
    return
  }
  if (!handle.value?.outside) {
    setHovered(now)
    return
  }
  next = now
  leaving ??= setTimeout(() => setHovered(next), HANDLE_GRACE_MS)
}

function onMouseOut(event: MouseEvent) {
  if (!event.relatedTarget && !handle.value?.isHeld()) {
    setHovered(undefined)
  }
}

function onFocusIn(event: FocusEvent) {
  const target = event.target
  focused.value = target instanceof HTMLElement && target.matches(':focus-visible')
    ? instancesAt($cwa, target).find(({ iri, elements }) => getResourceTypeFromIri(iri) === CwaResourceTypes.COMPONENT && elements.value.includes(target))?.elements
    : undefined
  focusKey.value++
}

function onFocusOut() {
  focused.value = undefined
}

function overlaps(elements: HTMLElement[], others: readonly HTMLElement[] | undefined) {
  return !!others?.length && elements.some(element => others.includes(element))
}

function selectedElements() {
  const selected = $cwa.admin.resourceStackManager.currentStackItem.value
  return selected && getResourceTypeFromIri(selected.iri) !== CwaResourceTypes.COMPONENT_GROUP ? toValue(selected.domElements) : undefined
}

function boxOf(elements: HTMLElement[] | undefined) {
  void redrawCount.value
  if (!elements?.length || overlaps(elements, selectedElements()) || overlaps(elements, cloneTarget.value)) {
    return
  }
  return boundsOf(elements)
}

const outline = computed(() => boxOf(hovered.value?.elements.value))

const outlined = computed(() => outline.value ? hovered.value?.elements.value ?? [] : [])

const focusOutline = computed(() => focused.value === hovered.value?.elements && outline.value ? undefined : boxOf(focused.value?.value))

const outlines = computed(() => [
  ...outline.value && !dragged.value ? [{ testid: 'hover-outline', key: `hover-${hoverKey.value}`, box: outline.value, elements: outlined.value }] : [],
  ...focusOutline.value ? [{ testid: 'focus-outline', key: `focus-${focusKey.value}`, box: focusOutline.value, elements: focused.value!.value }] : [],
].map(({ elements, ...drawn }) => ({ ...drawn, tone: toneBehind(elements[0]?.parentElement ?? undefined) })))

const movable = computed(() => {
  void redrawCount.value
  const component = hovered.value?.component
  if (!component?.element.isConnected || !outline.value || cloneSource.value) {
    return
  }
  const movable = movablePosition($cwa, component.iri, component.element)
  return movable && { movable, element: component.element }
})

function setDragged(positionIri: string | undefined) {
  dragged.value = positionIri
  document.documentElement.toggleAttribute('data-cwa-reordering', !!positionIri)
}

watch(dragged, (positionIri, _, onCleanup) => {
  const elements = positionIri ? outlined.value : []
  elements.forEach(element => element.setAttribute('data-cwa-reorder-held', ''))
  onCleanup(() => elements.forEach(element => element.removeAttribute('data-cwa-reorder-held')))
}, { flush: 'sync' })

async function reorder(target: NonNullable<typeof movable.value>, index: number) {
  document.documentElement.setAttribute('data-cwa-reordering', '')
  await slideAfter($cwa, target.movable, target.element, () => $cwa.admin.eventBus.emit('reorder', { positionIri: target.movable.positionIri, location: index + 1 }))
  dragged.value || document.documentElement.removeAttribute('data-cwa-reordering')
  $cwa.admin.emitRedraw()
}

function onMoved({ from, to }: { from: number, to: number }) {
  const target = movable.value!
  setHovered(undefined)
  void reorder(target, to)
  offer(target.movable.groupIri, () => reorder(target, from))
}

watch(outlined, (elements, _, onCleanup) => {
  for (const element of elements) {
    element.setAttribute('data-cwa-hovered', '')
  }
  onCleanup(() => {
    for (const element of elements) {
      element.removeAttribute('data-cwa-hovered')
    }
  })
}, { immediate: true })

function redraw() {
  redrawCount.value++
}

onMounted(() => {
  document.addEventListener('focusin', onFocusIn)
  document.addEventListener('focusout', onFocusOut)
  window.addEventListener('scroll', redraw, true)
  window.addEventListener('resize', redraw)
  $cwa.admin.eventBus.on('redrawFocus', redraw)
  if (!pointerHovers) {
    return
  }
  document.addEventListener('mouseover', onMouseOver)
  document.addEventListener('mouseout', onMouseOut)
})

onBeforeUnmount(() => {
  stay()
  document.removeEventListener('focusin', onFocusIn)
  document.removeEventListener('focusout', onFocusOut)
  document.removeEventListener('mouseover', onMouseOver)
  document.removeEventListener('mouseout', onMouseOut)
  window.removeEventListener('scroll', redraw, true)
  window.removeEventListener('resize', redraw)
  $cwa.admin.eventBus.off('redrawFocus', redraw)
})
</script>

<template>
  <Teleport
    v-if="outline || focusOutline"
    :to="teleportTarget"
  >
    <div
      v-for="drawn in outlines"
      :key="drawn.key"
      :style="drawn.box"
      :class="drawn.tone === 'dark' ? 'cwa:outline-accent-fg' : 'cwa:outline-accent'"
      data-cwa-hover-outline
      :data-testid="drawn.testid"
      class="cwa:absolute cwa:z-peer-outline cwa:outline-1 cwa:outline-dashed cwa:outline-offset-4 cwa:pointer-events-none cwa:rounded-[3px] cwa:motion-safe:animate-[cwa-line-in_150ms_ease-out]"
    />
    <MoveHandle
      v-if="movable"
      :key="movable.movable.positionIri"
      ref="handle"
      v-bind="movable"
      :redraw-count="redrawCount"
      @dragging="setDragged"
      @moved="onMoved"
    />
  </Teleport>
</template>
