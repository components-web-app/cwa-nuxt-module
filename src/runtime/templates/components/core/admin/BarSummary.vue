<!-- The manager bar's save status, with its badge and the popover listing the fields to fix. -->
<script setup lang="ts">
import PopoverSurface from '#cwa/templates/components/core/ui/PopoverSurface.vue'
import { computed, onBeforeUnmount, onMounted, ref, useId, useTemplateRef, watch } from 'vue'
import { PopoverAnchor, PopoverArrow, PopoverClose, PopoverPortal, PopoverRoot } from 'reka-ui'
import { infoArrow, infoClose } from '../ui/field-looks'
import { focusRingInset } from '../ui/focus-ring'
import XMarkIcon from '../../ui/icon/XMarkIcon.vue'
import Spinner from '../../ui/Spinner.vue'
import StateGlyph from '../ui/StateGlyph.vue'
import FieldStatusTitle from '../ui/FieldStatusTitle.vue'
import FieldStatusError from '../ui/FieldStatusError.vue'
import FieldStatusConflict from '../ui/FieldStatusConflict.vue'
import type { GlyphKind } from '../ui/StateGlyph.vue'
import { useAnnounce } from '../ui/announce'
import { useStatusPopover } from '../ui/status-popovers'
import { useCwa } from '#cwa/composables/cwa'
import { findInlineEditor, registerBarStatus } from '#cwa/admin/editing/inline-editors'
import { barFieldOrder } from '#cwa/admin/saving/write-violations'
import { findConflictedFieldSaver, findFailedFieldSaver } from '#cwa/resources/field-savers'
import { badgeFor, issueShort, issueText } from '#cwa/admin/saving/field-badge'
import { usePublishState } from '#cwa/admin/saving/publish-state'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { isNewResource } from '#cwa/storage/stores/resources/state'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'

const GAP_HOLD = 300
const SAVED_FOR = 1180
const SLOW_AFTER = 1000

const emit = defineEmits<{ show: [field: string] }>()

const $cwa = useCwa()
const announce = useAnnounce()
const iri = $cwa.admin.resourceStackManager.currentIri
const publish = usePublishState($cwa, iri)

const fieldStates = computed(() => {
  const current = iri.value
  if (!current) {
    return [] as [string, CwaFieldState][]
  }
  const iris = isNewResource(current) ? [current] : $cwa.resources.findAllPublishableIris(current)
  return iris.flatMap(each => Object.entries($cwa.resources.getResource(each).value?.fieldStates ?? {}))
})

const badge = computed(() => badgeFor(fieldStates.value.map(([, state]) => state)))

const busy = computed(() => $cwa.resourcesManager.requestCount.value > 0 || fieldStates.value.some(([, state]) => state.status === 'saving'))

const phase = ref<'rest' | 'saving' | 'saved'>(busy.value ? 'saving' : 'rest')
let gapTimer: ReturnType<typeof setTimeout> | undefined
let savedTimer: ReturnType<typeof setTimeout> | undefined
let slowTimer: ReturnType<typeof setTimeout> | undefined

function clearTimers() {
  clearTimeout(gapTimer)
  clearTimeout(savedTimer)
  clearTimeout(slowTimer)
}

watch(busy, (isBusy) => {
  if (isBusy) {
    clearTimeout(gapTimer)
    clearTimeout(savedTimer)
    if (phase.value !== 'saving') {
      phase.value = 'saving'
      slowTimer = setTimeout(() => phase.value === 'saving' && announce('Saving…'), SLOW_AFTER)
    }
    return
  }
  clearTimeout(gapTimer)
  gapTimer = setTimeout(() => {
    clearTimeout(slowTimer)
    const failed = badge.value.kind || publish.failed.value
    announce(badge.value.kind ? issueText(badge.value) : failed ? 'Not published' : 'All changes saved')
    if (failed) {
      phase.value = 'rest'
      return
    }
    phase.value = 'saved'
    savedTimer = setTimeout(() => {
      phase.value = 'rest'
    }, SAVED_FOR)
  }, GAP_HOLD)
})

