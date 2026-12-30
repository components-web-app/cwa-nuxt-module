<!-- Edits a single line of text where it sits on the page, saving through its field model as you type. -->
<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'
import CwaUiRemoteChangeConflict from '../../ui/RemoteChangeConflict.vue'
import { useFieldModel } from './field-context'
import { BUSY_TEXT } from '#cwa/admin/publish-permission'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaInlineEditor } from '#cwa/composables/cwa-inline-editor'
import { focusAtEnd } from '#cwa/utils/focus-at-end'
import { openBarStatus } from '#cwa/admin/editing/inline-editors'
import type { ResourceModelField } from '#cwa/resources/model-editors'

const props = withDefaults(defineProps<{
  model: ResourceModelField<string>
  label: string
  placeholder?: string
  tag?: string
}>(), {
  placeholder: undefined,
  tag: 'span',
})

const emit = defineEmits<{ 'update:modelValue': [value: string | null | undefined] }>()

const { value, held } = useFieldModel<string>(props, emit)

const root = useTemplateRef<HTMLElement>('root')
const valueEl = useTemplateRef<HTMLElement>('valueEl')
const editor = useTemplateRef<HTMLElement>('editor')
const editing = ref(false)
let composing = false

const text = computed(() => value.value ?? '')
const remoteChange = computed(() => props.model.remoteChange.value)
const $cwa = useCwa()
const failed = computed(() => props.model.state?.value.status === 'error')
const failedId = useId()
const busy = computed(() => props.model.busy?.value || undefined)
const busyId = useId()
const invalid = computed(() => ({
  ...(failed.value && { 'aria-invalid': 'true' as const }),
  ...((failed.value || busy.value) && { 'aria-describedby': [failed.value && failedId, busy.value && busyId].filter(Boolean).join(' ') }),
}))

function singleLine(source: string) {
  return source.replace(/\r\n|[\r\n\u2028\u2029]/g, ' ')
}

function selectedRange() {
  const selection = window.getSelection()
  return selection?.rangeCount && editor.value?.contains(selection.anchorNode) ? selection.getRangeAt(0) : undefined
}

function showText() {
  const el = editor.value
  const next = singleLine(text.value)
  if (!el || composing || el.textContent === next) {
    return
  }
  const before = selectedRange()?.cloneRange()
  before?.setStart(el, 0)
  const caret = before?.toString().length
  el.textContent = next
  if (caret !== undefined) {
    window.getSelection()?.collapse(el.firstChild ?? el, Math.min(caret, next.length))
  }
}

watch(text, showText, { flush: 'post' })

async function start() {
  if (editing.value) {
    editor.value?.focus()
    return
  }
  editing.value = true
  composing = false
  await nextTick()
  const el = editor.value
  if (!el) {
    return
  }
  editableIn(el)
  showText()
  focusAtEnd(el)
}

async function finish(refocus: boolean) {
  editing.value = false
  if (refocus) {
    await nextTick()
    valueEl.value?.focus({ preventScroll: true })
  }
}

function onInput() {
  value.value = singleLine(editor.value?.textContent ?? '') || null
}

const editableMode = ref<'plaintext-only' | 'true'>('plaintext-only')

function editableIn(el: HTMLElement) {
  if (!held.value && !el.isContentEditable) {
    editableMode.value = 'true'
  }
}

watch(held, async (now) => {
  await nextTick()
  !now && editor.value && editableIn(editor.value)
})

function onBeforeInput(event: InputEvent) {
  const { inputType } = event
  if (inputType === 'insertParagraph' || inputType === 'insertLineBreak') {
    event.preventDefault()
    event.isComposing || commit(true)
    return
  }
  if (held.value) {
    event.preventDefault()
    return
  }
  if (inputType.startsWith('format')) {
    event.preventDefault()
    return
  }
  const inserted = event.dataTransfer?.getData('text/plain') || event.data || ''
  const line = singleLine(inserted)
  if (event.isComposing || (!/^insertFrom(?:Paste|Drop|Yank)/.test(inputType) && line === inserted)) {
    return
  }
  event.preventDefault()
  const [at] = event.getTargetRanges()
  at && window.getSelection()?.setBaseAndExtent(at.startContainer, at.startOffset, at.endContainer, at.endOffset)
  document.execCommand('insertText', false, line)
}

