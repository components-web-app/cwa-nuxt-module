<template>
  <CwaUiFieldPresence
    v-if="editor"
    :model="model"
    v-bind="focusListeners"
  >
    <div
      :key="editorKey"
      class="contents"
    >
      <bubble-menu
        class="bg-stone-700 text-stone-100 rounded overflow-hidden text-sm"
        style="z-index: 760"
        :append-to="appendToBody"
        :options="{ strategy: 'fixed' }"
        :editor="editor"
        :update-delay="0"
        @mousedown.prevent
        @contextmenu.stop
      >
        <BubbleMenuButton v-bind="buttonBubbleMenuProps('toggleHeading', 'heading', [{ level: 1 }])">
          H1
        </BubbleMenuButton>
        <BubbleMenuButton v-bind="buttonBubbleMenuProps('toggleHeading', 'heading', [{ level: 2 }])">
          H2
        </BubbleMenuButton>
        <BubbleMenuButton v-bind="buttonBubbleMenuProps('toggleBold', 'bold')">
          Bold
        </BubbleMenuButton>
        <BubbleMenuButton v-bind="buttonBubbleMenuProps('toggleItalic', 'italic')">
          Italic
        </BubbleMenuButton>
        <button
          class="px-1.5 py-1 content-center items-center aria-expanded:bg-blue-600 aria-expanded:text-white"
          :class="[editor.isActive('link') ? 'bg-black text-white' : null]"
          aria-haspopup="dialog"
          :aria-expanded="linkOpen ? 'true' : 'false'"
          @click="showLinkManager"
        >
          Link
        </button>
        <button
          class="px-1.5 py-1 content-center items-center aria-expanded:bg-blue-600 aria-expanded:text-white"
          :class="[editor.isActive('language') ? 'bg-black text-white' : null]"
          aria-haspopup="dialog"
          :aria-expanded="languageOpen ? 'true' : 'false'"
          @click="showLanguageManager"
        >
          Language
        </button>
      </bubble-menu>

      <floating-menu
        class="floating-menu bg-stone-200 text-stone-700 rounded overflow-hidden"
        style="z-index: 760"
        :append-to="appendToBody"
        :options="{ strategy: 'fixed' }"
        :editor="editor"
        :update-delay="0"
        @mousedown.prevent
        @contextmenu.stop
      >
        <BubbleMenuButton v-bind="buttonBubbleMenuProps('toggleHeading', 'heading', [{ level: 1 }])">
          H1
        </BubbleMenuButton>
        <BubbleMenuButton v-bind="buttonBubbleMenuProps('toggleHeading', 'heading', [{ level: 2 }])">
          H2
        </BubbleMenuButton>
        <BubbleMenuButton v-bind="buttonBubbleMenuProps('toggleBulletList', 'bulletList')">
          Bullet List
        </BubbleMenuButton>
      </floating-menu>
    </div>
    <editor-content
      :editor="editor"
      data-cwa-edit-on-click
    />
    <CwaUiLinkPopover
      v-if="linkAt"
      v-model:open="linkOpen"
      :at="linkAt"
      :href="linkHref"
      :new-tab="linkNewTab"
      @apply="applyLink"
      @remove="removeLink"
    />
    <CwaUiLanguagePopover
      v-if="languageAt"
      v-model:open="languageOpen"
      :at="languageAt"
      :lang="languageLang"
      :dir="languageDir"
      @apply="applyLanguage"
      @remove="removeLanguage"
    />
    <CwaUiRemoteChangeConflict
      v-if="remoteChange"
      :change="remoteChange"
      class="mt-2"
    />
  </CwaUiFieldPresence>
</template>

