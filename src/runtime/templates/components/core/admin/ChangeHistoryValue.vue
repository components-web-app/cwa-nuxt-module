<!-- Shows one value from a change history entry: text, date, list or JSON, cut short with Show more. -->
<script setup lang="ts">
import { computed, ref } from 'vue'
import CopyableText from './CopyableText.vue'
import { describeHistoryValue, sizeText } from '#cwa/admin/settings/change-history-values'
import type { HistoryValue } from '#cwa/admin/settings/change-history-values'

const EXCERPT = 240
const EXCERPT_LINES = 4

const { value, described, noun = 'item' } = defineProps<{
  value?: unknown
  described?: HistoryValue
  noun?: string
}>()

const shown = computed(() => described ?? describeHistoryValue(value))
const expanded = ref(false)

const excerpt = computed(() => {
  const view = shown.value
  if (view.kind !== 'text' && view.kind !== 'json') {
    return undefined
  }
  const lines = view.text.split('\n')
  if (view.text.length <= EXCERPT && lines.length <= EXCERPT_LINES) {
    return undefined
  }
  const cut = lines.slice(0, EXCERPT_LINES).join('\n')
  return `${cut.slice(0, EXCERPT).trimEnd()}…`
})

const count = computed(() => shown.value.kind === 'list' ? shown.value.items.length : 0)
</script>

<template>
  <span
    v-if="shown.kind === 'empty'"
    class="cwa:text-fg-muted"
    data-testid="history-value-empty"
  >Empty</span>
  <time
    v-else-if="shown.kind === 'date'"
    :datetime="shown.value"
  >{{ shown.text }}</time>
  <CopyableText
    v-else-if="shown.kind === 'iri'"
    :text="shown.iri"
    class="cwa:min-w-0 cwa:font-mono cwa:text-helper cwa:wrap-anywhere"
  />
  <span
    v-else-if="shown.kind === 'omitted'"
    class="cwa:text-fg-muted"
    data-testid="history-value-omitted"
  >{{ sizeText(shown.bytes) }}</span>
  <div
    v-else-if="shown.kind === 'list'"
    data-testid="history-value-list"
  >
    <span :class="{ 'cwa:text-fg-muted': !count }">{{ count ? `${count} ${noun}${count === 1 ? '' : 's'}` : 'None' }}</span>
    <ol
      v-if="count"
      class="cwa:m-0 cwa:mt-1 cwa:ps-6"
    >
      <li
        v-for="(item, index) in shown.items"
        :key="index"
        class="cwa:min-w-0"
      >
        <ChangeHistoryValue :described="item" />
      </li>
    </ol>
  </div>
  <div
    v-else
    class="cwa:min-w-0"
  >
    <pre
      v-if="shown.kind === 'json'"
      class="cwa:m-0 cwa:font-mono cwa:text-helper cwa:whitespace-pre-wrap cwa:wrap-anywhere"
      data-testid="history-value-text"
    >{{ excerpt && !expanded ? excerpt : shown.text }}</pre>
    <span
      v-else
      class="cwa:whitespace-pre-line cwa:wrap-anywhere"
      data-testid="history-value-text"
    >{{ excerpt && !expanded ? excerpt : shown.text }}</span>
    <button
      v-if="excerpt"
      type="button"
      :aria-expanded="expanded ? 'true' : 'false'"
      data-testid="history-value-more"
      class="cwa:ms-1 cwa:cursor-pointer cwa:text-helper cwa:text-accent-fg cwa:underline cwa:underline-offset-2 cwa:outline-1 cwa:outline-transparent cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg"
      @click="expanded = !expanded"
    >
      {{ expanded ? 'Show less' : 'Show all' }}
    </button>
  </div>
</template>
