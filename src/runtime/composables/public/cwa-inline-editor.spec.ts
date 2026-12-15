// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { defineComponent, h, nextTick, ref, shallowRef } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { useCwaInlineEditor } from './cwa-inline-editor'
import { modelFieldLabel } from '#cwa/resources/model-editors'
import type { ResourceModelField } from '#cwa/resources/model-editors'
import { axe } from '../../../../test/utils/axe'

const cwa = await vi.hoisted(async () => ({
  services: new (await import('#cwa/cwa-services')).CwaServices(),
  resources: {
    isIriPublishableEquivalent: () => false,
    getResource: (iri: string) => ({ value: { '/component/body': { data: { '@type': 'HtmlContent' } }, '/component/plain': { data: { '@type': 'Plain' } } }[iri] }),
  },
}))
vi.mock('#cwa/composables/public/cwa', () => ({ useCwa: () => cwa }))
vi.mock('#build/cwa-config', () => ({ resourcesConfig: { HtmlContent: { name: 'Body Text' } } }))

enableAutoUnmount(afterEach)

function model(iri = '/component/body'): ResourceModelField<string> {
  return { model: ref('<p>Hi</p>'), remoteChange: ref(undefined), editorKey: { iri: () => iri, field: 'html' } }
}

function editable(attrs: Record<string, string> = {}) {
  const el = document.createElement('div')
  el.setAttribute('contenteditable', 'true')
  Object.entries(attrs).forEach(([name, value]) => el.setAttribute(name, value))
  document.body.append(el)
  return el
}

function mountEditor(element: { value: HTMLElement | undefined }, ops: { label?: string, enabled?: () => boolean } = {}, field = model()) {
  return mount(defineComponent({
    setup() {
      useCwaInlineEditor(field, () => element.value, ops)
      return () => h('div')
    },
  }))
}

async function settle() {
  await vi.dynamicImportSettled()
  await nextTick()
}

describe('useCwaInlineEditor naming (#461)', () => {
  test('labels its model, so a save that fails once the bar no longer shows it is named by its label', () => {
    const field = model()
    mountEditor(shallowRef(editable()), { label: 'Content' }, field)

    expect(modelFieldLabel(field.editorKey!)).toBe('Content')
  })

  test('names an editable editor for its field and component, as a multi-line textbox', async () => {
    const element = shallowRef<HTMLElement | undefined>(editable())
    mountEditor(element, { label: 'Content' })
    await settle()

    expect(element.value!.getAttribute('aria-label')).toBe('Content, Body Text')
    expect(element.value!.getAttribute('role')).toBe('textbox')
    expect(element.value!.getAttribute('aria-multiline')).toBe('true')
  })

  test('a rebuilt editor is named and the old element is left as it was', async () => {
    const first = editable()
    const element = shallowRef<HTMLElement | undefined>(first)
    mountEditor(element, { label: 'Content' })
    await settle()

    const second = editable()
    element.value = second
    await settle()

    expect(second.getAttribute('aria-label')).toBe('Content, Body Text')
    expect(first.hasAttribute('aria-label')).toBe(false)
    expect(first.hasAttribute('role')).toBe(false)
    expect(first.hasAttribute('aria-multiline')).toBe(false)
  })

  test('while disabled, read-only, or once unmounted it adds nothing', async () => {
    const enabled = ref(false)
    const element = shallowRef<HTMLElement | undefined>(editable())
    const wrapper = mountEditor(element, { label: 'Content', enabled: () => enabled.value })
    await settle()
    expect(element.value!.hasAttribute('aria-label')).toBe(false)

    enabled.value = true
    await settle()
    expect(element.value!.getAttribute('aria-label')).toBe('Content, Body Text')

    enabled.value = false
    await settle()
    expect(element.value!.hasAttribute('aria-label')).toBe(false)
    expect(element.value!.hasAttribute('role')).toBe(false)

    enabled.value = true
    await settle()
    wrapper.unmount()
    expect(element.value!.hasAttribute('aria-label')).toBe(false)

    const readOnly = shallowRef<HTMLElement | undefined>(editable({ contenteditable: 'false' }))
    mountEditor(readOnly, { label: 'Content' })
    await settle()
    expect(readOnly.value!.hasAttribute('aria-label')).toBe(false)
  })

  test('an editor the app already named, or given no label, keeps what it has; an unknown component is named by its field', async () => {
    const named = shallowRef<HTMLElement | undefined>(editable({ 'aria-label': 'Article body' }))
    mountEditor(named, { label: 'Content' })
    const unlabelled = shallowRef<HTMLElement | undefined>(editable())
    mountEditor(unlabelled)
    const unknown = shallowRef<HTMLElement | undefined>(editable())
    mountEditor(unknown, { label: 'Content' }, model('/component/other'))
    await settle()

    expect(named.value!.getAttribute('aria-label')).toBe('Article body')
    expect(named.value!.hasAttribute('role')).toBe(false)
    expect(unlabelled.value!.hasAttribute('aria-label')).toBe(false)
    expect(unknown.value!.getAttribute('aria-label')).toBe('Content')
  })

  test('a component with no configured name is named by its type, and a role the editor already has is kept', async () => {
    const plain = shallowRef<HTMLElement | undefined>(editable({ 'role': 'region', 'aria-multiline': 'false' }))
    mountEditor(plain, { label: 'Content' }, model('/component/plain'))
    await settle()

    expect(plain.value!.getAttribute('aria-label')).toBe('Content, Plain')
    expect(plain.value!.getAttribute('role')).toBe('region')
    expect(plain.value!.getAttribute('aria-multiline')).toBe('false')
  })
})

