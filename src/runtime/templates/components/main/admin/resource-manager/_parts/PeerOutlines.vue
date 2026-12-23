<!-- Outlines the components other editors are in, with their name flags and dots. -->
<script setup lang="ts">
import { pageOffset } from '#cwa/admin/editing/page-offset'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, toValue, watch } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { boundsOf, instancesOf } from '#cwa/admin/editing/manageable-instances'
import { useOverlayLayer } from '#cwa/admin/editing/overlay-layer'
import { peerColour, peerName, usePresence } from '#cwa/admin/realtime/presence'
import type { PresencePeer, PresenceVersion } from '#cwa/admin/realtime/presence'
import { otherVersionNote, otherVersionPart } from '#cwa/admin/realtime/other-version'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import { useFreshFlags } from '#cwa/admin/realtime/presence-flags'
import { placeRemoteCaretLabels } from '#cwa/admin/realtime/remote-caret-labels'

const $cwa = useCwa()
const { teleportTarget, redrawCount, redraw, redrawAfterRender } = useOverlayLayer($cwa, { captured: ['scroll'] })
const { onThisPage, elsewhere, versionOf } = usePresence($cwa)
const hovered = ref<string[]>([])
const textAnchor = shallowRef<Node | null>()
const HEADER_PX = 72
const HEADER_CLEARANCE_PX = 96
const SELECTED_CLEARANCE_PX = 104
const DOT_RADIUS_PX = 7
const DOT_OUTSET_PX = 5
const FLAG_GAP_PX = 9
const INSIDE_FLAG_PX = 24
const FLAG_CLASSES = 'cwa:admin-font cwa:absolute cwa:px-1.5 cwa:py-0.5 cwa:max-w-60 cwa:truncate cwa:whitespace-nowrap cwa:text-xs cwa:font-medium cwa:text-dark cwa:transition-opacity cwa:duration-300'
const REACHED = 'data-cwa-peers'

const peersByIri = computed(() => {
  const byIri: Record<string, PresencePeer[]> = {}
  for (const peer of [...onThisPage.value, ...elsewhere.value.filter(peer => peer.field)]) {
    const iri = peer.component ?? peer.componentPosition
    if (!iri || peer.state === 'idle') {
      continue
    }
    const key = Object.keys(byIri).find(existing => $cwa.resources.findAllPublishableIris(existing).includes(iri)) ?? iri
    ;(byIri[key] ??= []).push(peer)
  }
  return byIri
})

const fresh = useFreshFlags(() => Object.fromEntries(Object.entries(peersByIri.value).map(([iri, peers]) => [
  iri,
  JSON.stringify(peers.map(peer => [peer.clientId, peer.state, peer.field, peer.component, peer.componentPosition, peer.version])),
])))

function selectionVersion(iri: string): PresenceVersion | undefined {
  const current = $cwa.admin.resourceStackManager.currentIri.value
  if (!current) {
    return
  }
  if (getResourceTypeFromIri(current) === CwaResourceTypes.COMPONENT) {
    return versionOf(current)
  }
  return versionOf(iri) && 'draft'
}

function labelOf(peers: PresencePeer[], mine?: PresenceVersion) {
  const other = (peer: PresencePeer) => mine && peer.version && peer.version !== mine ? peer.version : undefined
  const people = new Map<string, { name: string, editing: boolean, version: PresenceVersion | undefined }>()
  for (const peer of peers) {
    const person = people.get(peer.user.id) ?? { name: peerName(peer.user.name, peer.isSelf), editing: false, version: other(peer) }
    person.editing ||= peer.state === 'editing'
    person.version &&= other(peer)
    people.set(peer.user.id, person)
  }
  const list = [...people.values()]
  const theirs = list[0]?.version
  if (theirs && list.every(person => person.version)) {
    return otherVersionNote(peers, theirs)!
  }
  const names = list.map(person => person.name)
  if (list.length === 1) {
    return list[0]!.editing ? `${names[0]} is editing` : names[0]!
  }
  if (list.every(person => person.editing && !person.version)) {
    return `${names.slice(0, -1).join(', ')} and ${names.at(-1)} are editing`
  }
  return list.map(person => person.version ? `${person.name} (${otherVersionPart(person.editing, person.version)})` : person.editing ? `${person.name} (editing)` : person.name).join(', ')
}

type Bounds = NonNullable<ReturnType<typeof boundsOf>>

