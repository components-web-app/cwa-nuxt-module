// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, nextTick, ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import type { DOMWrapper } from '@vue/test-utils'
import { axe } from '../../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../../test/utils/focus-ring'
import { findInlineEditor, openInlineEditor, registerBarStatus } from '#cwa/admin/editing/inline-editors'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'
import type { RemoteFieldChange, ResourceModelField } from '#cwa/resources/model-editors'
import InlineEdit from './InlineEdit.vue'

const cwa = await vi.hoisted(async () => ({ services: new (await import('#cwa/cwa-services')).CwaServices(), resources: { isIriPublishableEquivalent: () => false } }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => cwa }))

const EDITOR = '[data-testid="inline-edit-editor"]'

enableAutoUnmount(afterEach)

afterEach(() => {
  Reflect.deleteProperty(document, 'execCommand')
  document.body.innerHTML = ''
})

function fieldModel(initial: string | null, remote?: RemoteFieldChange<string>, status: CwaFieldState['status'] = 'idle') {
  const focusin = vi.fn()
  const state = ref<CwaFieldState>({ status, waiting: false, slow: false })
  const model: ResourceModelField<string> = {
    model: ref(initial),
    state,
    remoteChange: computed(() => remote),
    focusListeners: { onFocusin: focusin, onFocusout: vi.fn(), onPointerdown: vi.fn() },
    editorKey: { iri: () => '/component/title', field: 'title' },
  }
  return { model, focusin, state }
}

function mountEdit(initial: string | null = 'How we build a kitchen', props: Record<string, unknown> = {}, status?: CwaFieldState['status']) {
  const field = fieldModel(initial, undefined, status)
  const wrapper = mount(InlineEdit, { props: { model: field.model, label: 'Title', ...props }, attachTo: document.body })
  return { wrapper, ...field }
}

function shown(wrapper: ReturnType<typeof mountEdit>['wrapper']) {
  return wrapper.get<HTMLElement>('[data-testid="inline-edit-value"]')
}

async function startEditing(wrapper: ReturnType<typeof mountEdit>['wrapper']) {
  await shown(wrapper).trigger('click')
  await flushPromises()
  return editorOf(wrapper)
}

function editorOf(wrapper: ReturnType<typeof mountEdit>['wrapper']) {
  return wrapper.get<HTMLElement>(EDITOR)
}

async function type(input: DOMWrapper<HTMLElement>, text: string) {
  input.element.textContent = text
  await input.trigger('input')
}

function placeCaret(element: HTMLElement, start: number, end = start) {
  window.getSelection()!.setBaseAndExtent(element.firstChild!, start, element.firstChild!, end)
}

function beforeInput(element: HTMLElement, inputType: string, init: { text?: string, data?: string, isComposing?: boolean } = {}) {
  const event = new InputEvent('beforeinput', { inputType, data: init.data ?? null, isComposing: init.isComposing, bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: init.text === undefined ? null : { getData: (kind: string) => kind === 'text/plain' ? init.text : '<b>rich</b>' } })
  Object.defineProperty(event, 'getTargetRanges', { value: () => [] })
  element.dispatchEvent(event)
  return event
}

function textBefore(element: HTMLElement, caret: Range) {
  const before = document.createRange()
  before.setStart(element, 0)
  before.setEnd(caret.endContainer, caret.endOffset)
  return before.toString()
}

function stubExecCommand() {
  const execCommand = vi.fn()
  Object.assign(document, { execCommand })
  return execCommand
}

