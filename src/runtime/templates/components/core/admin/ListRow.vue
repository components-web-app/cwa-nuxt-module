<!-- One admin list row: its title link, type colour, sub line, cells and actions. -->
<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'
import { hoverRow } from '#cwa/templates/components/core/ui/kit-looks'
import { listTableRows } from '#cwa/templates/components/core/admin/list-table'
import { computed, inject, useSlots } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { listItemKey, listReorderKey } from '../ui/field-keys'
import ChevronGlyph from '../ui/ChevronGlyph.vue'
import ListReorderHandle from './ListReorderHandle.vue'

export interface ListRowType {
  label: string
  colour: 'static' | 'dynamic'
}

const { to, view, actions = false, name, title, type, sub, dim = false } = defineProps<{
  to?: RouteLocationRaw
  view?: RouteLocationRaw
  actions?: boolean
  name?: string
  title: string
  type?: ListRowType
  sub?: string
  dim?: boolean
}>()

defineSlots<{
  default?(): any
  phone?(): any
  narrow?(): any
  actions?(): any
}>()

const reorder = inject(listReorderKey, undefined)
const itemIri = inject(listItemKey, undefined)

const actionClass = `${focusRing} cwa:inline-flex cwa:min-h-8 cwa:shrink-0 cwa:items-center cwa:text-label cwa:text-accent-fg cwa:underline-offset-4 cwa:hover:underline cwa:pointer-coarse:min-h-hit cwa:pointer-coarse:min-w-hit cwa:pointer-coarse:justify-center`

const slots = useSlots()
const opens = computed(() => !!to && !actions && !slots.actions)

const typeLooks: Record<ListRowType['colour'], string> = {
  static: 'cwa:bg-type-static cwa:outline-type-static',
  dynamic: 'cwa:bg-type-dynamic cwa:outline-type-dynamic',
}
</script>

<template>
  <div
    role="row"
    data-testid="list-row"
    class="cwa:relative cwa:min-h-14 cwa:items-center cwa:border-b cwa:border-surface-raised cwa:bg-surface cwa:px-4 cwa:py-2.5 cwa:max-md:min-h-[4.25rem]"
    :class="[listTableRows, to && hoverRow, opens && 'cwa:pe-11', { 'cwa:text-fg-muted': dim }, reorder?.shown() && 'cwa:ps-11 cwa:pointer-coarse:ps-14', { 'cwa:opacity-40': reorder && reorder.dragged.value?.iri === itemIri }]"
  >
    <ListReorderHandle
      v-if="itemIri && reorder?.shown()"
      :reorder="reorder"
      :iri="itemIri"
      :name="name ?? title"
    />
    <div
      role="cell"
      class="cwa:flex cwa:min-w-0 cwa:flex-col cwa:gap-0.5"
    >
      <span class="cwa:flex cwa:min-w-0 cwa:items-center cwa:gap-2">
        <span
          v-if="type"
          role="img"
          :aria-label="type.label"
          :data-type="type.colour"
          data-testid="list-row-type"
          class="cwa:mx-1 cwa:size-2 cwa:shrink-0 cwa:rounded-full cwa:outline-1 cwa:outline-offset-2"
          :class="typeLooks[type.colour]"
        />
        <NuxtLink
          v-if="to"
          :to="to"
          :tabindex="actions ? -1 : undefined"
          data-testid="list-row-link"
          class="cwa:truncate cwa:text-control cwa:font-medium cwa:text-fg cwa:after:absolute cwa:after:inset-0 cwa:after:content-['']"
          :class="[focusRing, { 'cwa:text-fg-muted': dim }]"
        >{{ title }}</NuxtLink>
        <span
          v-else
          class="cwa:truncate cwa:text-control cwa:font-medium"
          data-testid="list-row-title"
        >{{ title }}</span>
      </span>
      <span
        v-if="sub"
        data-testid="list-row-sub"
        class="cwa:truncate cwa:text-helper cwa:text-fg-muted"
        :class="{ 'cwa:max-md:hidden': $slots.phone }"
      >{{ sub }}</span>
      <span
        v-if="$slots.narrow"
        data-testid="list-row-narrow"
        class="cwa:truncate cwa:text-helper cwa:text-fg-muted cwa:max-md:hidden cwa:lg:hidden"
      ><slot name="narrow" /></span>
      <span
        v-if="$slots.phone"
        data-testid="list-row-phone"
        class="cwa:flex cwa:min-w-0 cwa:items-center cwa:gap-1.5 cwa:text-helper cwa:text-fg-muted cwa:md:hidden"
      >
        <slot name="phone" />
      </span>
    </div>
    <slot />
    <div
      v-if="actions || $slots.actions"
      role="cell"
      data-testid="list-row-actions"
      class="cwa:relative cwa:z-[1] cwa:flex cwa:min-w-0 cwa:items-center cwa:justify-end cwa:gap-4 cwa:pointer-coarse:gap-1"
    >
      <slot name="actions" />
      <NuxtLink
        v-if="actions && to"
        :to="to"
        :aria-label="`Edit ${name ?? title}`"
        data-testid="list-row-edit"
        :class="actionClass"
      >
        Edit
      </NuxtLink>
      <NuxtLink
        v-if="actions && view"
        :to="view"
        :aria-label="`View ${name ?? title}`"
        data-testid="list-row-view"
        :class="actionClass"
      >
        View
      </NuxtLink>
    </div>
    <ChevronGlyph
      v-if="opens"
      data-list-opens
      data-testid="list-row-opens"
      class="cwa:pointer-events-none cwa:absolute cwa:end-4 cwa:top-1/2 cwa:-translate-y-1/2 cwa:-rotate-90 cwa:text-fg-muted"
    />
  </div>
</template>
