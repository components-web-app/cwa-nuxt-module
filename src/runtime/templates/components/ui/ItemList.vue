<!-- A list of things an admin opens, each row with its details, badge and action, plus a failure alert. -->
<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'
import { hoverRow } from '#cwa/templates/components/core/ui/kit-looks'
import { nextTick, useId, useTemplateRef, watch } from 'vue'
import Alert from './Alert.vue'
import Badge from './Badge.vue'
import Button from './Button.vue'
import ChevronGlyph from '../core/ui/ChevronGlyph.vue'

export interface ItemListItem {
  key: string
  title: string
  sub?: string
  end?: string
  badge?: string
  flag?: string
  dim?: boolean
}

const { items, label, empty = 'None', failed } = defineProps<{
  items?: ItemListItem[]
  label: string
  empty?: string
  failed?: string
}>()

const emit = defineEmits<{ open: [key: string], retry: [] }>()

defineSlots<{
  action?: (props: { item: ItemListItem }) => unknown
}>()

const id = useId()
const root = useTemplateRef<HTMLElement>('root')
const places = new Map<string, number>()

watch(() => items, (now) => {
  now?.forEach((item, index) => places.set(item.key, index))
}, { immediate: true, deep: true })

function describedBy(item: ItemListItem, index: number) {
  return (['sub', 'end', 'badge', 'flag'] as const).filter(part => item[part]).map(part => `${id}-${index}-${part}`).join(' ') || undefined
}

async function focusItem(key: string) {
  await nextTick()
  const shown = items ?? []
  const found = shown.findIndex(item => item.key === key)
  const index = found === -1 ? Math.min(places.get(key) ?? 0, shown.length - 1) : found
  const row = root.value?.querySelectorAll<HTMLElement>('[data-testid="item-list-open"]')[index]
  row ? row.focus() : focusList()
}

function focusList() {
  root.value?.querySelector<HTMLElement>('[data-item-list]')?.focus()
}

watch(() => failed, async (now) => {
  if (!now && root.value?.querySelector('[data-testid="alert"]')?.contains(document.activeElement)) {
    await nextTick()
    focusList()
  }
})

defineExpose({ focusItem })
</script>

<template>
  <div
    ref="root"
    data-testid="item-list"
    data-cwa-flush
    class="cwa:min-w-0"
  >
    <p
      role="status"
      class="cwa:sr-only"
    >
      {{ failed ?? (items ? '' : `Loading ${label}`) }}
    </p>
    <Alert
      v-if="failed"
      tone="danger"
      :title="failed"
      class="cwa:mb-4"
    >
      <template #actions>
        <Button
          label="Retry"
          data-testid="item-list-retry"
          @click="emit('retry')"
        />
      </template>
    </Alert>
    <ul
      v-if="items?.length"
      role="list"
      tabindex="-1"
      data-item-list
      :aria-label="label"
      class="cwa:m-0 cwa:grid cwa:list-none cwa:grid-cols-[minmax(0,1fr)_auto_auto_auto] cwa:p-0 cwa:text-control cwa:text-fg cwa:outline-1 cwa:outline-transparent"
    >
      <li
        v-for="(item, index) in items"
        :key="item.key"
        data-testid="item-list-row"
        class="cwa:relative cwa:col-span-full cwa:grid cwa:min-h-16 cwa:grid-cols-subgrid cwa:items-center cwa:border-b cwa:border-surface-raised cwa:bg-surface cwa:ps-5 cwa:py-2.5 cwa:last:border-b-0"
        :class="hoverRow"
      >
        <div class="cwa:min-w-0">
          <button
            type="button"
            :aria-describedby="describedBy(item, index)"
            data-testid="item-list-open"
            class="cwa:cursor-pointer cwa:text-start cwa:text-control cwa:font-semibold cwa:wrap-anywhere cwa:after:absolute cwa:after:inset-0 cwa:after:content-['']"
            :class="[focusRing, item.dim ? 'cwa:text-fg-muted' : 'cwa:text-fg']"
            @click="emit('open', item.key)"
          >
            {{ item.title }}
          </button>
          <div
            v-if="item.sub"
            :id="`${id}-${index}-sub`"
            class="cwa:text-helper cwa:text-fg-muted cwa:wrap-anywhere"
          >
            {{ item.sub }}
          </div>
        </div>
        <div class="cwa:flex cwa:flex-col cwa:items-end cwa:gap-1 cwa:ps-3 cwa:whitespace-nowrap">
          <span
            v-if="item.end"
            :id="`${id}-${index}-end`"
            class="cwa:tabular-nums"
            :class="{ 'cwa:text-fg-muted': item.dim }"
          >{{ item.end }}</span>
          <Badge
            v-if="item.badge"
            :id="`${id}-${index}-badge`"
          >
            {{ item.badge }}
          </Badge>
          <Badge
            v-if="item.flag"
            :id="`${id}-${index}-flag`"
            tone="danger"
            dot
            data-testid="item-list-flag"
          >
            {{ item.flag }}
          </Badge>
        </div>
        <div class="cwa:relative cwa:z-1 cwa:flex cwa:justify-end cwa:empty:hidden cwa:not-empty:ps-3">
          <slot
            name="action"
            :item="item"
          />
        </div>
        <ChevronGlyph class="cwa:col-start-4 cwa:mx-3 cwa:-rotate-90 cwa:text-fg-muted" />
      </li>
    </ul>
    <p
      v-else-if="items"
      tabindex="-1"
      data-item-list
      data-testid="item-list-empty"
      class="cwa:m-0 cwa:bg-surface cwa:px-5 cwa:py-4 cwa:text-control cwa:text-fg-muted cwa:outline-1 cwa:outline-transparent"
    >
      {{ empty }}
    </p>
    <div
      v-else-if="!failed"
      aria-hidden="true"
      data-testid="item-list-loading"
    >
      <div
        v-for="row in 2"
        :key="row"
        class="cwa:flex cwa:min-h-16 cwa:items-center cwa:justify-between cwa:border-b cwa:border-surface-raised cwa:bg-surface cwa:px-5"
      >
        <div class="cwa:flex cwa:w-2/5 cwa:flex-col cwa:gap-2">
          <span class="cwa:skeleton cwa:block cwa:h-3.5" />
          <span class="cwa:skeleton cwa:block cwa:h-3 cwa:w-1/2" />
        </div>
        <span class="cwa:skeleton cwa:block cwa:h-3.5 cwa:w-16" />
      </div>
    </div>
  </div>
</template>