describe('InlineEdit (#461)', () => {
  test('shows the value as text in the page\'s own font, named as an edit control', () => {
    const { wrapper } = mountEdit()

    expect(shown(wrapper).text()).toBe('How we build a kitchen')
    expect(shown(wrapper).attributes('role')).toBe('button')
    expect(shown(wrapper).attributes('tabindex')).toBe('0')
    expect(shown(wrapper).attributes('aria-label')).toBe('Edit Title: How we build a kitchen')
    expect(wrapper.find(EDITOR).exists()).toBe(false)
  })

  test('the shown text edits on click, so one click on the page selects its component and starts editing there, and the editor is left to place its own caret (#648)', async () => {
    const { wrapper } = mountEdit()

    expect(shown(wrapper).attributes('data-cwa-edit-on-click')).toBe('')
    const editor = await startEditing(wrapper)
    expect(editor.attributes('data-cwa-edit-on-click')).toBeUndefined()
  })

  test('an empty value shows the placeholder, muted', () => {
    const { wrapper } = mountEdit(null, { placeholder: 'Add a title' })

    expect(shown(wrapper).text()).toBe('Add a title')
    expect(shown(wrapper).classes()).toContain('cwa:opacity-60')
  })

  test('a click or Enter turns it into a single-line textbox holding the value, focused, named by its label', async () => {
    const { wrapper } = mountEdit()
    const input = await startEditing(wrapper)

    expect(input.element.textContent).toBe('How we build a kitchen')
    expect(document.activeElement).toBe(input.element)
    expect(input.attributes()).toMatchObject({ 'aria-label': 'Title', 'role': 'textbox', 'aria-multiline': 'false', 'contenteditable': 'plaintext-only' })
    await input.trigger('keydown', { key: 'Escape' })

    await shown(wrapper).trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(wrapper.find(EDITOR).exists()).toBe(true)
  })

  test('the clicked text stays in the document, hidden, while editing, so the page click that started editing still selects its component', async () => {
    const { wrapper } = mountEdit()
    const value = shown(wrapper).element
    await startEditing(wrapper)

    expect(value.isConnected).toBe(true)
    expect(value.style.display).toBe('none')
  })

  test('each keystroke goes to the model while the input keeps focus, so it saves as you type as the bar input does, and an emptied value is null', async () => {
    const { wrapper, model } = mountEdit()
    const input = await startEditing(wrapper)

    await type(input, 'How we fit')
    expect(model.model.value).toBe('How we fit')
    expect(document.activeElement).toBe(input.element)

    await type(input, '')
    expect(model.model.value).toBeNull()
    expect(wrapper.find(EDITOR).exists()).toBe(true)
  })

  test('while editing, the input shows a change made to the model elsewhere, such as in the bar input', async () => {
    const { wrapper, model } = mountEdit()
    const input = await startEditing(wrapper)

    model.model.value = 'Typed in the bar'
    await nextTick()

    expect(input.element.textContent).toBe('Typed in the bar')
  })

  test('Enter ends editing, keeps the typed value in the model and shows it', async () => {
    const { wrapper, model } = mountEdit()
    const input = await startEditing(wrapper)
    await type(input, 'How we fit a kitchen')

    await input.trigger('keydown', { key: 'Enter' })

    expect(model.model.value).toBe('How we fit a kitchen')
    expect(wrapper.find(EDITOR).exists()).toBe(false)
    expect(shown(wrapper).text()).toBe('How we fit a kitchen')
    expect(document.activeElement).toBe(shown(wrapper).element)
  })

  test('Escape stops editing and keeps what was typed, and stops there so it never deselects the component', async () => {
    const { wrapper, model } = mountEdit()
    const outer = vi.fn()
    document.addEventListener('keydown', outer)
    const input = await startEditing(wrapper)
    await type(input, 'Something else')

    await input.trigger('keydown', { key: 'Escape' })
    await flushPromises()

    expect(model.model.value).toBe('Something else')
    expect(wrapper.find(EDITOR).exists()).toBe(false)
    expect(outer).not.toHaveBeenCalled()
    document.removeEventListener('keydown', outer)
  })

  test('while its save has failed the editor is invalid, says Escape leads to Retry and Reset, and Escape keeps what was typed and opens the bar status on Retry', async () => {
    const { wrapper, model, state } = mountEdit('How we build a kitchen', {}, 'error')
    const open = vi.fn(() => true)
    const unregister = registerBarStatus(cwa, { open })
    const input = await startEditing(wrapper)

    expect(input.attributes('aria-invalid')).toBe('true')
    const described = document.getElementById(input.attributes('aria-describedby')!)
    expect(described?.textContent).toBe('Not saved. Press Escape for Retry and Reset.')
    expect(shown(wrapper).attributes('aria-invalid')).toBe('true')

    await type(input, 'Something else')
    await input.trigger('keydown', { key: 'Escape' })
    await flushPromises()

    expect(model.model.value).toBe('Something else')
    expect(open).toHaveBeenCalledExactlyOnceWith('title')
    expect(document.activeElement).not.toBe(shown(wrapper).element)

    state.value = { status: 'saving', waiting: false, slow: false }
    await nextTick()
    expect(shown(wrapper).attributes('aria-invalid')).toBeUndefined()
    expect(shown(wrapper).attributes('aria-describedby')).toBeUndefined()
    unregister()
  })

  test('Escape stays on the editor\'s text when the save has not failed, even with a bar status', async () => {
    const { wrapper } = mountEdit()
    const open = vi.fn(() => true)
    const unregister = registerBarStatus(cwa, { open })
    const input = await startEditing(wrapper)
    expect(input.attributes('aria-invalid')).toBeUndefined()

    await input.trigger('keydown', { key: 'Escape' })
    await flushPromises()

    expect(open).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(shown(wrapper).element)
    unregister()
  })

  test('registers its model and label, so the bar status can name the field and retry or reset it', () => {
    const { model } = mountEdit()
    const editor = findInlineEditor(cwa, { iri: () => '/component/title', field: 'title' })!

    expect(editor.model).toBe(model)
    expect(editor.label).toBe('Title')
  })

  test('with its save failed and no bar on screen, or a bar that cannot open it, Escape stays on the editor\'s text', async () => {
    const { wrapper } = mountEdit('How we build a kitchen', {}, 'error')
    const unregister = registerBarStatus(cwa, { open: () => false })
    let input = await startEditing(wrapper)
    await input.trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(document.activeElement).toBe(shown(wrapper).element)
    unregister()

    input = await startEditing(wrapper)

    await input.trigger('keydown', { key: 'Escape' })
    await flushPromises()

    expect(document.activeElement).toBe(shown(wrapper).element)
  })

  test('Enter that confirms an IME composition does not end editing, and the next Enter does', async () => {
    const { wrapper, model } = mountEdit()
    const input = await startEditing(wrapper)
    await type(input, '台所')

    input.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))
    await flushPromises()
    expect(wrapper.find(EDITOR).exists()).toBe(true)

    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.find(EDITOR).exists()).toBe(false)
    expect(model.model.value).toBe('台所')
  })

  test('an Escape it did not act on, with the text shown and not editing, still reaches the page, so clone mode and the manager hear it', async () => {
    const { wrapper } = mountEdit()
    const outer = vi.fn()
    document.addEventListener('keydown', outer)
    await new Promise(resolve => setTimeout(resolve, 5))

    shown(wrapper).element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    expect(outer).toHaveBeenCalledOnce()
    document.removeEventListener('keydown', outer)
  })

  test('Space on the shown text starts editing, as a button does, without scrolling the page', async () => {
    const { wrapper } = mountEdit()
    const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })

    shown(wrapper).element.dispatchEvent(space)
    await flushPromises()

    expect(space.defaultPrevented).toBe(true)
    expect(wrapper.find(EDITOR).exists()).toBe(true)
  })

  test('leaving the input ends editing and keeps what was typed, an emptied value as null', async () => {
    const { wrapper, model } = mountEdit()
    let input = await startEditing(wrapper)
    await input.trigger('blur')
    expect(model.model.value).toBe('How we build a kitchen')

    input = await startEditing(wrapper)
    await type(input, '')
    await input.trigger('blur')

    expect(model.model.value).toBeNull()
    expect(wrapper.find(EDITOR).exists()).toBe(false)
  })

  test('the editor wraps, aligns and cases its text as the page does, so nothing moves when editing starts: an inline element with no box of its own, undoing the line breaking a browser gives editable text', async () => {
    const { wrapper } = mountEdit()
    const input = await startEditing(wrapper)

    expect(input.element.tagName).toBe(shown(wrapper).element.tagName)
    expect(input.classes()).toEqual(expect.arrayContaining(['cwa:[line-break:inherit]', 'cwa:[overflow-wrap:inherit]', 'cwa:[white-space-collapse:preserve]']))
    expect(input.classes().filter(name => /^cwa:(?:w-|min-w|p-|m-|block|inline|text-)/.test(name))).toEqual([])
  })

  test('a browser without plaintext-only edits it as ordinary editable text, and formatting is refused', async () => {
    const editable = vi.spyOn(HTMLElement.prototype, 'isContentEditable', 'get').mockReturnValue(false)
    const { wrapper } = mountEdit()
    const input = await startEditing(wrapper)
    editable.mockRestore()

    expect(input.attributes('contenteditable')).toBe('true')
    expect(beforeInput(input.element, 'formatBold').defaultPrevented).toBe(true)
    expect(beforeInput(input.element, 'insertText', { data: 'a' }).defaultPrevented).toBe(false)
  })

  test('typing never replaces the text node the browser is editing, so undo and the caret survive', async () => {
    const { wrapper, model } = mountEdit()
    const input = await startEditing(wrapper)
    const node = input.element.firstChild as Text
    node.data = 'How we build a  kitchen '
    placeCaret(input.element, 3)
    await input.trigger('input')
    await nextTick()

    expect(model.model.value).toBe('How we build a  kitchen ')
    expect(input.element.firstChild).toBe(node)
    expect(window.getSelection()!.getRangeAt(0).startOffset).toBe(3)
  })

  test('a change made elsewhere keeps the caret where it was, or at the end of a shorter text', async () => {
    const { wrapper, model } = mountEdit()
    const input = await startEditing(wrapper)
    placeCaret(input.element, 6)

    model.model.value = 'How we fit a kitchen'
    await nextTick()
    expect(textBefore(input.element, window.getSelection()!.getRangeAt(0))).toBe('How we')

    model.model.value = 'How'
    await nextTick()
    expect(textBefore(input.element, window.getSelection()!.getRangeAt(0))).toBe('How')
  })

  test('a change made elsewhere waits for an IME composition to end', async () => {
    const { wrapper, model } = mountEdit()
    const input = await startEditing(wrapper)
    await input.trigger('compositionstart')
    model.model.value = 'Theirs'
    await nextTick()
    expect(input.element.textContent).toBe('How we build a kitchen')

    await input.trigger('compositionend')
    expect(input.element.textContent).toBe('Theirs')
  })

  test('an empty field shows its placeholder as generated content while editing, so it is never text that could be saved', async () => {
    const { wrapper, model } = mountEdit(null, { placeholder: 'Add a title' })
    const input = await startEditing(wrapper)
    expect(input.element.textContent).toBe('')
    expect(input.attributes()).toMatchObject({ 'data-placeholder': 'Add a title', 'aria-placeholder': 'Add a title' })

    input.element.innerHTML = '<br>'
    await input.trigger('input')
    expect(model.model.value).toBeNull()

    await type(input, 'A')
    expect(input.attributes('data-placeholder')).toBeUndefined()
  })

  test.each([
    ['insertFromPaste', { text: 'two\r\nlines\nhere' }, 'two lines here'],
    ['insertFromDrop', { text: 'two\nlines' }, 'two lines'],
    ['insertFromPaste', { text: 'bold' }, 'bold'],
    ['insertText', { data: 'two\nlines' }, 'two lines'],
  ])('%s of %o goes in as plain text on one line', async (inputType, init, inserted) => {
    const { wrapper } = mountEdit()
    const input = await startEditing(wrapper)
    const execCommand = stubExecCommand()

    expect(beforeInput(input.element, inputType, init).defaultPrevented).toBe(true)
    expect(execCommand).toHaveBeenCalledExactlyOnceWith('insertText', false, inserted)
  })

  test('a line break that still gets into the editor, or is in the stored value, is a space', async () => {
    const { wrapper, model } = mountEdit('Stored\non two lines')
    const input = await startEditing(wrapper)
    expect(input.element.textContent).toBe('Stored on two lines')
    expect(model.model.value).toBe('Stored\non two lines')

    await type(input, 'Typed\non two lines')
    expect(model.model.value).toBe('Typed on two lines')
  })

  test('a phone keyboard\'s Enter, which only arrives as a new paragraph, ends editing, but not during an IME composition', async () => {
    const { wrapper } = mountEdit()
    const input = await startEditing(wrapper)

    expect(beforeInput(input.element, 'insertParagraph', { isComposing: true }).defaultPrevented).toBe(true)
    await flushPromises()
    expect(wrapper.find(EDITOR).exists()).toBe(true)

    expect(beforeInput(input.element, 'insertParagraph').defaultPrevented).toBe(true)
    await flushPromises()
    expect(wrapper.find(EDITOR).exists()).toBe(false)
    expect(document.activeElement).toBe(shown(wrapper).element)
  })

  test('Safari\'s Enter that confirms an IME composition, sent after the composition ended, does not end editing', async () => {
    const { wrapper } = mountEdit()
    const input = await startEditing(wrapper)
    await input.trigger('keydown', { key: 'Enter', keyCode: 229 })

    expect(wrapper.find(EDITOR).exists()).toBe(true)
  })

  test.each(['copy', 'cut', 'dragstart'])('%s takes the text as it is stored, not as an uppercase heading shows it', async (name) => {
    const { wrapper } = mountEdit()
    const input = await startEditing(wrapper)
    const execCommand = stubExecCommand()
    const setData = vi.fn()
    placeCaret(input.element, 0, 6)
    const event = new Event(name, { bubbles: true, cancelable: true })
    Object.assign(event, name === 'dragstart' ? { dataTransfer: { setData } } : { clipboardData: { setData } })
    input.element.dispatchEvent(event)

    expect(setData).toHaveBeenCalledExactlyOnceWith('text/plain', 'How we')
    expect(event.defaultPrevented).toBe(name !== 'dragstart')
    expect(execCommand.mock.calls).toEqual(name === 'cut' ? [['delete']] : [])
  })

  test('reports focus to presence from its root', async () => {
    const { wrapper, focusin } = mountEdit()
    await startEditing(wrapper)

    expect(focusin).toHaveBeenCalled()
  })

  test('the bar\'s Edit on page finds it, opens it with the caret at the end, and Escape goes back to the button keeping what was typed', async () => {
    const { wrapper, model } = mountEdit()
    const button = document.createElement('button')
    document.body.append(button)
    const editor = findInlineEditor(cwa, { iri: () => '/component/title', field: 'title' })!

    openInlineEditor(editor, button)
    await flushPromises()
    const input = editorOf(wrapper)
    expect(document.activeElement).toBe(input.element)
    const caret = window.getSelection()!.getRangeAt(0)
    expect(caret.collapsed).toBe(true)
    expect(textBefore(input.element, caret)).toBe('How we build a kitchen')
    await type(input, 'Typed then abandoned')

    await input.trigger('keydown', { key: 'Escape' })
    input.element.dispatchEvent(new FocusEvent('blur'))
    await nextTick()
    expect(document.activeElement).toBe(button)
    expect(model.model.value).toBe('Typed then abandoned')
  })

  test('while its component is being published the text being edited on the page takes no typing, says so to a screen reader, and is editable again after', async () => {
    const busy = ref<'publishing' | false>('publishing')
    const { model } = fieldModel('Mine')
    model.busy = busy
    const wrapper = mount(InlineEdit, { props: { model, label: 'Title' }, attachTo: document.body })
    const editor = await startEditing(wrapper)

    expect(editor.attributes('aria-readonly')).toBe('true')
    const described = (editor.attributes('aria-describedby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent).join(' ')
    expect(described).toContain('Publishing…')
    const event = new InputEvent('beforeinput', { inputType: 'insertText', data: 'x', cancelable: true })
    editor.element.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)

    busy.value = false
    await nextTick()
    expect(editor.attributes('aria-readonly')).toBeUndefined()
    expect(editor.attributes('aria-describedby')).toBeUndefined()
    await type(editor, 'Typed after publishing')
    expect(model.model.value).toBe('Typed after publishing')
  })

  test('while a remote change is held the text being edited on the page is read-only: it says so and takes no typing, pasting or dropping, and is editable again once a choice is made', async () => {
    const remote = ref<RemoteFieldChange<string> | undefined>({ name: 'Alex', value: 'Theirs', accept: vi.fn(), keep: vi.fn() } as unknown as RemoteFieldChange<string>)
    const { model } = fieldModel('Mine')
    model.remoteChange = computed(() => remote.value)
    const wrapper = mount(InlineEdit, { props: { model, label: 'Title' }, attachTo: document.body })
    const editor = await startEditing(wrapper)

    expect(editor.attributes('aria-readonly')).toBe('true')
    for (const inputType of ['insertText', 'insertFromPaste', 'insertFromDrop', 'deleteContentBackward']) {
      const event = new InputEvent('beforeinput', { inputType, data: 'x', cancelable: true })
      editor.element.dispatchEvent(event)
      expect(event.defaultPrevented, inputType).toBe(true)
    }
    await type(editor, 'Typed over the conflict')
    expect(model.model.value).toBe('Mine')

    remote.value = undefined
    await nextTick()
    expect(editor.attributes('aria-readonly')).toBeUndefined()
    const typing = new InputEvent('beforeinput', { inputType: 'insertText', data: 'x', cancelable: true })
    editor.element.dispatchEvent(typing)
    expect(typing.defaultPrevented).toBe(false)
    await type(editor, 'Typed after choosing')
    expect(model.model.value).toBe('Typed after choosing')
  })

  test('while a remote change is held, the text being edited on the page is visibly read-only: it stops being editable, keeps the focus so the choice can still be made, and is editable again, still focused, once a choice is made', async () => {
    const remote = ref<RemoteFieldChange<string> | undefined>()
    const { model } = fieldModel('Mine')
    model.remoteChange = computed(() => remote.value)
    const wrapper = mount(InlineEdit, { props: { model, label: 'Title' }, attachTo: document.body })
    const editor = await startEditing(wrapper)
    editor.element.focus()
    expect(editor.attributes('contenteditable')).toBe('plaintext-only')

    remote.value = { name: 'Alex', value: 'Theirs', accept: vi.fn(), keep: vi.fn() } as unknown as RemoteFieldChange<string>
    await nextTick()
    expect(editor.attributes('contenteditable')).toBe('false')
    expect(editor.attributes('aria-readonly')).toBe('true')
    expect(document.activeElement).toBe(editor.element)
    expect(wrapper.find(EDITOR).exists()).toBe(true)

    remote.value = undefined
    await nextTick()
    expect(editor.attributes('contenteditable')).toBe('plaintext-only')
    expect(document.activeElement).toBe(editor.element)
    await type(editor, 'Typed after choosing')
    expect(model.model.value).toBe('Typed after choosing')
  })

  test('an edit started while a remote change is held stays read-only until a choice is made', async () => {
    const remote = ref<RemoteFieldChange<string> | undefined>({ name: 'Alex', value: 'Theirs', accept: vi.fn(), keep: vi.fn() } as unknown as RemoteFieldChange<string>)
    const { model } = fieldModel('Mine')
    model.remoteChange = computed(() => remote.value)
    const wrapper = mount(InlineEdit, { props: { model, label: 'Title' }, attachTo: document.body })
    const editor = await startEditing(wrapper)
    expect(editor.attributes('contenteditable')).toBe('false')

    remote.value = undefined
    await flushPromises()
    expect(editor.attributes('contenteditable')).toBe('plaintext-only')
  })

  test('a browser without plaintext-only edits as ordinary editable text again once a held remote change is answered', async () => {
    const remote = ref<RemoteFieldChange<string> | undefined>()
    const { model } = fieldModel('Mine')
    model.remoteChange = computed(() => remote.value)
    const wrapper = mount(InlineEdit, { props: { model, label: 'Title' }, attachTo: document.body })
    const editor = await startEditing(wrapper)
    remote.value = { name: 'Alex', value: 'Theirs', accept: vi.fn(), keep: vi.fn() } as unknown as RemoteFieldChange<string>
    await flushPromises()
    expect(editor.attributes('contenteditable')).toBe('false')

    const editable = vi.spyOn(HTMLElement.prototype, 'isContentEditable', 'get').mockReturnValue(false)
    remote.value = undefined
    await flushPromises()
    editable.mockRestore()
    expect(editor.attributes('contenteditable')).toBe('true')
  })

  test('shows a held remote change with Use theirs and Keep mine', () => {
    const remote = { name: 'Alex', value: 'Theirs', accept: vi.fn(), keep: vi.fn() } as unknown as RemoteFieldChange<string>
    const wrapper = mount(InlineEdit, { props: { model: fieldModel('Mine', remote).model, label: 'Title' }, attachTo: document.body })

    expect(wrapper.get('[data-testid="remote-change"]').text()).toContain('Alex changed this')
  })

  test('the value draws the kit focus ring for the keyboard, and while it is edited the caret alone shows the focus, since an outline would step around each line of a wrapped title', async () => {
    const { wrapper } = mountEdit()
    expect(drawsFocusRing(shown(wrapper).classes())).toBe(true)

    await shown(wrapper).trigger('click')
    const classes = wrapper.get(EDITOR).classes()
    expect(classes).toContain('cwa:outline-none')
    expect(classes.filter(name => name.includes('focus'))).toEqual([])
  })

  test('has no axe violations shown or editing', async () => {
    const { wrapper } = mountEdit()
    expect(await axe(document.body)).toHaveNoViolations()
    await startEditing(wrapper)

    expect(await axe(document.body)).toHaveNoViolations()
  })
})
