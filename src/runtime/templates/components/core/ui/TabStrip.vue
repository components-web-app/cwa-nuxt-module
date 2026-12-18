<!-- A page's section navigation: a column of tabs beside the content, or a scrolling row on a narrow screen. -->
<script setup lang="ts">
import { tabKeyTarget } from './tab-keys'
import { focusRingInset } from '#cwa/templates/components/core/ui/focus-ring'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useScrollOverflow } from './scroll-overflow'
import { matching } from '#cwa/templates/components/core/ui/sheet-media'
import StateGlyph from './StateGlyph.vue'
import TabIndicator from './TabIndicator.vue'
import { dialogTabWords } from './dialog-form'
import type { DialogTab, TabBadge } from './dialog-form'

const SIDE_NAV_QUERY = '(min-width: 48rem)'

const { id, tabs, badges = {} } = defineProps<{
  id: string
  tabs: DialogTab[]
  badges?: Record<string, TabBadge>
}>()

const wide = matching(SIDE_NAV_QUERY)
const mounted = ref(false)
const vertical = computed(() => mounted.value && wide.value)
const current = defineModel<string>()
const strip = useTemplateRef<HTMLElement>('strip')
const { reveal } = useScrollOverflow(strip)

function revealSelected() {
  const tab = wide.value ? null : strip.value?.querySelector<HTMLElement>('[aria-selected="true"]')
  tab && reveal(tab)
}

onMounted(() => {
  mounted.value = true
  revealSelected()
})
watch([current, wide], revealSelected, { flush: 'post' })

function glyphOf(key: string) {
  const kind = badges[key]?.kind
  return kind === 'conflict' || kind === 'error' ? kind : undefined
}

function onTabKey(event: KeyboardEvent, index: number) {
  const next = tabKeyTarget(event, index, tabs.length, vertical.value)
  if (next === undefined) {
    return
  }
  current.value = tabs[next]!.key
  nextTick(() => document.getElementById(`${id}-${current.value}`)?.focus())
}
</script>

<template>
  <div
    ref="strip"
    role="tablist"
    aria-label="Sections"
    :aria-orientation="vertical ? 'vertical' : 'horizontal'"
    class="cwa:relative cwa:flex cwa:h-hit cwa:min-w-0 cwa:items-stretch cwa:overflow-x-auto cwa:border-b cwa:border-line cwa:[scrollbar-width:none] cwa:md:sticky cwa:md:top-20 cwa:md:h-auto cwa:md:flex-col cwa:md:self-start cwa:md:overflow-visible cwa:md:border-b-0"
  >
    <button
      v-for="(item, index) in tabs"
      :id="`${id}-${item.key}`"
      :key="item.key"
      type="button"
      role="tab"
      :aria-selected="current === item.key ? 'true' : 'false'"
      :aria-controls="`${id}-${item.key}-panel`"
      :aria-label="badges[item.key]?.kind ? `${item.label}, ${dialogTabWords(badges[item.key]!)}` : undefined"
      :title="badges[item.key]?.kind ? dialogTabWords(badges[item.key]!) : undefined"
      :tabindex="current === item.key ? 0 : -1"
      :data-badge="badges[item.key]?.kind"
      :data-tab="item.key"
      data-testid="form-group-tab"
      class="cwa:relative cwa:inline-flex cwa:shrink-0 cwa:cursor-pointer cwa:items-center cwa:gap-2 cwa:whitespace-nowrap cwa:px-4 cwa:text-label cwa:md:min-h-control-lg cwa:md:justify-between cwa:md:px-3 cwa:md:text-start cwa:md:pointer-coarse:min-h-hit cwa:transition-colors cwa:duration-(--cwa-duration-fast)"
      :class="[focusRingInset, current === item.key ? 'cwa:text-fg cwa:md:bg-field cwa:md:shadow-[inset_3px_0_0_var(--cwa-color-fg)]' : 'cwa:text-fg-muted cwa:hover:text-fg']"
      @click="current = item.key"
      @keydown="onTabKey($event, index)"
    >
      {{ item.label }}
      <StateGlyph
        v-if="glyphOf(item.key)"
        :kind="glyphOf(item.key)!"
      />
      <span
        v-else-if="badges[item.key]?.kind === 'unsaved'"
        aria-hidden="true"
        data-testid="form-group-tab-unsaved"
        class="cwa:size-2 cwa:rounded-toggle cwa:bg-accent-fg"
      />
    </button>
    <TabIndicator
      v-if="!vertical"
      class="cwa:md:hidden"
    />
  </div>
</template>
