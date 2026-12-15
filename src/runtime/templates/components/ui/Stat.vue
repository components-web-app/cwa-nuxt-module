<!-- A tile showing one figure with its label, change and caption, optionally as a link. -->
<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import { NuxtLink } from '#components'
import { statLook, statTones } from '../core/ui/kit-looks'
import type { StatDirection, StatTone } from '../core/ui/kit-looks'

export interface StatChange {
  text: string
  direction: StatDirection
  tone: StatTone
}

const { label, value, change, caption, to, loading = false } = defineProps<{
  label: string
  value: string
  change?: StatChange
  caption?: string
  to?: RouteLocationRaw
  loading?: boolean
}>()

const directionWords: Record<StatDirection, string> = {
  up: 'Up',
  down: 'Down',
  flat: 'No change',
}

const arrows: Record<StatDirection, string> = {
  up: 'M8 13V3M3.5 7.5 8 3l4.5 4.5',
  down: 'M8 3v10M3.5 8.5 8 13l4.5-4.5',
  flat: 'M3 8h10M9 4l4 4-4 4',
}

const tileClass = 'cwa:flex cwa:min-w-0 cwa:flex-col cwa:p-4'
const linkClass = `cwa:group cwa:block cwa:no-underline ${statLook.tileHover} cwa:outline-1 cwa:outline-transparent cwa:transition-colors cwa:duration-(--cwa-duration-fast) cwa:ease-out cwa:motion-reduce:transition-none cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg`
const changeClass = 'cwa:m-0 cwa:mt-1 cwa:flex cwa:items-center cwa:gap-1 cwa:text-helper cwa:font-medium cwa:tabular-nums'
</script>

<template>
  <component
    :is="to ? NuxtLink : 'div'"
    :to="to"
    :aria-busy="loading || undefined"
    :class="[tileClass, statLook.tile, to && linkClass]"
  >
    <dl class="cwa:m-0 cwa:flex cwa:min-w-0 cwa:flex-col">
      <dt
        class="cwa:text-label cwa:break-words"
        :class="statLook.label"
      >
        {{ label }}
      </dt>
      <dd
        class="cwa:m-0 cwa:mt-1 cwa:text-title cwa:tabular-nums cwa:break-words"
        :class="statLook.value"
      >
        <template v-if="loading">
          <span
            aria-hidden="true"
            data-testid="stat-skeleton"
            class="cwa:skeleton cwa:block cwa:h-[1lh] cwa:w-24 cwa:max-w-full"
          />
          <span class="cwa:sr-only">Loading</span>
        </template>
        <template v-else>
          {{ value }}
        </template>
      </dd>
      <dd
        v-if="loading"
        :class="changeClass"
      >
        <span
          aria-hidden="true"
          data-testid="stat-skeleton"
          class="cwa:skeleton cwa:block cwa:h-[1lh] cwa:w-16 cwa:max-w-full"
        />
      </dd>
      <dd
        v-else-if="change"
        data-testid="stat-change"
        :class="[changeClass, statTones[change.tone]]"
      >
        <svg
          aria-hidden="true"
          :data-direction="change.direction"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="cwa:size-3.5 cwa:shrink-0"
        >
          <path :d="arrows[change.direction]" />
        </svg>
        <span class="cwa:sr-only">{{ `${directionWords[change.direction]} ` }}</span>
        <span class="cwa:min-w-0 cwa:break-words">{{ change.text }}</span>
      </dd>
      <dd
        v-if="caption"
        class="cwa:m-0 cwa:mt-0.5 cwa:text-helper cwa:break-words"
        :class="[statLook.caption, to && statLook.captionHover]"
      >
        {{ caption }}
      </dd>
    </dl>
  </component>
</template>
