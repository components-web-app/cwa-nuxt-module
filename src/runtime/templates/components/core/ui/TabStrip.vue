<!-- A tab row for forms and pages, with error and conflict badges and arrow-key selection. -->
<script setup lang="ts">
import { nextTick } from 'vue'
import StateGlyph from './StateGlyph.vue'
import TabIndicator from './TabIndicator.vue'
import { dialogTabWords } from './dialog-form'
import type { DialogTab, TabBadge } from './dialog-form'

const { id, tabs, badges = {} } = defineProps<{
  id: string
  tabs: DialogTab[]
  badges?: Record<string, TabBadge>
}>()

const current = defineModel<string>()

function glyphOf(key: string) {
  const kind = badges[key]?.kind
  return kind === 'conflict' || kind === 'error' ? kind : undefined
}

function onTabKey(event: KeyboardEvent, index: number) {
  const moves: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }
  if (!(event.key in moves) || event.altKey || event.metaKey || event.ctrlKey) {
    return
  }
  event.preventDefault()
  current.value = tabs[(moves[event.key]! + tabs.length) % tabs.length]!.key
  nextTick(() => document.getElementById(`${id}-${current.value}`)?.focus())
}
</script>

<template>
  <div
    role="tablist"
    aria-label="Sections"
    class="cwa:relative cwa:flex cwa:h-hit cwa:min-w-0 cwa:items-stretch cwa:overflow-x-auto cwa:[scrollbar-width:none]"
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
      class="cwa:relative cwa:inline-flex cwa:shrink-0 cwa:cursor-pointer cwa:items-center cwa:gap-2 cwa:whitespace-nowrap cwa:px-4 cwa:text-label cwa:outline-1 cwa:outline-transparent cwa:transition-colors cwa:duration-(--cwa-duration-fast) cwa:focus-visible:outline-2 cwa:focus-visible:-outline-offset-2 cwa:focus-visible:outline-accent-fg"
      :class="current === item.key ? 'cwa:text-fg' : 'cwa:text-fg-muted cwa:hover:text-fg'"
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
    <TabIndicator />
  </div>
</template>
