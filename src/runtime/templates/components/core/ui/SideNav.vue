<!-- An admin area's primary links: a menu down the left, or a section picker on a narrow screen. -->
<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import type { RouteLocationRaw } from 'vue-router'
import CwaUiBadge from '../../ui/Badge.vue'
import CwaUiMenu from '../../ui/Menu.vue'
import ChevronGlyph from './ChevronGlyph.vue'
import { focusRing, focusRingInset } from './focus-ring'
import { openTriggerMark } from './kit-looks'

export interface SideNavItem {
  key: string
  label: string
  to: RouteLocationRaw
  current: boolean
  count?: number
}

const { label, items } = defineProps<{
  label: string
  items: SideNavItem[]
}>()

const router = useRouter()
const current = computed(() => items.find(item => item.current))
const choices = computed(() => items.map(item => ({ label: item.label, count: item.count, current: item.current, onSelect: () => void router.push(item.to) })))
</script>

<template>
  <div>
    <CwaUiMenu
      :items="choices"
      :label="label"
      align="start"
      side="bottom"
    >
      <button
        type="button"
        data-testid="side-nav-picker"
        class="cwa:flex cwa:h-control cwa:w-full cwa:cursor-pointer cwa:items-center cwa:gap-2 cwa:bg-field cwa:px-3 cwa:text-start cwa:text-label cwa:text-fg cwa:hover:bg-field-hover cwa:aria-expanded:bg-field-hover cwa:pointer-coarse:h-hit cwa:lg:hidden"
        :class="[focusRing, openTriggerMark]"
      >
        <span class="cwa:sr-only">Section: </span>
        <span class="cwa:min-w-0 cwa:truncate">{{ current?.label ?? label }}</span>{{ ' ' }}
        <CwaUiBadge
          v-if="current?.count"
          tone="accent"
        >
          {{ current.count }}
        </CwaUiBadge>
        <ChevronGlyph class="cwa:ms-auto" />
      </button>
    </CwaUiMenu>
    <nav
      :aria-label="label"
      data-testid="side-nav"
      class="cwa:hidden cwa:lg:sticky cwa:lg:top-20 cwa:lg:flex cwa:lg:flex-col"
    >
      <NuxtLink
        v-for="item in items"
        :key="item.key"
        :to="item.to"
        :aria-current="item.current ? 'true' : undefined"
        data-testid="side-nav-link"
        class="cwa:flex cwa:min-h-control-lg cwa:items-center cwa:justify-between cwa:gap-2 cwa:px-3 cwa:py-1 cwa:text-label cwa:transition-colors cwa:duration-(--cwa-duration-fast) cwa:pointer-coarse:min-h-hit"
        :class="[focusRingInset, item.current ? 'cwa:bg-field cwa:text-fg cwa:shadow-[inset_3px_0_0_var(--cwa-color-fg)]' : 'cwa:text-fg-muted cwa:hover:text-fg']"
      >
        {{ item.label }}
        <CwaUiBadge
          v-if="item.count"
          tone="accent"
        >
          {{ item.count }}
        </CwaUiBadge>
      </NuxtLink>
    </nav>
  </div>
</template>