function onCompositionStart() {
  composing = true
}

function onCompositionEnd() {
  composing = false
  showText()
}

function onCopy(event: ClipboardEvent) {
  const selected = selectedRange()?.toString()
  if (!selected) {
    return
  }
  event.preventDefault()
  event.clipboardData?.setData('text/plain', selected)
  event.type === 'cut' && document.execCommand('delete')
}

function onDragstart(event: DragEvent) {
  const selected = selectedRange()?.toString()
  selected && event.dataTransfer?.setData('text/plain', selected)
}

function commit(refocus: boolean) {
  if (!editing.value) {
    return
  }
  finish(refocus)
}

let actedOnEscape = false

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault()
    commit(true)
  }
  else if (event.key === 'Escape') {
    actedOnEscape = true
    const toBar = failed.value
    finish(false).then(() => {
      const field = props.model.editorKey?.field
      if (toBar && field && openBarStatus($cwa, field)) {
        return
      }
      document.activeElement === document.body && valueEl.value?.focus({ preventScroll: true })
    })
  }
}

function onRootKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && actedOnEscape) {
    actedOnEscape = false
    event.stopPropagation()
  }
}

useCwaInlineEditor(props.model, root, { focus: start, label: props.label })
</script>

<template>
  <component
    :is="tag"
    ref="root"
    class="cwa:relative"
    v-bind="props.model.focusListeners"
    @keydown="onRootKeydown"
  >
    <span
      v-if="editing"
      ref="editor"
      :contenteditable="held ? 'false' : editableMode"
      :tabindex="held ? -1 : undefined"
      role="textbox"
      aria-multiline="false"
      enterkeyhint="done"
      data-testid="inline-edit-editor"
      :aria-label="label"
      :aria-placeholder="placeholder"
      :aria-readonly="held ? 'true' : undefined"
      :data-placeholder="text ? undefined : placeholder || '\u200B'"
      v-bind="invalid"
      class="cwa:cursor-text cwa:[line-break:inherit] cwa:[overflow-wrap:inherit] cwa:[white-space-collapse:preserve] cwa:not-supports-[white-space-collapse:preserve]:whitespace-pre-wrap cwa:outline-none cwa:data-placeholder:before:opacity-60 cwa:data-placeholder:before:content-[attr(data-placeholder)]"
      @beforeinput="onBeforeInput($event as InputEvent)"
      @input="onInput"
      @compositionstart="onCompositionStart"
      @compositionend="onCompositionEnd"
      @copy="onCopy"
      @cut="onCopy"
      @dragstart="onDragstart"
      @keydown="onKeydown"
      @blur="commit(false)"
    />
    <span
      v-show="!editing"
      ref="valueEl"
      role="button"
      tabindex="0"
      data-testid="inline-edit-value"
      data-cwa-edit-on-click
      v-bind="invalid"
      :aria-label="`Edit ${label}: ${text || placeholder || 'empty'}`"
      class="cwa:cursor-text"
      :class="[focusRing, { 'cwa:opacity-60': !text }]"
      @click="start"
      @keydown.enter.prevent="start"
      @keydown.space.prevent="start"
    >{{ text || placeholder }}</span>
    <span
      v-if="failed"
      :id="failedId"
      class="cwa:sr-only"
    >Not saved. Press Escape for Retry and Reset.</span>
    <span
      v-if="busy"
      :id="busyId"
      class="cwa:sr-only"
    >{{ BUSY_TEXT[busy] }}</span>
    <CwaUiRemoteChangeConflict
      v-if="remoteChange"
      :change="remoteChange"
      class="cwa:mt-1"
    />
  </component>
</template>