<script lang="ts" setup>
import { StarterKit } from '@tiptap/starter-kit'
import { HeadingId } from '~/tiptap/heading-id'
import { Language } from '~/tiptap/language'
import { Placeholder } from '@tiptap/extension-placeholder'
import { Link } from '@tiptap/extension-link'
import { Collaboration } from '@tiptap/extension-collaboration'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import {
  Editor,
  EditorContent,
} from '@tiptap/vue-3'
import { BubbleMenu, FloatingMenu } from '@tiptap/vue-3/menus'
import { getSchema } from '@tiptap/core'
import type { ChainedCommands, Editor as CoreEditor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import * as Y from 'yjs'
import BubbleMenuButton from '~/components/TipTap/BubbleMenuButton.vue'
import { applyRemoteContent, sameContent } from '~/tiptap/co-editing'
import { createCursorChannel, YRemoteCursors } from '~/tiptap/y-cursors'
import { ANSWER_MS, acquireYSession } from '~/tiptap/y-session'
import { htmlEdit } from '~/tiptap/y-seed'
import { createCollaborationState } from '~/tiptap/y-state'
import type { YSyncData } from '~/tiptap/y-sync'
import { NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import { useCwa, useCwaInlineEditor, useCwaRealtime } from '#imports'
import type { useCwaResourceModel } from '#imports'

const props = defineProps<{
  model: ReturnType<typeof useCwaResourceModel<string>>
  iri: string
  field: string
  disabled?: boolean
  editorClasses?: string
  label?: string
}>()
const emit = defineEmits<{ ready: [] }>()

// Render the menus at the top level so they escape the editor's stacking context and clear the CWA
// page overlay. `document` isn't available in the template expression scope, so define it here.
const appendToBody = () => document.body

const parseOptions = { preserveWhitespace: true } as const
const SETTLE_MS = 1500
const OWN_SAVES = 20

const { model: html, remoteChange, focusedBy, focusListeners, state } = props.model
const $cwa = useCwa()
const event = `yjs:${props.field}`
const { send, on, peers } = useCwaRealtime<Record<string, YSyncData>>(() => props.iri)

type Shared = { doc: Y.Doc, channel: ReturnType<typeof createCursorChannel> }
type Caret = { from: number, to: number } | undefined

const editor = shallowRef<Editor>()
const editorKey = ref(0)
const session = shallowRef<ReturnType<typeof acquireYSession>>()
const ready = ref(false)
const heard = ref(0)
const senders = new Map<string, { name: string, colour: string }>()
let cursorChannel: Shared['channel'] | undefined
let stopHearing: (() => void) | undefined
let settleTimer: ReturnType<typeof setTimeout> | undefined
let bound = false
let holding = false
let typed = false
let unanswered: { base: Uint8Array, timer: ReturnType<typeof setTimeout> } | undefined

let draft: { iri: string, published: string, html: string | null | undefined } | undefined

const besideDraft = computed(() => ($cwa.resources.findDraftComponentIri(props.iri).value ?? props.iri) !== props.iri)
const alone = computed(() => props.iri === NEW_RESOURCE_IRI || besideDraft.value)
const live = computed(() => peers.value.map(peer => peer.clientId))
const inField = computed(() => focusedBy.value.flatMap(peer => peer.clientIds))
const company = computed(() => heard.value >= 0 && !!session.value?.sync.peers().some(peer => live.value.includes(peer.clientId)))
const caughtUp = computed(() => company.value && !!session.value?.sync.caughtUp())
const saver = computed(() => heard.value >= 0 && (!session.value || session.value.sync.isSaver(live.value)))

on(event, ({ clientId, name, colour, data }) => {
  senders.set(clientId, { name, colour })
  session.value?.sync.receive(clientId, data)
})

function extensions(shared?: Shared) {
  return [
    StarterKit.configure({
      // TipTap v3 StarterKit includes Link by default — disable it here and
      // register it explicitly below so we can apply custom configuration.
      link: false,
      ...(shared ? { undoRedo: false as const } : {}),
    }),
    HeadingId,
    Language,
    Placeholder.configure({
      placeholder: 'Write something …',
      emptyEditorClass: 'is-editor-empty text-inherit opacity-50',
    }),
    Link.configure({
      openOnClick: false,
      defaultProtocol: 'https',
      HTMLAttributes: { target: null },
    }),
    ...(shared ? [Collaboration.configure({ document: shared.doc }), YRemoteCursors.configure({ channel: shared.channel })] : []),
  ]
}

const schema = getSchema(extensions())

function storedHtml(iri = props.iri): string | null | undefined {
  return $cwa.resources.getResource(iri).value?.data?.[props.field]
}

function draftDeleted() {
  return !!draft && !$cwa.resources.getResource(draft.iri).value && (storedHtml(draft.published) ?? null) !== (draft.html ?? null)
}

function save(current: CoreEditor) {
  const value = current.isEmpty ? null : current.getHTML()
  const saves = session.value?.saves
  saves?.push(value)
  saves?.splice(0, saves.length - OWN_SAVES)
  html.value = value
}

function isLocal(transaction: Transaction) {
  const sync = transaction.getMeta(ySyncPluginKey)
  return !sync?.isChangeOrigin || !!sync.isUndoRedoOperation
}

function settle() {
  const current = editor.value
  if (!ready.value || holding || !saver.value || !current) {
    return
  }
  sameContent(current, html.value) || save(current)
  session.value?.state.save(storedHtml())
}

function settleSoon() {
  clearTimeout(settleTimer)
  settleTimer = setTimeout(settle, SETTLE_MS)
}

function isOutside(value: string | null | undefined) {
  const writer = $cwa.resources.getResource(props.iri).value?.data?._metadata?.lastWrite?.clientId
  return !session.value?.saves.includes(value ?? null) && !session.value?.sync.peers().some(peer => peer.clientId === writer)
}

function caretIn(previous: Editor | undefined): Caret {
  const selection = document.getSelection()
  if (!previous || !selection?.anchorNode || !selection.focusNode || !previous.view.dom.contains(selection.anchorNode)) {
    return
  }
  try {
    return { from: previous.view.posAtDOM(selection.anchorNode, selection.anchorOffset), to: previous.view.posAtDOM(selection.focusNode, selection.focusOffset) }
  }
  catch {
    return
  }
}

function focusTaken() {
  const active = document.activeElement
  const dom = editorElement()
  return !!active && active !== document.body && !(dom && active.contains(dom))
}

function build(shared?: Shared, wantsFocus = false) {
  const previous = editor.value
  const focus = wantsFocus && !focusTaken()
  const caret = focus ? caretIn(previous) : undefined
  let rendered = !shared
  const editable = !props.disabled && (!!shared || alone.value)
  cursorChannel = shared?.channel
  bound = !!shared
  editor.value = new Editor({
    ...(shared ? {} : { content: html.value }),
    parseOptions,
    editorProps: {
      attributes: {
        role: editable ? 'textbox' : 'presentation',
        class: props.editorClasses || '',
      },
    },
    extensions: extensions(shared),
    onCreate: ({ editor: created }) => {
      rendered = true
      if (focus && !focusTaken()) {
        created.commands.setTextSelection(caret ?? created.state.selection)
        created.view.focus()
      }
    },
    onUpdate: ({ editor: changed, transaction }) => {
      if (!rendered || !editable) {
        return
      }
      if (!shared) {
        save(changed)
        return
      }
      if (isLocal(transaction)) {
        holding ? typed = true : save(changed)
      }
      saver.value && settleSoon()
    },
    editable,
  })
  editorKey.value++
  previous && nextTick(() => previous.destroy())
}

function showRemoteCursors() {
  cursorChannel?.setRemote((session.value?.sync.peers() ?? []).filter(peer => inField.value.includes(peer.clientId)).map(peer => ({
    ...peer,
    name: senders.get(peer.clientId)?.name ?? 'Someone',
    colour: senders.get(peer.clientId)?.colour ?? '#a8a29e',
  })))
}

function letGo() {
  const current = editor.value
  typed && current && !sameContent(current, html.value) && save(current)
  holding = typed = false
}

function applyAsEdit(base: Uint8Array | undefined) {
  const current = editor.value
  const doc = session.value?.doc
  if (base && doc && current && !sameContent(current, html.value)) {
    Y.applyUpdate(doc, htmlEdit(base, html.value, schema, parseOptions))
  }
}

function reconcile() {
  const current = editor.value
  if (!current || unanswered || sameContent(current, html.value)) {
    return
  }
  if (company.value) {
    saver.value && isOutside(html.value) && applyRemoteContent(current, html.value)
    return
  }
  if (!live.value.length) {
    applyRemoteContent(current, html.value)
    return
  }
  holding = true
  unanswered = { base: Y.encodeStateAsUpdate(session.value!.doc), timer: setTimeout(() => answer(false), ANSWER_MS) }
}

function answer(heardBack: boolean) {
  if (!unanswered) {
    return
  }
  clearTimeout(unanswered.timer)
  const { base } = unanswered
  unanswered = undefined
  if (!heardBack || (saver.value && isOutside(html.value))) {
    applyAsEdit(base)
  }
  letGo()
}

function endSession() {
  stopHearing?.()
  stopHearing = undefined
  clearTimeout(settleTimer)
  clearTimeout(unanswered?.timer)
  unanswered = undefined
  holding = typed = false
  const deleted = draftDeleted()
  if (deleted) {
    ready.value && saver.value && session.value?.state.save(draft!.html)
    draft = undefined
  }
  session.value?.release(deleted)
  session.value = undefined
  ready.value = false
}

async function startSession(focus: boolean) {
  endSession()
  const published = $cwa.resources.findPublishedComponentIri(props.iri).value ?? props.iri
  const held = acquireYSession($cwa, `${published}#${props.field}`, {
    send: data => send(event, data),
    others: () => live.value.length > 0,
    html: () => html.value,
    schema,
    parseOptions,
    state: doc => createCollaborationState($cwa.cwaFetch.fetch, { iri: () => published, field: props.field, encode: () => Y.encodeStateAsUpdate(doc) }),
    outside: isOutside,
  })
  session.value = held
  const stop = held.sync.onChange(() => heard.value++)
  if (!await held.loaded || session.value !== held) {
    stop()
    return
  }
  stopHearing = stop
  build({ doc: held.doc, channel: createCursorChannel(cursor => held.sync.setCursor(cursor)) }, focus)
  showRemoteCursors()
  holding = !sameContent(editor.value!, html.value)
  await held.ready
  if (session.value !== held) {
    return
  }
  const start = held.claim()
  ready.value = true
  start === 'stale' && applyAsEdit(held.base)
  typed ||= start === 'ahead'
  letGo()
  settleSoon()
}

function editorElement() {
  try {
    return editor.value?.view.dom
  }
  catch {
    return undefined
  }
}

useCwaInlineEditor(props.model, editorElement, {
  enabled: () => !props.disabled,
  label: props.label ?? 'Content',
  focus: () => editor.value?.commands.focus('end'),
})

const stopReady = watch(editor, () => {
  stopReady()
  nextTick(() => emit('ready'))
}, { flush: 'post' })

onMounted(() => {
  build()
  props.disabled || alone.value || startSession(false)
})

onBeforeUnmount(() => {
  endSession()
  editor.value?.destroy()
})

watch([() => props.iri, () => storedHtml()], ([iri, html]) => {
  const published = $cwa.resources.findPublishedComponentIri(iri).value
  if (published && published !== iri && $cwa.resources.getResource(iri).value?.data) {
    draft = { iri, published, html }
  }
}, { immediate: true, flush: 'sync' })

watch(live, (now, before) => {
  before.filter(clientId => !now.includes(clientId)).forEach(clientId => session.value?.sync.forget(clientId))
})

watch(saver, isSaver => isSaver && settleSoon())

watch([heard, inField], showRemoteCursors)

watch(() => state.value.status === 'saving', (saving, before) => {
  before && !saving && saver.value && settleSoon()
})

watch(remoteChange, (change) => {
  const current = editor.value
  if (!change || !company.value || !current) {
    return
  }
  if (sameContent(current, change.value as string | null | undefined)) {
    change.accept()
    return
  }
  save(current)
  change.keep()
})

watch([html, () => props.iri], ([value, iri], [, before]) => {
  const current = editor.value
  if (!current || (iri !== before && (!props.disabled || !!session.value)) || sameContent(current, value)) {
    return
  }
  if (!bound) {
    applyRemoteContent(current, value)
    return
  }
  ready.value && reconcile()
})

watch(caughtUp, isCaughtUp => isCaughtUp && answer(true))

watch([() => props.disabled, alone, () => props.iri], ([disabled, isAlone], [wasDisabled, wasAlone]) => {
  if (disabled === wasDisabled && (disabled || (isAlone === wasAlone && !draftDeleted()))) {
    return
  }
  endSession()
  if (disabled || isAlone) {
    build(undefined, wasDisabled)
    return
  }
  wasDisabled || build()
  startSession(wasDisabled)
})

const linkAt = ref<{ x: number, y: number }>()
const linkOpen = ref(false)
const linkHref = ref<string | null>(null)
const linkNewTab = ref(false)

function showLinkManager(event: MouseEvent) {
  if (!editor.value) return
  const { href, target } = editor.value.getAttributes('link')
  const { left, bottom } = (event.currentTarget as HTMLElement).getBoundingClientRect()
  linkHref.value = href ?? null
  linkNewTab.value = target === '_blank'
  linkAt.value = { x: left, y: bottom }
  linkOpen.value = true
}

function applyLink({ href, newTab }: { href: string, newTab: boolean }) {
  editor.value?.chain().focus().extendMarkRange('link').setLink({ href, target: newTab ? '_blank' : null }).run()
}

function removeLink() {
  editor.value?.chain().focus().extendMarkRange('link').unsetLink().run()
}

watch(linkOpen, (open) => {
  !open && editor.value?.commands.focus()
})

const languageAt = ref<{ x: number, y: number }>()
const languageOpen = ref(false)
const languageLang = ref<string | null>(null)
const languageDir = ref<string | null>(null)

function showLanguageManager(event: MouseEvent) {
  if (!editor.value) return
  const { lang, dir } = editor.value.getAttributes('language')
  const { left, bottom } = (event.currentTarget as HTMLElement).getBoundingClientRect()
  languageLang.value = lang ?? null
  languageDir.value = dir ?? null
  languageAt.value = { x: left, y: bottom }
  languageOpen.value = true
}

function applyLanguage({ lang, dir }: { lang: string, dir?: 'ltr' | 'rtl' }) {
  editor.value?.chain().focus().extendMarkRange('language').setLanguage({ lang, dir: dir ?? null }).run()
}

function removeLanguage() {
  editor.value?.chain().focus().extendMarkRange('language').unsetLanguage().run()
}

watch(languageOpen, (open) => {
  !open && editor.value?.commands.focus()
})

// Common menu item props
const buttonBubbleMenuProps = computed(() => (call: keyof ChainedCommands, isActiveName: string, editorArgs?: (string | number | object)[]) => {
  return {
    editor: editor.value as Editor,
    editorFn: {
      call,
      arguments: editorArgs,
    },
    isActiveName,
  }
})

defineExpose({
  editor,
})
</script>

<style>
.ProseMirror:focus {
  outline: none;
}
.ProseMirror {
  white-space: pre-wrap !important;
}
</style>
