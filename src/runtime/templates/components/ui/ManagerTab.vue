<!-- One row of a manager bar tab, giving its fields the resource IRI and scrolling sideways when full. -->
<script setup lang="ts">
import { focusRingInset } from '#cwa/templates/components/core/ui/focus-ring'
import { computed, inject, onBeforeUnmount, onMounted, onUpdated, provide, useTemplateRef } from 'vue'
import { managerTabKey, managerTabMountedKey, presenceLayerKey, tabFieldsKey, tabMetaOnlyKey } from '../core/ui/field-keys'
import { useScrollOverflow } from '../core/ui/scroll-overflow'
import { revealDelta } from '../core/ui/reveal'
import { scrollBy, spanOf, viewOf } from '../core/ui/reveal-geometry'
import ScrollArrows from '../core/ui/ScrollArrows.vue'
import { useCwa } from '#cwa/composables/cwa'

const { iri } = defineProps<{
  iri?: string
}>()

const $cwa = useCwa()
const metaOnly = inject(tabMetaOnlyKey, false)
const fields = inject(tabFieldsKey, undefined)
const currentIri = $cwa.admin.resourceStackManager.currentIri
const tabIri = computed(() => iri ?? currentIri.value)

provide(managerTabKey, {
  iri: tabIri,
  register(field: string) {
    fields && !fields.includes(field) && fields.push(field)
  },
})

const row = useTemplateRef<HTMLElement>('row')
const presenceLayer = useTemplateRef<HTMLElement>('presenceLayer')
provide(presenceLayerKey, { el: presenceLayer, align: 'start' })
const mounted = import.meta.env.DEV ? inject(managerTabMountedKey, undefined) : undefined
let unmounted: (() => void) | undefined
const { start: overflowStart, end: overflowEnd, measure, step } = useScrollOverflow(row)

let pressed = false

function forgetPress() {
  pressed = false
  window.removeEventListener('pointerdown', forgetPress, true)
  window.removeEventListener('keydown', forgetPress, true)
}

function rememberPress() {
  pressed = true
  window.addEventListener('pointerdown', forgetPress, true)
  window.addEventListener('keydown', forgetPress, true)
}

function showFocused({ target }: FocusEvent) {
  const el = row.value
  const span = !pressed && el && target instanceof Element && target !== el ? spanOf(target, 'x') : undefined
  const delta = span && revealDelta(viewOf(el!, 'x', span, target as Element), span)
  delta && scrollBy(el!, 'x', delta, false)
}

onMounted(() => {
  if (row.value) {
    unmounted = mounted?.(row.value)
  }
})

onUpdated(measure)

onBeforeUnmount(() => {
  unmounted?.()
  forgetPress()
})

defineExpose({ measure })
</script>

<template>
  <slot v-if="metaOnly" />
  <div
    v-else
    class="cwa:bar-fades cwa:h-manager-row cwa:min-w-0 cwa:px-0! cwa:py-0!"
    :data-overflow-start="overflowStart || undefined"
    :data-overflow-end="overflowEnd || undefined"
    data-testid="manager-tab"
  >
    <div
      ref="row"
      :class="[focusRingInset, 'cwa:relative cwa:flex cwa:h-full cwa:w-full cwa:items-center cwa:gap-row-gap cwa:overflow-x-auto cwa:overflow-y-hidden cwa:px-row-x cwa:py-row-y cwa:scroll-px-10 cwa:[scrollbar-width:none] cwa:[&::-webkit-scrollbar]:hidden']"
      :tabindex="overflowStart || overflowEnd ? 0 : undefined"
      :role="overflowStart || overflowEnd ? 'region' : undefined"
      :aria-label="overflowStart || overflowEnd ? 'Fields' : undefined"
      @pointerdown="rememberPress"
      @focusin="showFocused"
    >
      <slot />
    </div>
    <ScrollArrows
      :start="overflowStart"
      :end="overflowEnd"
      @step="step"
    />
    <div
      ref="presenceLayer"
      data-testid="presence-layer"
      class="cwa:pointer-events-none cwa:absolute cwa:inset-0 cwa:overflow-hidden"
    />
  </div>
</template>