describe('useCwaInlineEditor read-only textbox (#668)', () => {
  async function observed() {
    await new Promise(resolve => setTimeout(resolve))
    await settle()
  }

  test('a read-only editor that calls itself a textbox, as TipTap always does, is named for its field and marked read-only', async () => {
    const element = shallowRef<HTMLElement | undefined>(editable({ contenteditable: 'false', role: 'textbox' }))
    mountEditor(element, { label: 'Content' })
    await settle()

    expect(element.value!.getAttribute('aria-label')).toBe('Content, Body Text')
    expect(element.value!.getAttribute('aria-readonly')).toBe('true')
    expect(element.value!.getAttribute('role')).toBe('textbox')
    expect(element.value!.hasAttribute('aria-multiline')).toBe(false)
    expect(await axe(element.value!)).toHaveNoViolations()
  })

  test('a disabled editor that calls itself a textbox is named and marked read-only, and enabling it drops only the read-only mark', async () => {
    const enabled = ref(false)
    const element = shallowRef<HTMLElement | undefined>(editable({ role: 'textbox' }))
    mountEditor(element, { label: 'Content', enabled: () => enabled.value })
    await settle()
    expect(element.value!.getAttribute('aria-label')).toBe('Content, Body Text')
    expect(element.value!.getAttribute('aria-readonly')).toBe('true')

    enabled.value = true
    await settle()
    expect(element.value!.getAttribute('aria-label')).toBe('Content, Body Text')
    expect(element.value!.hasAttribute('aria-readonly')).toBe(false)
    expect(element.value!.getAttribute('aria-multiline')).toBe('true')
  })

  test('follows the editor turning editable and back, which changes no reactive state', async () => {
    const el = editable({ contenteditable: 'false', role: 'textbox' })
    mountEditor(shallowRef(el), { label: 'Content' })
    await settle()

    el.setAttribute('contenteditable', 'true')
    await observed()
    expect(el.hasAttribute('aria-readonly')).toBe(false)
    expect(el.getAttribute('aria-multiline')).toBe('true')
    expect(el.getAttribute('aria-label')).toBe('Content, Body Text')

    el.setAttribute('contenteditable', 'false')
    await observed()
    expect(el.getAttribute('aria-readonly')).toBe('true')
    expect(el.hasAttribute('aria-multiline')).toBe(false)
    expect(el.getAttribute('aria-label')).toBe('Content, Body Text')
    expect(el.getAttribute('role')).toBe('textbox')
  })

  test('an editor it made a textbox stops being one once it is read-only, so nothing unnamed or editable is left', async () => {
    const el = editable()
    mountEditor(shallowRef(el), { label: 'Content' })
    await settle()
    expect(el.getAttribute('role')).toBe('textbox')

    el.setAttribute('contenteditable', 'false')
    await observed()

    expect(el.hasAttribute('role')).toBe(false)
    expect(el.hasAttribute('aria-label')).toBe(false)
    expect(el.hasAttribute('aria-multiline')).toBe(false)
    expect(el.hasAttribute('aria-readonly')).toBe(false)
  })

  test('an editor whose element is created later is named once it exists', async () => {
    const element = shallowRef<HTMLElement | undefined>()
    mountEditor(element, { label: 'Content' })
    await settle()

    element.value = editable({ contenteditable: 'false', role: 'textbox' })
    await settle()

    expect(element.value.getAttribute('aria-label')).toBe('Content, Body Text')
    expect(element.value.getAttribute('aria-readonly')).toBe('true')
  })

  test('unmounting removes only what it added, and stops following the editor', async () => {
    const el = editable({ contenteditable: 'false', role: 'textbox' })
    const wrapper = mountEditor(shallowRef(el), { label: 'Content' })
    await settle()
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')

    wrapper.unmount()
    expect(disconnect).toHaveBeenCalled()
    expect(el.getAttribute('role')).toBe('textbox')
    expect(el.hasAttribute('aria-label')).toBe(false)
    expect(el.hasAttribute('aria-readonly')).toBe(false)

    el.setAttribute('contenteditable', 'true')
    await observed()
    expect(el.hasAttribute('aria-label')).toBe(false)
  })

  test('a read-only textbox the app already named, or that already says it is read-only, keeps what it has', async () => {
    const named = shallowRef<HTMLElement | undefined>(editable({ 'contenteditable': 'false', 'role': 'textbox', 'aria-labelledby': 'heading' }))
    mountEditor(named, { label: 'Content' })
    const marked = shallowRef<HTMLElement | undefined>(editable({ 'contenteditable': 'false', 'role': 'textbox', 'aria-readonly': 'false' }))
    mountEditor(marked, { label: 'Content' })
    await settle()

    expect(named.value!.hasAttribute('aria-label')).toBe(false)
    expect(named.value!.hasAttribute('aria-readonly')).toBe(false)
    expect(marked.value!.getAttribute('aria-label')).toBe('Content, Body Text')
    expect(marked.value!.getAttribute('aria-readonly')).toBe('false')
  })
})
