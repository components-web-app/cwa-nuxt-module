<!-- The phone bottom sheet that menus and pickers open in, with swipe to close and staged choices. -->
<script setup lang="ts">
import { isKeyboardHold } from '#cwa/admin/editing/keyboard-hold'
import { focusRingInset } from '#cwa/templates/components/core/ui/focus-ring'
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import CheckGlyph from './CheckGlyph.vue'
import XMarkIcon from '../../ui/icon/XMarkIcon.vue'
import { prefersReducedMotion } from './sheet-media'
import { useSwipeDown } from './swipe-down'

defineOptions({ inheritAttrs: false })

const { label, actions = false, search = false, panelId, returnTo, testId = 'sheet' } = defineProps<{
  label: string
  actions?: boolean
  search?: boolean
  panelId?: string
  returnTo?: HTMLElement | null
  testId?: string
}>()

const open = defineModel<boolean>('open', { required: true })

const emit = defineEmits<{
  apply: []
  discard: []
  closed: []
}>()

defineSlots<{
  header?: () => any
  default?: () => any
}>()

const content = useTemplateRef<{ $el: HTMLElement } | null>('content')
const viewport = ref<{ bottom: number, height: number, layout: number }>()
const atTop = ref(true)
let finished = false
const swipe = useSwipeDown(() => content.value?.$el, () => finish('apply'))
const { offset, dragging, sliding } = swipe

function measure() {
  const visual = window.visualViewport
  if (!visual) {
    return
  }
  viewport.value = { bottom: Math.max(0, window.innerHeight - visual.height - visual.offsetTop), height: visual.height, layout: window.innerHeight }
}

const fit = computed(() => {
  const moved = offset.value === undefined ? {} : { translate: `0px ${offset.value}px` }
  if (!viewport.value) {
    return moved
  }
  const { bottom, height, layout } = viewport.value
  const room = height - 16
  return {
    ...moved,
    paddingBottom: bottom > 0 ? `${bottom}px` : undefined,
    maxHeight: `${Math.min(layout * 0.7, room) + bottom}px`,
    height: search ? `${Math.min(layout * 0.6, room) + bottom}px` : undefined,
  }
})

let holding = false

function hold() {
  holding = true
  finished = false
  swipe.reset()
  atTop.value = true
  measure()
  window.visualViewport?.addEventListener('resize', measure)
  window.visualViewport?.addEventListener('scroll', measure)
}

function release() {
  if (!holding) {
    return
  }
  holding = false
  window.visualViewport?.removeEventListener('resize', measure)
  window.visualViewport?.removeEventListener('scroll', measure)
  const target = returnTo
  nextTick(() => target?.isConnected && !isKeyboardHold(document.activeElement) && target.focus({ preventScroll: true }))
}

watch(open, isOpen => isOpen ? hold() : release(), { immediate: true })
onBeforeUnmount(release)

function finish(how: 'apply' | 'discard') {
  if (finished) {
    return
  }
  finished = true
  if (actions) {
    if (how === 'apply') {
      emit('apply')
    }
    else {
      emit('discard')
    }
  }
  open.value = false
}

function onOpenChange(next: boolean) {
  !next && finish('discard')
}

function focusFirst(event: Event) {
  event.preventDefault()
  const panel = content.value?.$el
  const target = panel?.querySelector?.<HTMLElement>('[data-sheet-focus]') ?? panel
  target?.focus({ preventScroll: true })
  target instanceof HTMLInputElement && nextTick(() => {
    const end = target.value.length
    target.setSelectionRange(end, end)
  })
}

function onScroll(event: Event) {
  atTop.value = (event.target as HTMLElement).scrollTop <= 0
}

function start(event: PointerEvent, fromBody: boolean) {
  swipe.start(event, finished || (fromBody && !atTop.value))
}

function end(event: PointerEvent) {
  swipe.end(event, prefersReducedMotion())
}

