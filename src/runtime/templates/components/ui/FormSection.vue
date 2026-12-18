<!-- A titled section: on a page its rows sit in a dark container, in a dialog they sit on the dialog itself. -->
<script setup lang="ts">
import { inject, useId } from 'vue'
import type { VNode } from 'vue'
import { countItems } from '../core/ui/count-items'
import { plainSectionsKey, sectionHeadingKey } from '../core/ui/field-keys'

const { title, description, columns = 1, colSpan = 1, rowSpan = 1 } = defineProps<{
  title?: string
  description?: string
  columns?: 1 | 2
  colSpan?: 1 | 2 | 3
  rowSpan?: 1 | 2
}>()

const slots = defineSlots<{
  default?: () => VNode[]
  action?: () => unknown
}>()

const plain = inject(plainSectionsKey, false)
const colSpans = { 1: undefined, 2: 'cwa:@2xl/sections:col-span-2', 3: 'cwa:@2xl/sections:col-span-2 cwa:@5xl/sections:col-span-3' }

function gridClasses() {
  if (columns !== 2) return plain ? ['cwa:gap-y-stack'] : ['cwa:form-rows']
  const count = countItems(slots.default?.())
  const gaps = ['cwa:gap-y-stack', 'cwa:gap-x-4', ...(plain ? [] : ['cwa:p-5'])]
  if (count < 2) return gaps
  return [...gaps, 'cwa:@lg:grid-cols-2', ...(count % 2 ? ['cwa:@lg:*:first:col-span-2'] : [])]
}

const headingId = useId()
const heading = inject(sectionHeadingKey, 'h3')
</script>

<template>
  <section
    :aria-labelledby="title ? headingId : undefined"
    data-testid="form-section"
    class="cwa:@container cwa:not-first:mt-section"
    :class="[colSpans[colSpan], { 'cwa:@2xl/sections:row-span-2': rowSpan === 2, 'cwa:border-line cwa:not-first:border-t cwa:not-first:pt-section': plain }]"
  >
    <div
      v-if="title"
      class="cwa:mb-section-head cwa:flex cwa:flex-wrap cwa:items-start cwa:justify-between cwa:gap-x-4 cwa:gap-y-2"
    >
      <div class="cwa:min-w-0">
        <component
          :is="heading"
          :id="headingId"
          class="cwa:m-0 cwa:text-section cwa:text-fg"
        >
          {{ title }}
        </component>
        <p
          v-if="description"
          class="cwa:mt-1 cwa:mb-0 cwa:text-helper cwa:text-fg-muted"
        >
          {{ description }}
        </p>
      </div>
      <slot name="action" />
    </div>
    <div
      data-testid="form-section-grid"
      class="cwa:grid cwa:grid-cols-1"
      :class="[gridClasses(), { 'cwa:bg-surface': !plain }]"
    >
      <slot />
    </div>
  </section>
</template>