const selectedElements = computed(() => {
  const item = $cwa.admin.resourceStackManager.currentStackItem.value
  return item ? [toValue(item.domElements) ?? [], ...instancesOf($cwa, item.iri).map(instance => instance.value)] : []
})

const textSelected = computed(() => !!textAnchor.value && selectedElements.value.flat().some(element => element.contains(textAnchor.value!)))

function dotAt(bounds: Bounds, peer: PresencePeer) {
  const top = Number.parseFloat(bounds.top)
  const page = pageOffset()
  const stuck = Math.min(page.y + HEADER_PX + DOT_RADIUS_PX + 2, top + Number.parseFloat(bounds.height))
  return {
    top: `${Math.max(top - DOT_OUTSET_PX, stuck)}px`,
    left: `${Math.max(Number.parseFloat(bounds.left) - DOT_OUTSET_PX, page.x + DOT_RADIUS_PX)}px`,
    backgroundColor: peerColour(peer),
  }
}

function dotsOf(elements: HTMLElement[], bounds: Bounds, peers: PresencePeer[]) {
  const unplaced = new Set(peers)
  const dots = elements.flatMap(element => [...element.querySelectorAll?.<HTMLElement>('[data-cwa-peer-field]') ?? []]).flatMap((field) => {
    const here = peers.filter(peer => field.dataset.cwaPeerField!.split(' ').includes(peer.clientId))
    const fieldBounds = boundsOf([field])
    if (!here.length || !fieldBounds || !field.getClientRects().length) {
      return []
    }
    here.forEach(peer => unplaced.delete(peer))
    return [dotAt(fieldBounds, here[0]!)]
  })
  const [first] = unplaced
  return first ? [dotAt(bounds, first), ...dots] : dots
}

function selectedFlagAt(bounds: Bounds) {
  const top = Number.parseFloat(bounds.top)
  const page = pageOffset()
  const inside = top - page.y < SELECTED_CLEARANCE_PX
  const left = Math.max(Number.parseFloat(bounds.left), page.x + DOT_RADIUS_PX * 2) + 4
  const room = page.x + document.documentElement.clientWidth - left
  return {
    top: `${inside ? top + 2 : top - FLAG_GAP_PX}px`,
    left: `${left}px`,
    transform: `translate(min(0px, calc(${room}px - 100%)), ${inside ? '0' : '-100%'})`,
  }
}

const reached = computed(() => {
  void redrawCount.value
  const selected = selectedElements.value.map(elements => JSON.stringify(boundsOf(elements)))
  return Object.entries(peersByIri.value).flatMap(([iri, all]) => {
    const faded = !fresh.has(iri) && !hovered.value.includes(iri)
    return instancesOf($cwa, iri).flatMap((instance) => {
      const elements = instance.value
      const bounds = boundsOf(elements)
      const isSelected = !!bounds && selected.includes(JSON.stringify(bounds))
      const peers = isSelected ? all : all.filter(peer => onThisPage.value.includes(peer))
      return bounds && peers.length ? [{ elements, bounds, isSelected, peers, colour: peerColour(peers[0]!), label: labelOf(peers, isSelected ? selectionVersion(iri) : undefined), faded }] : []
    })
  })
})

const outlines = computed(() => reached.value.filter(({ isSelected }) => !isSelected).map(({ bounds, colour, label, faded }) => ({
  style: { ...bounds, outlineColor: colour },
  colour,
  label,
  faded,
  inside: Number.parseFloat(bounds.top) - pageOffset().y < HEADER_CLEARANCE_PX,
})))

const selectedMarks = computed(() => textSelected.value
  ? []
  : reached.value.filter(({ isSelected }) => isSelected).map(({ elements, bounds, peers, colour, label, faded }) => ({
      dots: dotsOf(elements, bounds, peers),
      flag: { ...selectedFlagAt(bounds), backgroundColor: colour },
      label,
      faded,
    })))

let marked = new Map<HTMLElement, string>()

function markReached(wanted: Map<HTMLElement, string>) {
  marked.forEach((_, element) => wanted.has(element) || element.removeAttribute(REACHED))
  wanted.forEach((value, element) => element.getAttribute(REACHED) === value || element.setAttribute(REACHED, value))
  marked = wanted
}

watch(reached, all => markReached(new Map(all.flatMap(({ elements, isSelected }) => elements
  .filter(element => element.nodeType === 1)
  .map(element => [element, isSelected ? 'selected' : ''] as const)))), { immediate: true, flush: 'post' })

