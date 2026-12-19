// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, ref, useTemplateRef } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { registerInlineEditor } from '#cwa/admin/editing/inline-editors'
import { onPhone, stubVisualViewport } from '../../../../test/utils/sheet-media'
import InlineHandoff from '../../templates/components/ui/InlineHandoff.vue'
import MultiSelect from '../../templates/components/ui/MultiSelect.vue'
import ResourceSearch from '../../templates/components/ui/ResourceSearch.vue'
import Select from '../../templates/components/ui/Select.vue'
import ManagerPanel from '../../templates/components/main/admin/resource-manager/_parts/ManagerPanel.vue'
import { useKeyboardScroller } from './keyboard-scroller'

const cwa = await vi.hoisted(async () => ({
  services: new (await import('#cwa/cwa-services')).CwaServices(),
  resources: { isIriPublishableEquivalent: () => false },
  admin: { resourceStackManager: { currentIri: { value: '/component/html' } } },
  fetch: () => ({ response: Promise.resolve({ _data: { 'hydra:member': [], 'member': [], 'totalItems': 0 } }) }),
}))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => cwa }))
vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => vi.fn(async () => true) }))

const options = [{ label: 'Wide', value: 'wide' }, { label: 'Dark', value: 'dark' }]
let hidden: () => boolean
let text: HTMLElement
let passed: (Element | null)[]
let unmount: (() => void) | undefined

function bar(control: () => unknown) {
  const Bar = defineComponent({
    setup() {
      const root = useTemplateRef<HTMLElement>('root')
      const scroller = useKeyboardScroller(() => root.value, () => null, () => true, () => false)
      hidden = () => scroller.hidden.value
      return () => h('div', { ref: 'root' }, [h('input', { 'type': 'text', 'data-testid': 'typing' }), control() as ReturnType<typeof h>])
    },
  })
  const wrapper = mount(Bar, { attachTo: document.body, global: { stubs: { transition: false } } })
  unmount = () => wrapper.unmount()
  wrapper.get<HTMLElement>('[data-testid="typing"]').element.focus()
  viewport.resize({ height: 460 })
  document.addEventListener('focusin', record)
  document.addEventListener('focusout', record)
  return wrapper
}

function record(event: FocusEvent) {
  event.type === 'focusin' ? passed.push(event.target as Element) : event.relatedTarget || passed.push(null)
}

function press(element: HTMLElement) {
  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
  const pointer = { bubbles: true, cancelable: true, button: 0, pointerType: 'touch' }
  element.dispatchEvent(new PointerEvent('pointerdown', pointer))
  element.dispatchEvent(new PointerEvent('pointerup', pointer))
  element.dispatchEvent(down)
  down.defaultPrevented || (document.activeElement as HTMLElement).blur()
  element.click()
}

let viewport: ReturnType<typeof stubVisualViewport>

async function settle() {
  await flushPromises()
  await vi.advanceTimersByTimeAsync(400)
}

describe('on a phone, typing in a field of the bar and then pressing a control that moves you on', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    passed = []
    onPhone()
    vi.stubGlobal('innerHeight', 800)
    vi.stubGlobal('scrollBy', vi.fn())
    viewport = stubVisualViewport({ height: 800 })
    text = document.body.appendChild(document.createElement('h1'))
    text.contentEditable = 'true'
  })

  afterEach(() => {
    document.removeEventListener('focusin', record)
    document.removeEventListener('focusout', record)
    unmount?.()
    document.body.replaceChildren()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  describe('to other text keeps the keyboard up, as the focus goes straight there', () => {
    test('a button in a manager panel, as Apply in a link form, which focuses the page text', async () => {
      const Contents = defineComponent(() => () => h('button', { 'data-testid': 'apply', 'onClick': () => text.focus() }))
      const wrapper = bar(() => h(ManagerPanel, { panel: { title: () => 'Link', props: () => ({}), component: Contents, close: vi.fn() } as never, entry: () => undefined }))
      press(wrapper.get<HTMLElement>('[data-testid="apply"]').element)
      await settle()
      expect(passed).toEqual([text])
      expect(hidden()).toBe(false)
    })

    test('a panel\'s Back, which focuses the page text a moment later', async () => {
      const close = () => void nextTick(() => text.focus())
      const wrapper = bar(() => h(ManagerPanel, { panel: { title: () => 'Link', props: () => ({}), component: defineComponent(() => () => h('p')), close } as never, entry: () => undefined }))
      press(wrapper.get<HTMLElement>('[data-testid="manager-panel-back"]').element)
      await settle()
      expect(passed).toEqual([text])
    })

    test('Edit on page', async () => {
      const unregister = registerInlineEditor(cwa, { key: { iri: () => '/component/html', field: 'html' }, element: () => text, enabled: () => true, focus: () => text.focus() })
      const model = { model: ref('<p>Hi</p>'), remoteChange: computed(() => undefined), editorKey: { iri: () => '/component/html', field: 'html' } }
      const wrapper = bar(() => h(InlineHandoff, { label: 'Text', model }))
      press(wrapper.get<HTMLElement>('[data-testid="inline-handoff-edit"]').element)
      await settle()
      unregister()
      expect(passed).toEqual([text])
    })

    test('the arrow of a multi-select, whose sheet has a search', async () => {
      const wrapper = bar(() => h(MultiSelect, { label: 'Style', options, modelValue: [] }))
      press(wrapper.get<HTMLElement>('[data-testid="multi-toggle"]').element)
      await settle()
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Search Style')
      expect(passed.filter(element => !(element instanceof HTMLInputElement))).toEqual([])
    })

    test('the arrow of a resource search', async () => {
      const wrapper = bar(() => h(ResourceSearch, { label: 'Page', endpoint: '/_/pages', modelValue: null } as never))
      press(wrapper.get<HTMLElement>('[data-testid="search-toggle"]').element)
      await settle()
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Search Page')
      expect(passed.filter(element => !(element instanceof HTMLInputElement))).toEqual([])
    })
  })

  describe('to something with nothing to type puts the keyboard away once', () => {
    test('a plain select opens its list', async () => {
      const wrapper = bar(() => h(Select, { label: 'Layout', options, modelValue: 'wide' }))
      press(wrapper.get<HTMLElement>('[role="combobox"]').element)
      await settle()
      expect(document.activeElement?.closest('[role="dialog"]')).not.toBeNull()
      expect(document.activeElement).not.toBeInstanceOf(HTMLInputElement)
      expect(passed.filter(element => element instanceof HTMLInputElement)).toEqual([])
    })

    test('a panel\'s button that leaves the focus alone, so the field gives it up after the press', async () => {
      const acted = vi.fn(() => document.activeElement?.getAttribute('data-testid'))
      const wrapper = bar(() => h(ManagerPanel, { panel: { title: () => 'Link', props: () => ({}), component: defineComponent(() => () => h('button', { 'data-testid': 'new-tab', 'onClick': acted })), close: vi.fn() } as never, entry: () => undefined }))
      press(wrapper.get<HTMLElement>('[data-testid="new-tab"]').element)
      expect(acted).toHaveReturnedWith('typing')
      await settle()
      expect(document.activeElement).toBe(document.body)
    })
  })
})