const SLIDE_IN = 'cwa:motion-safe:animate-[cwa-sheet-in_var(--cwa-duration-slow)_cubic-bezier(0.32,0.72,0,1)]'
const SLIDE_OUT = 'cwa:pointer-events-none cwa:motion-safe:animate-[cwa-sheet-out_var(--cwa-duration-slow)_cubic-bezier(0.32,0.72,0,1)]'
const FADE_IN = 'cwa:motion-safe:animate-[cwa-line-in_var(--cwa-duration-slow)_ease-out]'
const FADE_OUT = 'cwa:pointer-events-none cwa:motion-safe:animate-[cwa-fade-out_var(--cwa-duration-slow)_ease-out]'
const motion = computed(() => sliding.value && !dragging.value ? 'cwa:transition-[translate] cwa:duration-(--cwa-duration-base) cwa:ease-out' : '')
const sideButton = `${focusRingInset} cwa:grid cwa:size-hit cwa:shrink-0 cwa:cursor-pointer cwa:place-items-center cwa:text-fg cwa:hover:bg-field-hover`
</script>

<template>
  <DialogRoot
    :open="open"
    @update:open="onOpenChange"
  >
    <DialogPortal>
      <Transition
        appear
        :enter-active-class="FADE_IN"
        :leave-active-class="FADE_OUT"
      >
        <DialogOverlay
          v-if="open"
          force-mount
          :data-testid="`${testId}-scrim`"
          class="cwa:fixed cwa:inset-0 cwa:z-context cwa:bg-black/40"
        />
      </Transition>
      <Transition
        appear
        :enter-active-class="SLIDE_IN"
        :leave-active-class="SLIDE_OUT"
        @after-leave="emit('closed')"
      >
        <DialogContent
          v-if="open"
          ref="content"
          force-mount
          aria-modal="true"
          :aria-describedby="undefined"
          :data-testid="testId"
          class="cwa:admin-font cwa:box-border cwa:fixed cwa:inset-x-0 cwa:bottom-0 cwa:z-context cwa:flex cwa:max-h-[70vh] cwa:flex-col cwa:bg-surface-menu cwa:pb-[env(safe-area-inset-bottom)] cwa:text-control cwa:text-fg cwa:shadow-popover cwa:outline-1 cwa:outline-transparent"
          :class="[{ 'cwa:h-[60vh]': search }, motion]"
          :style="fit"
          v-bind="$attrs"
          @open-auto-focus="focusFirst"
          @close-auto-focus.prevent
          @pointermove="swipe.move"
          @pointerup="end"
          @pointercancel="end"
        >
          <div
            :id="panelId"
            class="cwa:flex cwa:min-h-0 cwa:flex-1 cwa:flex-col"
          >
            <div class="cwa:shrink-0 cwa:shadow-[inset_0_-1px_0_var(--cwa-color-line)]">
              <div
                :data-testid="`${testId}-grip`"
                class="cwa:touch-none cwa:select-none"
                @pointerdown="start($event, false)"
              >
                <div
                  aria-hidden="true"
                  :data-testid="`${testId}-handle`"
                  class="cwa:mx-auto cwa:mt-2 cwa:h-1 cwa:w-10 cwa:bg-fg-muted"
                />
                <div
                  class="cwa:flex cwa:min-h-11 cwa:items-center cwa:gap-2"
                  :class="actions ? '' : 'cwa:px-4'"
                >
                  <button
                    v-if="actions"
                    type="button"
                    aria-label="Discard changes"
                    :data-testid="`${testId}-discard`"
                    :class="sideButton"
                    @click="finish('discard')"
                  >
                    <XMarkIcon
                      aria-hidden="true"
                      class="cwa:size-5"
                    />
                  </button>
                  <DialogTitle
                    class="cwa:min-w-0 cwa:flex-1 cwa:truncate cwa:text-label cwa:font-semibold cwa:text-fg"
                    :class="{ 'cwa:text-center': actions }"
                  >
                    {{ label }}
                  </DialogTitle>
                  <button
                    v-if="actions"
                    type="button"
                    aria-label="Apply"
                    :data-testid="`${testId}-apply`"
                    :class="sideButton"
                    @click="finish('apply')"
                  >
                    <CheckGlyph class="cwa:size-4" />
                  </button>
                </div>
              </div>
            </div>
            <slot name="header" />
            <div
              data-sheet-body
              class="cwa:min-h-0 cwa:flex-1 cwa:overflow-y-auto cwa:overscroll-contain"
              :class="atTop ? 'cwa:touch-pan-down' : 'cwa:touch-pan-y'"
              @scroll.passive="onScroll"
              @pointerdown="start($event, true)"
            >
              <slot />
            </div>
          </div>
        </DialogContent>
      </Transition>
    </DialogPortal>
  </DialogRoot>
</template>