function placeCaretLabels() {
  const hasFlag = reached.value.some(({ isSelected }) => isSelected)
  for (const elements of selectedElements.value) {
    const top = Number.parseFloat(boundsOf(elements)?.top ?? '0') - pageOffset().y
    placeRemoteCaretLabels(elements, Math.max(HEADER_PX, hasFlag && top < SELECTED_CLEARANCE_PX ? top + INSIDE_FLAG_PX : 0))
  }
}

const edits = new MutationObserver(placeCaretLabels)

watch(selectedElements, (all) => {
  edits.disconnect()
  all.flat().forEach(element => edits.observe(element, { childList: true, characterData: true, subtree: true }))
}, { immediate: true })

watch([reached, selectedElements], placeCaretLabels, { immediate: true, flush: 'post' })

function onSelectionChange() {
  const selection = document.getSelection()
  textAnchor.value = selection?.isCollapsed ? undefined : selection?.anchorNode
}

function onMouseOver(event: MouseEvent) {
  if (event.target instanceof Element && event.target.closest('[data-cwa-draft-marker]')) {
    return
  }
  const target = event.target as Node
  const now = Object.keys(peersByIri.value).filter(iri => instancesOf($cwa, iri).some(instance => instance.value.some(element => element.contains(target))))
  if (now.join(' ') !== hovered.value.join(' ')) {
    hovered.value = now
  }
}

const resizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(redraw)
let observed: HTMLElement[] = []
watch(() => {
  void redrawCount.value
  return Object.keys(peersByIri.value).flatMap(iri => instancesOf($cwa, iri).flatMap(instance => instance.value))
}, (elements) => {
  if (!resizes || (elements.length === observed.length && elements.every((element, index) => element === observed[index]))) {
    return
  }
  resizes.disconnect()
  observed = elements
  ;[document.body, ...elements].forEach(element => element.nodeType === 1 && resizes.observe(element))
}, { immediate: true })

watch(() => [peersByIri.value, selectedElements.value], redrawAfterRender)

onMounted(() => {
  document.addEventListener('mouseover', onMouseOver)
  document.addEventListener('selectionchange', onSelectionChange)
  document.fonts?.addEventListener('loadingdone', redraw)
})

onBeforeUnmount(() => {
  resizes?.disconnect()
  document.removeEventListener('mouseover', onMouseOver)
  document.removeEventListener('selectionchange', onSelectionChange)
  document.fonts?.removeEventListener('loadingdone', redraw)
  edits.disconnect()
  markReached(new Map())
})
</script>

<template>
  <Teleport
    v-if="outlines.length"
    :to="teleportTarget"
  >
    <div
      v-for="(outline, index) of outlines"
      :key="index"
      :style="outline.style"
      data-cwa-peer-outline
      data-testid="peer-outline"
      class="cwa:absolute cwa:z-peer-outline cwa:outline-2 cwa:outline-solid cwa:outline-offset-1 cwa:pointer-events-none cwa:rounded-[1px]"
    >
      <span
        data-testid="peer-flag"
        :data-faded="outline.faded || undefined"
        :style="{ backgroundColor: outline.colour }"
        :class="[FLAG_CLASSES, outline.faded ? 'cwa:opacity-0' : 'cwa:opacity-100', outline.inside ? 'cwa:top-0 cwa:rounded-b-sm' : 'cwa:bottom-full cwa:mb-px cwa:rounded-t-sm']"
        class="cwa:left-0"
      >{{ outline.label }}</span>
    </div>
  </Teleport>
  <Teleport
    v-if="selectedMarks.length"
    :to="teleportTarget"
  >
    <div
      v-for="(mark, index) of selectedMarks"
      :key="index"
      data-cwa-peer-outline
      data-testid="selected-peers"
      class="cwa:absolute cwa:top-0 cwa:left-0 cwa:z-peer-flag cwa:pointer-events-none"
    >
      <span
        v-for="(dot, dotIndex) of mark.dots"
        :key="dotIndex"
        :style="dot"
        data-testid="peer-dot"
        class="cwa:absolute cwa:size-2.5 cwa:-translate-1/2 cwa:rounded-full cwa:ring-2 cwa:ring-surface"
      />
      <span
        data-testid="peer-flag"
        :data-faded="mark.faded || undefined"
        :style="mark.flag"
        :class="[FLAG_CLASSES, mark.faded ? 'cwa:opacity-0' : 'cwa:opacity-100']"
        class="cwa:w-max cwa:rounded-sm"
      >{{ mark.label }}</span>
    </div>
  </Teleport>
</template>
