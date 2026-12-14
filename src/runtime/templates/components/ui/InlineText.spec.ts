// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, reactive, ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import type { ResourceModelField } from '#cwa/resources/model-editors'

const cwa = vi.hoisted(() => ({ admin: { isEditing: false } }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => cwa }))

const editorLoad = vi.hoisted(() => ({ release: undefined as undefined | (() => void), calls: 0, hold: false, fail: false }))
function editorModule() {
  editorLoad.calls++
  if (editorLoad.fail) {
    return Promise.reject(new Error('offline'))
  }
  return new Promise<void>((resolve) => {
    editorLoad.hold ? (editorLoad.release = resolve) : resolve()
  }).then(() => ({
    default: defineComponent({
      name: 'InlineEditStub',
      props: ['model', 'label', 'placeholder', 'tag'],
      setup: props => () => h('span', { 'data-testid': 'editor', 'data-label': props.label, 'data-placeholder': props.placeholder, 'data-tag': props.tag }, props.model.model.value),
    }),
  }))
}

enableAutoUnmount(afterEach)

function fieldModel(text: string | null): ResourceModelField<string> {
  return { model: ref(text), remoteChange: computed(() => undefined) }
}

async function freshModules() {
  vi.resetModules()
  vi.doMock('#cwa/templates/components/core/ui/InlineEdit.vue', editorModule)
  const { default: InlineText } = await import('./InlineText.vue')
  const loader = await import('#cwa/templates/components/core/ui/inline-editor-loader')
  return { InlineText, loader }
}

function renders(InlineText: object, model: ResourceModelField<string>, slots: Record<string, () => unknown> = {}) {
  const seen: string[] = []
  const Host = defineComponent({
    setup: () => () => h('h1', [h(InlineText as never, { model, label: 'Title', placeholder: 'Add a title', tag: 'span' }, slots)]),
  })
  const wrapper = mount(Host)
  const heading = wrapper.element as HTMLElement
  new MutationObserver(() => seen.push(heading.textContent ?? '')).observe(heading, { childList: true, subtree: true, characterData: true })
  return { wrapper, seen, html: () => wrapper.html().replace(/<!--.*?-->/g, '') }
}

describe('CwaUiInlineText (#713)', () => {
  beforeEach(() => {
    cwa.admin = reactive({ isEditing: false })
    editorLoad.calls = 0
    editorLoad.hold = false
    editorLoad.fail = false
    editorLoad.release = undefined
  })

  test('outside edit mode it is the plain text, with no element of its own, and loads no editor', async () => {
    const { InlineText } = await freshModules()
    const { html } = renders(InlineText, fieldModel('How we build'))
    await flushPromises()

    expect(html()).toBe('<h1>How we build</h1>')
    expect(editorLoad.calls).toBe(0)
  })

  test('its default slot replaces the plain text, for a fallback such as "No Title"', async () => {
    const { InlineText } = await freshModules()
    const { html } = renders(InlineText, fieldModel(null), { default: () => 'No Title' })

    expect(html()).toBe('<h1>No Title</h1>')
  })

  test('entering edit mode before the editor has loaded keeps the text on screen in every render, then shows the editor in its place', async () => {
    editorLoad.hold = true
    const { InlineText } = await freshModules()
    const { html, seen } = renders(InlineText, fieldModel('How we build'))

    cwa.admin.isEditing = true
    await flushPromises()
    expect(html()).toBe('<h1>How we build</h1>')
    expect(editorLoad.calls).toBe(1)

    editorLoad.release!()
    await flushPromises()
    expect(html()).toBe('<h1><span data-testid="editor" data-label="Title" data-placeholder="Add a title" data-tag="span">How we build</span></h1>')
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every(text => text === 'How we build')).toBe(true)
  })

  test('once the editor has loaded (as the admin header does in the background), entering edit mode shows it in the very next render, never an empty one', async () => {
    const { InlineText, loader } = await freshModules()
    await loader.loadInlineEditor()
    const { html, seen } = renders(InlineText, fieldModel('How we build'))

    cwa.admin.isEditing = true
    await nextTick()

    expect(html()).toContain('data-testid="editor"')
    await flushPromises()
    expect(seen).toEqual(['How we build'])
    expect(editorLoad.calls).toBe(1)
  })

  test('leaving edit mode shows the plain text again at once', async () => {
    const { InlineText, loader } = await freshModules()
    await loader.loadInlineEditor()
    cwa.admin.isEditing = true
    const { html } = renders(InlineText, fieldModel('How we build'))
    await nextTick()

    cwa.admin.isEditing = false
    await nextTick()

    expect(html()).toBe('<h1>How we build</h1>')
  })

  test('the editor is loaded once for every instance on the page', async () => {
    const { InlineText } = await freshModules()
    renders(InlineText, fieldModel('One'))
    renders(InlineText, fieldModel('Two'))
    cwa.admin.isEditing = true
    await flushPromises()

    expect(editorLoad.calls).toBe(1)
  })

  test('in edit mode it renders the internal InlineEdit, never the deprecated CwaUiInlineEdit that warns', async () => {
    vi.resetModules()
    vi.doMock('#cwa/templates/components/core/ui/InlineEdit.vue', editorModule)
    vi.doMock('#cwa/templates/components/ui/InlineEdit.vue', () => ({ default: defineComponent({ props: ['model'], setup: () => () => h('span', { 'data-testid': 'deprecated-editor' }) }) }))
    const { default: InlineText } = await import('./InlineText.vue')
    const { html } = renders(InlineText, fieldModel('How we build'))

    cwa.admin.isEditing = true
    await flushPromises()

    expect(html()).toContain('data-testid="editor"')
    expect(html()).not.toContain('deprecated-editor')
    vi.doUnmock('#cwa/templates/components/ui/InlineEdit.vue')
  })

  test('a failed load leaves the text on screen, reports nothing, and is tried again next time', async () => {
    editorLoad.fail = true
    const { InlineText, loader } = await freshModules()
    const { html } = renders(InlineText, fieldModel('How we build'))
    cwa.admin.isEditing = true
    await flushPromises()
    expect(html()).toBe('<h1>How we build</h1>')

    editorLoad.fail = false
    vi.doMock('#cwa/templates/components/core/ui/InlineEdit.vue', editorModule)
    await loader.loadInlineEditor()
    await flushPromises()
    expect(html()).toContain('data-testid="editor"')
  })
})
