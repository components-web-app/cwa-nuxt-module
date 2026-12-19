<!-- The kit dropdown menu, anchored to a trigger or a point, opening as a bottom sheet on a phone. -->
<script setup lang="ts">
import { keepForTriggerArea } from '../core/ui/keep-for-trigger-area'
import { popperPlacement } from '../core/ui/popover-gap'
import { computed, getCurrentInstance, ref, useId, useTemplateRef, watch } from 'vue'
import {
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  RovingFocusGroup,
  RovingFocusItem,
} from 'reka-ui'
import CwaUiBadge from './Badge.vue'
import BottomSheet from '../core/ui/BottomSheet.vue'
import { opensAsSheet } from '../core/ui/sheet-media'
import { popoverOpen } from '../core/ui/open-motion'
import { disabledReasons, menuGroups } from '../core/ui/menu-entries'
import { explainDisabled } from '../core/ui/disabled-alert'
import type { MenuEntry, MenuItem } from '../core/ui/menu-entries'

defineOptions({ inheritAttrs: false })

const { items, label, at, align = 'end', side = 'top' } = defineProps<{
  items: MenuEntry[]
  label: string
  at?: HTMLElement | { x: number, y: number } | null
  align?: 'start' | 'end'
  side?: 'top' | 'bottom'
}>()

const open = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{ select: [item: MenuItem] }>()

defineSlots<{
  default?: () => any
  header?: (props: { sheet: boolean }) => any
}>()

const groups = computed(() => menuGroups(items))

const id = useId()
const app = getCurrentInstance()!.appContext.app
const sheet = ref(false)
const sheetReturnTo = ref<HTMLElement | null>()
const trigger = useTemplateRef<{ $el?: unknown }>('trigger')
const explaining = ref(false)

watch(open, (isOpen) => {
  if (!isOpen) {
    return
  }
  sheet.value = opensAsSheet()
  const own = trigger.value?.$el
  sheetReturnTo.value = own instanceof HTMLElement ? own : document.activeElement as HTMLElement | null
}, { immediate: true, flush: 'sync' })

const anchoredOpen = computed({
  get: () => open.value && !sheet.value,
  set: (next: boolean) => {
    open.value = next
  },
})

async function explain(item: MenuItem, element: EventTarget | null) {
  if (explaining.value || !disabledReasons(item).length) {
    return
  }
  element instanceof HTMLElement && element.focus({ preventScroll: true })
  explaining.value = true
  try {
    await explainDisabled(app, item)
  }
  finally {
    explaining.value = false
  }
}

function selectAnchored(event: Event, item: MenuItem) {
  if (item.disabled) {
    event.preventDefault()
    explain(item, event.target)
    return
  }
  choose(item)
}

function pickInSheet(event: Event, item: MenuItem) {
  if (item.disabled) {
    explain(item, event.currentTarget)
    return
  }
  choose(item)
  open.value = false
}

function typeahead(event: KeyboardEvent) {
  if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey || event.key === ' ') {
    return
  }
  const entries = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-sheet-item]')]
  const at = entries.indexOf(document.activeElement as HTMLElement)
  const letter = event.key.toLowerCase()
  const next = [...entries.slice(at + 1), ...entries.slice(0, at + 1)].find(entry => entry.dataset.sheetItem!.toLowerCase().startsWith(letter))
  next?.focus()
}

const firstFocus = computed(() => {
  const all = groups.value.flatMap(group => group.items)
  return all.find(item => !item.disabled) ?? all[0]
})

