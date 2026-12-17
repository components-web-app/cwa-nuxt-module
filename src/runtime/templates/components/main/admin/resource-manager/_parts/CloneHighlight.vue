<!-- Outlines the clone or move source's instances, the chosen target and the placed position. -->
<script setup lang="ts">
import { computed, watch } from 'vue'
import { useCwa } from '#imports'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'
import { boundsOf, instancesOf } from '#cwa/admin/editing/manageable-instances'
import { useOverlayLayer } from '#cwa/admin/editing/overlay-layer'

const $cwa = useCwa()
const { teleportTarget, redrawCount, redrawAfterRender } = useOverlayLayer($cwa)
const { source, placed, target } = useCloneMode($cwa)
const instances = computed(() => {
  void redrawCount.value
  return instancesOf($cwa, source.value?.iri)
})
const originElements = computed(() => {
  void redrawCount.value
  return instancesOf($cwa, source.value?.positionIri).flatMap(instance => instance.value)
})
const placedInstances = computed(() => {
  void redrawCount.value
  return instancesOf($cwa, placed.value)
})

function isOrigin(elements: HTMLElement[]) {
  return elements.some(element => originElements.value.some(origin => origin.contains(element)))
}

const highlights = computed(() => {
  return instances.value
    .map(instance => ({ style: boundsOf(instance.value), origin: isOrigin(instance.value) }))
    .filter(highlight => !!highlight.style)
})

const placedHighlights = computed(() => {
  return placedInstances.value.map(instance => boundsOf(instance.value)).filter(style => !!style)
})

const targetHighlight = computed(() => {
  void redrawCount.value
  return target.value && boundsOf([...target.value])
})

watch(placed, redrawAfterRender)
</script>

<template>
  <Teleport
    v-if="highlights.length || placedHighlights.length || targetHighlight"
    :to="teleportTarget"
  >
    <div
      v-for="(highlight, index) of highlights"
      :key="index"
      :style="highlight.style"
      :data-origin="highlight.origin || undefined"
      data-testid="clone-highlight"
      :class="[highlight.origin ? 'cwa:outline-solid cwa:outline-4' : 'cwa:outline-solid cwa:outline-1', 'cwa:absolute cwa:z-manager-focus cwa:outline-yellow cwa:outline-offset-4 cwa:pointer-events-none cwa:rounded-[1px]']"
    />
    <div
      v-if="targetHighlight"
      :style="targetHighlight"
      data-testid="clone-target"
      class="cwa:absolute cwa:z-manager-focus cwa:outline-2 cwa:outline-solid cwa:outline-blue-600 cwa:outline-offset-2 cwa:pointer-events-none cwa:rounded-[1px]"
    />
    <div
      v-for="(style, index) of placedHighlights"
      :key="`placed-${index}`"
      :style="style"
      data-testid="clone-placed"
      class="cwa:absolute cwa:z-manager-focus cwa:outline-4 cwa:outline-solid cwa:outline-yellow cwa:outline-offset-4 cwa:pointer-events-none cwa:rounded-[1px] cwa:animate-clone-placed"
    />
  </Teleport>
</template>
