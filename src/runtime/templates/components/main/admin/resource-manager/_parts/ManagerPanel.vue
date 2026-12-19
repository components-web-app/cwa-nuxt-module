<!-- A component's own controls over the manager bar's tabs: Close or Back, the title and the contents. -->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, shallowReactive, useId, useTemplateRef, watch } from 'vue'
import { focusWhenReady, managerBar } from '#cwa/admin/editing/action-focus'
import type { ManagerPanel } from '#cwa/admin/editing/manager-panel'
import { useAnnounce } from '#cwa/templates/components/core/ui/announce'
import { belongsToOpenControl } from '#cwa/templates/components/core/ui/escape-owner'
import { managerPanelViewsKey } from '#cwa/templates/components/core/ui/field-keys'
import type { ManagerPanelView } from '#cwa/templates/components/core/ui/field-keys'
import Button from '#cwa/templates/components/ui/Button.vue'
import ArrowLeftIcon from '#cwa/templates/components/ui/icon/ArrowLeftIcon.vue'
import XMarkIcon from '#cwa/templates/components/ui/icon/XMarkIcon.vue'

const { panel, entry, swapped = false } = defineProps<{
  panel: ManagerPanel
  entry: () => HTMLElement | null | undefined
  swapped?: boolean
}>()

const opening = swapped ? '' : 'cwa:motion-safe:animate-[cwa-panel-in_var(--cwa-duration-base)_var(--cwa-ease-out)]'

const titleId = useId()
const root = useTemplateRef<HTMLElement>('root')
const announce = useAnnounce()
const views = shallowReactive<ManagerPanelView[]>([])
provide(managerPanelViewsKey, views)

const titles = computed(() => [panel.title(), ...views.map(view => view.title())])
const title = computed(() => titles.value.at(-1)!)
const backLabel = computed(() => views.length ? `Back to ${titles.value.at(-2)}` : `Close ${title.value}`)
watch(title, text => announce(text), { immediate: true })

const focused = document.activeElement as HTMLElement | null
const covered = focused?.closest('[data-cwa-panel-covers]') ? focused : undefined
let returnTo = covered

onMounted(() => covered && entry()?.focus())

watch(() => views.length, () => {
  root.value?.contains(document.activeElement) && focusWhenReady(entry)
})

onBeforeUnmount(() => {
  if (root.value?.contains(document.activeElement)) {
    focusWhenReady(() => returnTo?.isConnected && !returnTo.closest('[inert]') ? returnTo : entry())
  }
})

function goBack() {
  const view = views.at(-1)
  view ? view.back() : panel.close()
}

function onFocusIn({ relatedTarget }: FocusEvent) {
  if (relatedTarget instanceof HTMLElement && !managerBar()?.contains(relatedTarget)) {
    returnTo = relatedTarget
  }
}

function onMousedown(event: MouseEvent) {
  (event.target as Element).closest('input, textarea, select, [contenteditable]') || event.preventDefault()
}

function onEscape(event: KeyboardEvent) {
  if (event.defaultPrevented || belongsToOpenControl(event, root.value)) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  goBack()
}
</script>

<template>
  <div
    ref="root"
    role="group"
    :aria-labelledby="titleId"
    data-testid="manager-panel"
    data-cwa-focus-handover
    class="cwa:contents"
    @mousedown="onMousedown"
    @focusin="onFocusIn"
    @keydown.esc="onEscape"
  >
    <div
      class="cwa:absolute cwa:inset-0 cwa:z-[3] cwa:col-start-1 cwa:col-end-2 cwa:row-start-1 cwa:row-end-2 cwa:flex cwa:min-w-0 cwa:items-center cwa:gap-2 cwa:bg-surface cwa:pe-row-x cwa:pb-px cwa:shadow-[inset_0_-1px_0_var(--cwa-color-line)]"
      :class="opening"
    >
      <Button
        :label="backLabel"
        :icon="views.length ? ArrowLeftIcon : XMarkIcon"
        icon-only
        variant="ghost"
        data-testid="manager-panel-back"
        @click="goBack"
      />
      <div
        :id="titleId"
        data-testid="manager-panel-title"
        class="cwa:min-w-0 cwa:truncate cwa:text-label cwa:text-fg"
      >
        {{ title }}
      </div>
    </div>
    <div
      class="cwa:absolute cwa:inset-0 cwa:z-[3] cwa:col-start-1 cwa:col-end-3 cwa:row-start-2 cwa:row-end-3 cwa:grid cwa:min-w-0 cwa:overflow-hidden cwa:bg-surface cwa:[--cwa-spacing-row-gap:0.5rem]"
      :class="opening"
    >
      <component
        :is="panel.component"
        v-bind="panel.props()"
      />
    </div>
  </div>
</template>