const reference = computed(() => {
  if (!at || (typeof HTMLElement !== 'undefined' && at instanceof HTMLElement)) {
    return at ?? undefined
  }
  const { x, y } = at as { x: number, y: number }
  return {
    getBoundingClientRect: () => ({ x, y, top: y, left: x, right: x, bottom: y, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect,
  }
})

function choose(item: MenuItem) {
  item.onSelect?.()
  emit('select', item)
}
</script>

<template>
  <DropdownMenuRoot
    v-model:open="anchoredOpen"
    :modal="false"
  >
    <DropdownMenuTrigger
      v-if="$slots.default"
      ref="trigger"
      as-child
    >
      <slot />
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        :reference="reference"
        :align="align"
        :side="side"
        :avoid-collisions="true"
        :aria-label="label"
        data-testid="kit-menu"
        :class="['cwa:admin-font cwa:z-context cwa:min-w-48 cwa:max-w-72 cwa:max-h-72 cwa:overflow-y-auto cwa:bg-surface-menu cwa:py-1 cwa:text-control cwa:text-fg cwa:shadow-popover cwa:outline-none', popoverOpen]"
        v-bind="{ ...popperPlacement, ...$attrs }"
        @focus-outside="keepForTriggerArea"
      >
        <slot
          name="header"
          :sheet="false"
        />
        <template
          v-for="(group, groupIndex) in groups"
          :key="groupIndex"
        >
          <DropdownMenuSeparator
            v-if="groupIndex > 0"
            class="cwa:my-1 cwa:h-px cwa:bg-line"
          />
          <DropdownMenuGroup>
            <DropdownMenuLabel
              v-if="group.group"
              class="cwa:px-3 cwa:pt-2 cwa:pb-1 cwa:text-helper cwa:text-fg-muted"
            >
              {{ group.group }}
            </DropdownMenuLabel>
            <DropdownMenuItem
              v-for="(item, itemIndex) in group.items"
              :key="`${groupIndex}-${itemIndex}-${item.label}`"
              as-child
              @select="selectAnchored($event, item)"
            >
              <div
                :aria-disabled="item.disabled ? 'true' : undefined"
                :aria-current="item.current ? 'true' : undefined"
                :data-testid="item.testId"
                class="cwa:group cwa:flex cwa:min-h-option cwa:pointer-coarse:min-h-hit cwa:cursor-pointer cwa:items-center cwa:gap-3 cwa:px-3 cwa:py-1.5 cwa:outline-none cwa:select-none cwa:data-highlighted:bg-menu-highlight cwa:aria-[current=true]:shadow-[inset_3px_0_0_var(--cwa-color-fg)] cwa:data-highlighted:shadow-[inset_2px_0_0_var(--cwa-color-accent-fg)] cwa:aria-disabled:cursor-not-allowed"
                :class="item.tone === 'danger' ? 'cwa:text-danger-fg cwa:data-highlighted:text-danger-on-highlight' : 'cwa:text-fg'"
              >
                <span
                  v-if="item.dot"
                  aria-hidden="true"
                  data-testid="menu-dot"
                  class="cwa:size-2 cwa:shrink-0 cwa:rounded-full"
                  :class="item.dot"
                />
                <span class="cwa:flex cwa:min-w-0 cwa:flex-col">
                  <span :class="{ 'cwa:opacity-50': item.disabled }">{{ item.label }}</span>
                  <span
                    v-if="item.description"
                    class="cwa:text-helper cwa:text-fg-muted cwa:group-data-highlighted:text-fg-secondary"
                  >{{ item.description }}</span>
                </span>
                {{ ' ' }}
                <CwaUiBadge
                  v-if="item.count"
                  tone="accent"
                  class="cwa:ms-auto"
                >
                  {{ item.count }}
                </CwaUiBadge>
              </div>
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </template>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
  <BottomSheet
    :open="open && sheet"
    :label="label"
    :return-to="sheetReturnTo"
    test-id="kit-menu-sheet"
    @update:open="open = $event"
  >
    <template #header>
      <slot
        name="header"
        :sheet="true"
      />
    </template>
    <RovingFocusGroup
      as="div"
      role="menu"
      orientation="vertical"
      loop
      :aria-label="label"
      data-testid="kit-menu"
      class="cwa:py-1 cwa:text-control cwa:text-fg cwa:outline-none"
      v-bind="$attrs"
      @keydown="typeahead"
    >
      <template
        v-for="(group, groupIndex) in groups"
        :key="groupIndex"
      >
        <div
          v-if="groupIndex > 0"
          role="separator"
          class="cwa:my-1 cwa:h-px cwa:bg-line"
        />
        <div
          role="group"
          :aria-labelledby="group.group ? `${id}-group-${groupIndex}` : undefined"
        >
          <div
            v-if="group.group"
            :id="`${id}-group-${groupIndex}`"
            class="cwa:px-4 cwa:pt-3 cwa:pb-1 cwa:text-helper cwa:text-fg-muted"
          >
            {{ group.group }}
          </div>
          <RovingFocusItem
            v-for="(item, itemIndex) in group.items"
            :key="`${groupIndex}-${itemIndex}-${item.label}`"
            as="button"
            type="button"
            role="menuitem"
            :aria-disabled="item.disabled ? 'true' : undefined"
            :data-sheet-item="item.label"
            :data-sheet-focus="item === firstFocus ? '' : undefined"
            :aria-current="item.current ? 'true' : undefined"
            :data-testid="item.testId"
            class="cwa:group cwa:flex cwa:w-full cwa:min-h-hit cwa:cursor-pointer cwa:items-center cwa:gap-3 cwa:px-4 cwa:py-1.5 cwa:text-left cwa:outline-none cwa:select-none cwa:focus-visible:bg-menu-highlight cwa:aria-[current=true]:shadow-[inset_3px_0_0_var(--cwa-color-fg)] cwa:focus-visible:shadow-[inset_2px_0_0_var(--cwa-color-accent-fg)] cwa:aria-disabled:cursor-not-allowed"
            :class="item.tone === 'danger' ? 'cwa:text-danger-fg cwa:focus-visible:text-danger-on-highlight' : 'cwa:text-fg'"
            @click="pickInSheet($event, item)"
          >
            <span
              v-if="item.dot"
              aria-hidden="true"
              data-testid="menu-dot"
              class="cwa:size-2 cwa:shrink-0 cwa:rounded-full"
              :class="item.dot"
            />
            <span class="cwa:flex cwa:min-w-0 cwa:flex-col">
              <span :class="{ 'cwa:opacity-50': item.disabled }">{{ item.label }}</span>
              <span
                v-if="item.description"
                class="cwa:text-helper cwa:text-fg-muted cwa:group-focus-visible:text-fg-secondary"
              >{{ item.description }}</span>
            </span>
            {{ ' ' }}
            <CwaUiBadge
              v-if="item.count"
              tone="accent"
              class="cwa:ms-auto"
            >
              {{ item.count }}
            </CwaUiBadge>
          </RovingFocusItem>
        </div>
      </template>
    </RovingFocusGroup>
  </BottomSheet>
</template>
