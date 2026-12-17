<!-- Outlines the selected component's other instances on screen. -->
<script setup lang="ts">
import { computed, unref } from 'vue'
import type { Ref } from 'vue'
import { useCwa } from '#cwa/composables/public/cwa'
import { boundsOf, instancesOf } from '#cwa/admin/editing/manageable-instances'
import { useOverlayLayer } from '#cwa/admin/editing/overlay-layer'

const $cwa = useCwa()
const { teleportTarget, redrawCount } = useOverlayLayer($cwa)
const selected = $cwa.admin.resourceStackManager.currentStackItem

const otherInstances = computed(() => {
  void redrawCount.value
  const item = selected.value
  if (!item) {
    return []
  }
  const selectedElements = new Set(unref(item.domElements as Ref<HTMLElement[]> | HTMLElement[] | undefined) ?? [])
  return instancesOf($cwa, item.iri).filter(instance => !instance.value.some(element => selectedElements.has(element)))
})

const outlines = computed(() => otherInstances.value.map(instance => boundsOf(instance.value)).filter(style => !!style))
</script>

<template>
  <Teleport
    v-if="outlines.length"
    :to="teleportTarget"
  >
    <div
      v-for="(outline, index) of outlines"
      :key="index"
      :style="outline"
      data-testid="shared-instance-outline"
      title="Also used here"
      class="cwa:absolute cwa:z-manager-focus cwa:outline-1 cwa:outline-solid cwa:outline-white/60 cwa:outline-offset-4 cwa:pointer-events-none cwa:rounded-[1px]"
    />
  </Teleport>
</template>