watch(iri, () => {
  clearTimers()
  phase.value = busy.value ? 'saving' : 'rest'
})

const button = useTemplateRef<HTMLButtonElement>('button')
let unregisterStatus: (() => void) | undefined
onMounted(() => {
  unregisterStatus = registerBarStatus($cwa, { open: field => openError(field), showFirst: showFirstToFix })
})

onBeforeUnmount(() => {
  clearTimers()
  unregisterStatus?.()
})

const resourceType = computed(() => iri.value ? getResourceTypeFromIri(iri.value) : undefined)

const hasLive = computed(() => !!(iri.value && $cwa.resources.getResource(iri.value).value?.data?.publishedResource))

const rest = computed<{ glyph: GlyphKind, word: string, about: string }>(() => {
  if (isNewResource(iri.value)) {
    return { glyph: 'new', word: 'New', about: 'This component has not been added yet. Add it to place it on the page.' }
  }
  if (publish.published.value === false) {
    const at = publish.scheduledAt.value
    if (at) {
      const date = formatDateTime(at)
      return {
        glyph: 'scheduled',
        word: 'Scheduled',
        about: hasLive.value
          ? `Visitors see the live version until ${date}, when these changes go live. Until then only content administrators see this draft.`
          : `This is unpublished until ${date}, when it goes live. Until then only content administrators can see it.`,
      }
    }
    return {
      glyph: 'draft',
      word: 'Draft',
      about: hasLive.value
        ? 'These changes are unpublished, so visitors still see the live version and only content administrators see this draft. Publish it when you are ready for the changes to go live.'
        : 'This is unpublished, so only content administrators can see it. Publish it when you are ready for it to go live.',
    }
  }
  if (publish.published.value === true) {
    return { glyph: 'live', word: 'Live', about: 'This is live, so visitors can see it. Your changes are saved as a draft, which goes live when you publish it.' }
  }
  if (resourceType.value === CwaResourceTypes.COMPONENT_GROUP) {
    return { glyph: 'group', word: 'Group', about: 'A component group holds the components placed in it. It isn\'t published itself: each of its components is published on its own.' }
  }
  return { glyph: 'saved', word: 'Saved', about: 'All changes are saved. This has no separate live version, so visitors see changes as soon as they are saved.' }
})

const status = computed<{ state: string, glyph?: GlyphKind, full: string, short: string, about?: string }>(() => {
  if (phase.value === 'saving') {
    return { state: 'saving', full: 'Saving…', short: 'Saving…' }
  }
  if (badge.value.kind) {
    return { state: badge.value.kind, glyph: badge.value.kind, full: `${issueText(badge.value)} →`, short: issueShort(badge.value) }
  }
  if (publish.failed.value) {
    return { state: 'error', glyph: 'error', full: 'Not published · Retry', short: 'Not published' }
  }
  if (phase.value === 'saved') {
    return { state: 'saved', glyph: 'saved', full: 'All changes saved', short: 'Saved' }
  }
  const { glyph, word, about } = rest.value
  return { state: 'rest', glyph, full: word, short: word, about }
})

const aboutId = useId()

const actionable = computed(() => (!!badge.value.kind || publish.failed.value) && phase.value !== 'saving')

function inPageError(field: string | undefined) {
  if (!field) {
    return undefined
  }
  const conflicted = fieldStates.value.find(([name, each]) => name === field && each.status === 'conflict')?.[1]
  const conflictSaver = conflicted && findConflictedFieldSaver($cwa, iri.value, field)
  if (conflictSaver?.conflict) {
    return { field, state: conflicted, label: conflictSaver.label, change: conflictSaver.conflict }
  }
  const state = fieldStates.value.find(([name, each]) => name === field && each.status === 'error')?.[1]
  if (!state) {
    return undefined
  }
  const saver = findFailedFieldSaver($cwa, iri.value, field)
  if (saver?.failure) {
    return { field, state, label: saver.label, model: saver.failure, canRetry: !!saver.failure.retry }
  }
  const editor = findInlineEditor($cwa, { iri: () => iri.value, field })
  return editor?.model ? { field, state, label: editor.label, model: editor.model, canRetry: state.error?.kind !== 'invalid' } : undefined
}

function firstToFix() {
  const bar = barFieldOrder($cwa)
  const rank = (field: string) => bar.includes(field) ? bar.indexOf(field) : bar.length
  const order: CwaFieldState['status'][] = ['conflict', 'error']
  for (const kind of order) {
    const found = fieldStates.value.filter(([, state]) => state.status === kind).map(([field]) => field)
    if (found.length) {
      return found.sort((a, b) => rank(a) - rank(b))[0]
    }
  }
  return undefined
}

const opensError = computed(() => !!badge.value.kind && !!inPageError(firstToFix()))

const opensConflict = computed(() => !!inPageError(firstToFix())?.change)

const actionLabel = computed(() => badge.value.kind ? `${issueText(badge.value)}, ${opensConflict.value ? 'Use theirs or Keep mine' : opensError.value ? 'Retry or Reset' : 'show the field'}` : 'Not published, retry')

const open = ref(false)
const errorField = ref<string>()
const shownError = computed(() => inPageError(errorField.value))
const errorBody = useTemplateRef<{ focusRetry: () => void }>('errorBody')
const conflictBody = useTemplateRef<{ focusTheirs: () => void }>('conflictBody')
const shownTitle = computed(() => {
  const shown = shownError.value
  const name = shown?.label ?? shown?.field
  return shown?.change ? `${name}: changed by ${shown.change.name}` : `${name}: not saved`
})

watch(actionable, (isActionable) => {
  isActionable && (open.value = false)
})

watch(shownError, (shown) => {
  shown || (errorField.value = undefined)
})

function openError(field: string) {
  if (!inPageError(field)) {
    return false
  }
  errorField.value = field
  return true
}

function act() {
  if (!actionable.value) {
    open.value = !open.value
    return
  }
  if (badge.value.kind) {
    if (shownError.value) {
      errorField.value = undefined
      return
    }
    showFirstToFix()
    return
  }
  publish.retry()
}

function showFirstToFix() {
  const field = firstToFix()
  if (!field) {
    return false
  }
  openError(field) || emit('show', field)
  return true
}

function onOpenChange(next: boolean) {
  open.value = next
  if (!next) {
    errorField.value = undefined
  }
}

const isOpen = computed(() => !!shownError.value || (open.value && !actionable.value))
const stack = useStatusPopover(() => onOpenChange(false))

watch(isOpen, (opened) => {
  opened ? stack.claim() : stack.release()
})

function keepForOwnButton(event: CustomEvent<{ originalEvent: Event }>) {
  const target = event.detail.originalEvent.target
  target instanceof Node && button.value?.contains(target) && event.preventDefault()
}

function onOpenAutoFocus(event: Event) {
  event.preventDefault()
  errorBody.value?.focusRetry()
  conflictBody.value?.focusTheirs()
}

function onCloseAutoFocus(event: Event) {
  event.preventDefault()
  button.value?.focus({ preventScroll: true })
}

function closeError(run: () => unknown) {
  errorField.value = undefined
  run()
}

function retry() {
  const shown = shownError.value
  closeError(() => shown?.model?.retry?.())
}

function reset() {
  const shown = shownError.value
  closeError(() => shown?.model?.reset?.())
}

function useTheirs() {
  const shown = shownError.value
  closeError(() => shown?.change?.accept())
}

function keepMine() {
  const shown = shownError.value
  closeError(() => shown?.change?.keep())
}
</script>

<template>
  <PopoverRoot
    :open="isOpen"
    @update:open="onOpenChange"
  >
    <PopoverAnchor as-child>
      <button
        ref="button"
        type="button"
        :aria-label="actionable ? actionLabel : `Status: ${status.full}`"
        :aria-haspopup="actionable && !opensError ? undefined : 'dialog'"
        :aria-expanded="actionable && !opensError ? undefined : (shownError || open) ? 'true' : 'false'"
        :data-state="status.state"
        data-testid="bar-summary"
        class="cwa:inline-flex cwa:h-full cwa:shrink-0 cwa:cursor-pointer cwa:items-center cwa:gap-1 cwa:whitespace-nowrap cwa:px-2 cwa:text-label cwa:text-fg-muted cwa:hover:bg-button cwa:aria-expanded:bg-button cwa:aria-expanded:text-fg cwa:aria-expanded:shadow-[inset_0_-2px_0_currentColor] cwa:@max-[40rem]:aspect-square cwa:@max-[40rem]:justify-center cwa:@max-[40rem]:px-0"
        :class="[focusRingInset, actionable ? 'cwa:font-semibold cwa:text-fg' : '']"
        @click="act"
      >
        <Spinner
          v-show="status.state === 'saving'"
          data-testid="bar-summary-spinner"
        />
        <StateGlyph
          v-if="status.glyph"
          :kind="status.glyph"
        />
        <span
          v-if="actionable"
          aria-hidden="true"
          class="cwa:hidden cwa:@min-[64rem]:inline"
        >{{ status.full }}</span>
        <span
          aria-hidden="true"
          class="cwa:hidden cwa:@min-[40rem]:inline"
          :class="actionable ? 'cwa:@min-[64rem]:hidden' : ''"
        >{{ status.short }}</span>
      </button>
    </PopoverAnchor>
    <PopoverPortal>
      <PopoverSurface
        v-if="shownError"
        side="top"
        align="end"
        :aria-label="shownTitle"
        data-testid="bar-summary-popover"
        class="cwa:w-max cwa:max-w-[min(20rem,calc(100vw-1rem))] cwa:p-popover cwa:text-control"
        @interact-outside="keepForOwnButton"
        @open-auto-focus="onOpenAutoFocus"
        @close-auto-focus="onCloseAutoFocus"
      >
        <FieldStatusTitle
          :title="shownTitle"
          :glyph="shownError.change ? 'conflict' : 'error'"
          @close="onOpenChange(false)"
        />
        <FieldStatusConflict
          v-if="shownError.change"
          ref="conflictBody"
          :who="shownError.change.name"
          :theirs="shownError.change.value === undefined ? undefined : { value: shownError.change.value }"
          @theirs="useTheirs"
          @mine="keepMine"
        />
        <FieldStatusError
          v-else
          ref="errorBody"
          :message="shownError.state.error?.message"
          :can-retry="shownError.canRetry"
          @retry="retry"
          @reset="reset"
        />
        <PopoverArrow
          :width="12"
          :height="6"
          class="cwa:fill-surface-menu"
        />
      </PopoverSurface>
      <PopoverSurface
        v-else
        side="top"
        align="end"
        :aria-label="status.short"
        :aria-describedby="status.about ? aboutId : undefined"
        data-testid="bar-summary-popover"
        look="info"
        @interact-outside="keepForOwnButton"
        @close-auto-focus="onCloseAutoFocus"
      >
        <div
          class="cwa:flex cwa:h-[1cap] cwa:items-center cwa:gap-2 cwa:font-semibold"
          :class="status.about ? 'cwa:mb-4' : ''"
        >
          <StateGlyph
            v-if="status.glyph"
            :kind="status.glyph"
            on-info
          />
          <span class="cwa:min-w-0 cwa:flex-1 cwa:trim-text">{{ status.short }}</span>
          <PopoverClose
            aria-label="Close"
            :class="infoClose"
          >
            <XMarkIcon class="cwa:size-3" />
          </PopoverClose>
        </div>
        <p
          v-if="status.about"
          :id="aboutId"
          class="cwa:m-0 cwa:trim-text"
        >
          {{ status.about }}
        </p>
        <PopoverArrow
          :width="14"
          :height="7"
          :class="infoArrow"
        >
          <path
            d="M0 0L6 6L12 0"
            vector-effect="non-scaling-stroke"
          />
        </PopoverArrow>
      </PopoverSurface>
    </PopoverPortal>
  </PopoverRoot>
</template>
