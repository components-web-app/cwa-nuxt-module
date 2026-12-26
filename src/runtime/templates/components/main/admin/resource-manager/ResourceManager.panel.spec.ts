// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, reactive, ref, shallowRef, watch } from 'vue'
import type { Component, Ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { CwaServices } from '#cwa/cwa-services'
import { useCwaManagerPanel, useCwaManagerPanelView } from '#cwa/composables/cwa-manager-panel'
import { useCwaResourceManagerTab } from '#cwa/composables/cwa-resource-manager-tab'
import ManagerTab from '#cwa/templates/components/ui/ManagerTab.vue'
import Button from '#cwa/templates/components/ui/Button.vue'
import { axe } from '../../../../../../../test/utils/axe'
import ResourceManager from './ResourceManager.vue'
import { fakeAdmin } from '../../../../../../../test/utils/fake-admin'

const resolver = vi.hoisted(() => ({ meta: null as any }))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/data-resolver', () => ({
  useDataResolver: vi.fn((meta: any) => {
    resolver.meta = meta
  }),
}))
vi.mock('#app/nuxt', async importOriginal => ({
  ...await importOriginal<typeof import('#app/nuxt')>(),
  useNuxtApp: () => ({ vueApp: {} }),
}))

const state = vi.hoisted(() => ({ cwa: null as any }))
mockNuxtImport('useCwa', () => () => state.cwa)
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => state.cwa }))

enableAutoUnmount(afterEach)

const drafts: Record<string, string> = { '/component/1': '/component/1-draft', '/component/1-draft': '/component/1' }

const CountingTab = defineComponent({
  setup() {
    const count = ref(0)
    return () => h(ManagerTab, () => [h('button', { 'type': 'button', 'data-testid': 'tab-control', 'onClick': () => count.value++ }, `Pressed ${count.value}`)])
  },
})

const OtherTab = { render: () => h(ManagerTab, () => [h('div', { 'data-cwa-field': 'href' }, [h('input', { 'aria-label': 'Address' })])]) }

function stackItem(iri: string, domElements = ref([page])) {
  return { iri, displayName: 'Rich text', domElements, childIris: ref([]), managerTabs: [CountingTab, OtherTab] }
}

const page = document.createElement('div')

function makeCwa() {
  const currentStackItem = shallowRef<any>(stackItem('/component/1'))
  return {
    services: new CwaServices(),
    navigationDisabled: true,
    admin: {
      isEditing: true,
      ...fakeAdmin().admin,
      resourceStackManager: {
        currentStackItem,
        currentIri: computed(() => currentStackItem.value?.iri),
        showManager: computed(() => !!currentStackItem.value),
        isPopulating: ref(false),
        isContextPopulating: ref(false),
        isEditingLayout: ref(false),
        resourceStack: ref([]),
        contextStack: ref([]),
        state: reactive<Record<string, unknown>>({}),
        getState(name: string) {
          return this.state[name]
        },
        setState(name: string, value: unknown) {
          this.state[name] = value
        },
        resetStack: vi.fn(),
      },
    },
    auth: { user: { '@id': '/_/users/admin' }, isAdmin: computed(() => true), canEdit: computed(() => true), canPublish: computed(() => true), hasRole: () => true },
    resources: {
      displayPageIri: ref(),
      isDataPage: ref(false),
      getResource: () => ref(),
      isIriPublishableEquivalent: (a: string, b: string) => drafts[a] === b,
      findAllPublishableIris: (iri: string) => [iri],
    },
    resourcesManager: { isBusy: () => false },
  }
}

const LinkView = defineComponent({
  setup: () => () => h('input', { 'type': 'url', 'aria-label': 'Link address', 'data-cwa-field': 'href' }),
})

const Toolbar = defineComponent({
  props: { bold: Boolean },
  emits: ['bold'],
  setup(props, { emit, expose }) {
    const { exposeMeta } = useCwaResourceManagerTab({ name: 'Text' })
    expose(exposeMeta)
    const link = ref(false)
    useCwaManagerPanelView(link, 'Link')
    return () => h(ManagerTab, () => link.value
      ? [h(LinkView)]
      : [
          h(Button, { label: 'Bold', iconOnly: true, pressed: props.bold, onClick: () => emit('bold') }),
          h(Button, { 'label': 'Link', 'data-testid': 'open-link', 'onClick': () => (link.value = true) }),
        ])
  },
})

async function openBar({ motion = false } = {}) {
  const wrapper = mount(ResourceManager, {
    attachTo: document.body,
    global: {
      stubs: {
        ...(motion ? { transition: false } : {}),
        ResourceLoadingIndicator: true,
        ResourceManagerContextMenu: true,
        ResourceManagerCtaButton: { template: '<button type="button" data-testid="cta">Publish now</button>' },
        BarSummary: { template: '<button type="button" data-testid="bar-summary">Saved</button>' },
        ComponentUsageBadge: { template: '<span data-testid="usage">2</span>' },
        SharedInstancesHighlight: true,
        PeerOutlines: true,
        DraftMarkers: true,
        HoverOutline: true,
        AddComponentDialog: true,
      },
    },
  })
  resolver.meta.value = [{ name: 'Content', fields: [] }, { name: 'Other', fields: ['href'] }]
  await nextTick()
  await nextTick()
  return wrapper
}

function opener(shown: Ref<boolean>, title = 'Text', component: Component = Toolbar, props?: () => Record<string, unknown>) {
  return mount(defineComponent({
    setup() {
      useCwaManagerPanel(shown, { title, component, props })
      return () => null
    },
  }))
}

const panel = () => document.querySelector<HTMLElement>('[data-testid="manager-panel"]')
const back = () => document.querySelector<HTMLElement>('[data-testid="manager-panel-back"]')!
const title = () => document.querySelector('[data-testid="manager-panel-title"]')?.textContent?.trim()
const tabControl = () => document.querySelector<HTMLElement>('[data-testid="tab-control"]')!

async function settle() {
  await flushPromises()
  await nextTick()
}

function key(name: string, target: Element = document.activeElement!) {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  return event
}

function press(target: Element) {
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  return event
}

let text: HTMLElement

beforeEach(() => {
  state.cwa = makeCwa()
  page.setAttribute('tabindex', '0')
  text = document.createElement('div')
  text.setAttribute('contenteditable', 'true')
  text.setAttribute('tabindex', '0')
  page.replaceChildren(text)
  document.body.append(page)
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

const select = (item: unknown) => {
  state.cwa.admin.resourceStackManager.currentStackItem.value = item
}

describe('a panel covering the manager bar\'s tabs', () => {
  test('puts Close then the title over the tabs and the contents over the tab, and leaves the status, the usage badge and Publish as they are', async () => {
    const shown = ref(false)
    await openBar()
    opener(shown)
    const pin = () => document.querySelector('[data-testid="manager-pin"]')!
    const before = pin().innerHTML

    shown.value = true
    await settle()

    expect(back().getAttribute('aria-label')).toBe('Close Text')
    expect(back().compareDocumentPosition(document.querySelector('[data-testid="manager-panel-title"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(title()).toBe('Text')
    expect(panel()!.textContent).toContain('Link')
    expect(pin().innerHTML).toBe(before)
    expect(pin().closest('[inert]')).toBeNull()
  })

  test('takes no room of its own, so the bar keeps its height', async () => {
    opener(ref(true))
    await openBar()
    await settle()

    const parts = [...panel()!.children]
    expect(parts).toHaveLength(2)
    expect(parts.every(part => part.classList.contains('cwa:absolute'))).toBe(true)
  })

  test('covers the whole tab row, the selected tab\'s underline included, and draws the row\'s line itself', async () => {
    opener(ref(true))
    await openBar()
    await settle()

    const header = [...panel()!.children[0]!.classList]
    expect(header).toContain('cwa:inset-0')
    expect(header.filter(name => name.startsWith('cwa:bottom-'))).toEqual([])
    expect(header).toContain('cwa:shadow-[inset_0_-1px_0_var(--cwa-color-line)]')
  })

  test('the covered tab keeps its state, can\'t be reached while covered, and comes back on close', async () => {
    const shown = ref(false)
    await openBar()
    opener(shown)
    tabControl().click()
    await settle()

    shown.value = true
    await settle()
    expect(tabControl().textContent).toBe('Pressed 1')
    expect(tabControl().closest('[inert]')).not.toBeNull()
    expect(document.querySelector('[role="tablist"]')!.closest('[inert]')).not.toBeNull()
    expect(panel()!.closest('[inert]')).toBeNull()

    back().click()
    await settle()
    expect(shown.value).toBe(false)
    expect(panel()).toBeNull()
    expect(document.querySelector('[role="tablist"]')!.closest('[inert]')).toBeNull()
    expect(tabControl().closest('[inert]')).toBeNull()
    expect(tabControl().textContent).toBe('Pressed 1')
  })

  test('hands its contents the opener\'s live values and events, so Bold shows as on when the text is bold', async () => {
    const bold = ref(false)
    opener(ref(true), 'Text', Toolbar, () => ({ bold: bold.value, onBold: () => (bold.value = !bold.value) }))
    await openBar()
    await settle()
    const button = () => panel()!.querySelector<HTMLElement>('[aria-label="Bold"]')!
    expect(button().getAttribute('aria-pressed')).toBe('false')

    button().click()
    await settle()

    expect(button().getAttribute('aria-pressed')).toBe('true')
  })

  test('slides up and fades in, staying still under reduced motion, and holds no last frame', async () => {
    opener(ref(true))
    await openBar()
    await settle()

    for (const part of panel()!.children) {
      const animation = [...part.classList].filter(name => name.includes('animate-'))
      expect(animation).toEqual(['cwa:motion-safe:animate-[cwa-panel-in_var(--cwa-duration-base)_var(--cwa-ease-out)]'])
    }
  })

  describe('leaving', () => {
    const panels = () => [...document.querySelectorAll<HTMLElement>('[data-testid="manager-panel"]')]
    const opening = (element: HTMLElement) => [...element.children].some(part => part.className.includes('cwa-panel-in'))

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    async function selectAnother() {
      const selection = state.cwa.admin.resourceStackManager.currentStackItem
      const stop = watch(resolver.meta, (tabs: unknown[]) => {
        tabs.length || (resolver.meta.value = [{ name: 'Content', fields: [] }])
      }, { flush: 'sync' })
      selection.value = stackItem('/component/2', ref([document.createElement('p')]))
      await nextTick()
      stop()
    }

    async function frames(ms: number) {
      vi.advanceTimersByTime(ms)
      await nextTick()
    }

    test('closed by the admin, it fades out over the tabs, taking no taps', async () => {
      const shown = ref(true)
      opener(shown)
      await openBar({ motion: true })
      shown.value = false
      await nextTick()
      await frames(40)
      expect(panel()!.classList).toContain('cwa:panel-leave')
      await frames(200)
      expect(panel()).toBeNull()
    })

    test('when another component is selected it stays over the tabs until that one\'s panel is in its place, which opens with no motion, so the tabs never show between them', async () => {
      opener(ref(true))
      await openBar({ motion: true })
      await selectAnother()
      await frames(200)
      expect(panels().map(element => element.classList.contains('cwa:panel-swap'))).toEqual([true])

      opener(ref(true))
      await nextTick()
      expect(panels()).toHaveLength(2)
      expect(opening(panels().at(-1)!)).toBe(false)

      await frames(400)
      expect(panels()).toHaveLength(1)
      expect(panels()[0]!.classList).not.toContain('cwa:panel-swap')
    })

    test('when that component has no panel, it goes, and the next panel opens with its own motion', async () => {
      opener(ref(true))
      await openBar({ motion: true })
      await selectAnother()
      await frames(40)
      await frames(400)
      expect(panel()).toBeNull()

      opener(ref(true))
      await nextTick()
      expect(opening(panel()!)).toBe(true)
    })
  })

  test('its controls sit closer together than a row of fields', async () => {
    opener(ref(true))
    await openBar()
    await settle()
    const row = panel()!.querySelector('[data-testid="manager-tab"]')!
    expect(row.closest('[class*="--cwa-spacing-row-gap"]')?.classList).toContain('cwa:[--cwa-spacing-row-gap:0.5rem]')
  })

  test.each(['main view', 'sub-view'])('has no axe violations in its %s', async (view) => {
    opener(ref(true))
    const wrapper = await openBar()
    await settle()
    if (view === 'sub-view') {
      panel()!.querySelector<HTMLElement>('[data-testid="open-link"]')!.click()
      await settle()
      expect(title()).toBe('Link')
    }

    expect(await axe(wrapper.get('[data-testid="manager-bar"]').element)).toHaveNoViolations()
  })

  test('a field to fix in a covered tab closes the panel, or it would stay hidden; one in the panel itself keeps it', async () => {
    const shown = ref(true)
    opener(shown)
    await openBar()
    await settle()
    const bar = () => state.cwa.services.get('writeViolations', () => ({})).bar
    panel()!.querySelector<HTMLElement>('[data-testid="open-link"]')!.click()
    await settle()

    bar().show('href')
    await settle()
    expect(shown.value).toBe(true)

    back().click()
    await settle()
    bar().show('href')
    await settle()
    expect(shown.value).toBe(false)
    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toContain('Other')
  })
})

describe('a sub-view in the panel, such as Link', () => {
  async function inLink() {
    const shown = ref(true)
    opener(shown)
    await openBar()
    await settle()
    panel()!.querySelector<HTMLElement>('[data-testid="open-link"]')!.click()
    await settle()
    return shown
  }

  test('turns Close into Back and shows the view\'s title, and Back returns to the panel without closing it', async () => {
    const shown = await inLink()
    const button = back()
    expect(title()).toBe('Link')
    expect(button.getAttribute('aria-label')).toBe('Back to Text')

    button.click()
    await settle()

    expect(shown.value).toBe(true)
    expect(title()).toBe('Text')
    expect(back()).toBe(button)
    expect(button.getAttribute('aria-label')).toBe('Close Text')
  })

  test('Escape goes back first, then closes the panel, and never reaches the page', async () => {
    const shown = await inLink()
    const outside = vi.fn()
    document.addEventListener('keydown', outside)
    panel()!.querySelector('input')!.focus()

    expect(key('Escape').defaultPrevented).toBe(true)
    await settle()
    expect([shown.value, title()]).toEqual([true, 'Text'])

    key('Escape', back())
    await settle()
    expect(shown.value).toBe(false)
    expect(outside).not.toHaveBeenCalled()
    document.removeEventListener('keydown', outside)
  })

  test('Escape in an open menu or a control that used it is theirs', async () => {
    const shown = await inLink()
    const input = panel()!.querySelector('input')!
    input.setAttribute('aria-expanded', 'true')

    key('Escape', input)
    await settle()

    expect([shown.value, title()]).toEqual([true, 'Link'])
  })

  test('a view opened by a part of the contents goes when that part does, leaving the panel\'s own title and Close', async () => {
    const part = ref(true)
    const Part = defineComponent({
      setup() {
        useCwaManagerPanelView(ref(true), 'Language')
        return () => h('p', 'French')
      },
    })
    opener(ref(true), 'Text', { render: () => h(ManagerTab, () => part.value ? [h(Part)] : []) })
    await openBar()
    await settle()
    expect(title()).toBe('Language')

    part.value = false
    await settle()

    expect(title()).toBe('Text')
    expect(back().getAttribute('aria-label')).toBe('Close Text')
  })

  test('closing the panel from its opener while a view is open starts it at its main view next time', async () => {
    const shown = await inLink()
    shown.value = false
    await settle()
    shown.value = true
    await settle()

    expect(title()).toBe('Text')
  })
})

describe('which component the panel belongs to', () => {
  test.each([
    ['another component', () => stackItem('/component/2')],
    ['nothing', () => undefined],
  ])('closes when %s is selected, and its ref says so', async (_, next) => {
    const shown = ref(true)
    opener(shown)
    await openBar()

    select(next())
    await settle()

    expect(shown.value).toBe(false)
    expect(panel()).toBeNull()
  })

  test('stays, contents and all, when an edit turns the live component into its draft and a publish turns it back', async () => {
    const shown = ref(true)
    opener(shown)
    await openBar()
    await settle()
    const contents = panel()!.querySelector('[data-testid="open-link"]')

    for (const iri of ['/component/1-draft', '/component/1']) {
      select(stackItem(iri, ref([page])))
      await settle()
      expect(shown.value).toBe(true)
    }
    expect(panel()!.querySelector('[data-testid="open-link"]')).toBe(contents)
  })

  test('stays when a scheduled draft goes live and the store no longer pairs the two, since the same elements are selected', async () => {
    const shown = ref(true)
    const elements = ref([page])
    select(stackItem('/component/9-draft', elements))
    opener(shown)
    await openBar()

    select(stackItem('/component/9', elements))
    await settle()

    expect(shown.value).toBe(true)
  })

  test('a component that opens its panel as it is selected keeps it: that selection is its own', async () => {
    await openBar()
    const shown = ref(false)
    opener(shown)

    select(stackItem('/component/2'))
    shown.value = true
    await settle()

    expect(shown.value).toBe(true)
  })

  test('a newer panel takes the place of the one shown', async () => {
    const first = ref(true)
    const second = ref(false)
    opener(first)
    opener(second, 'Language', { render: () => h(ManagerTab, () => [h('p', 'French')]) })
    await openBar()

    second.value = true
    await settle()

    expect(first.value).toBe(false)
    expect(title()).toBe('Language')
    expect(panel()!.textContent).toContain('French')
    expect(document.querySelectorAll('[data-testid="manager-panel"]')).toHaveLength(1)
  })
})

describe('focus with a panel', () => {
  test('opening leaves the caret in the page text', async () => {
    const shown = ref(false)
    await openBar()
    opener(shown)
    text.focus()

    shown.value = true
    await settle()

    expect(document.activeElement).toBe(text)
  })

  test('pressing a panel button, Close included, never takes the focus from the page text, so a phone keeps its keyboard', async () => {
    opener(ref(true))
    await openBar()
    await settle()

    expect(press(panel()!.querySelector('[aria-label="Bold"]')!).defaultPrevented).toBe(true)
    expect(press(back()).defaultPrevented).toBe(true)
  })

  test('a text input in the panel can still be tapped into', async () => {
    opener(ref(true))
    await openBar()
    await settle()
    panel()!.querySelector<HTMLElement>('[data-testid="open-link"]')!.click()
    await settle()

    expect(press(panel()!.querySelector('input')!).defaultPrevented).toBe(false)
  })

  test('opened by a button in the tab it covers, focus goes to Close, and back to that button on close', async () => {
    const shown = ref(false)
    await openBar()
    opener(shown)
    tabControl().focus()

    shown.value = true
    await settle()
    expect(document.activeElement).toBe(back())

    key('Escape')
    await settle()
    expect(document.activeElement).toBe(tabControl())
  })

  test('closed from inside after coming from the page text, focus returns to the text', async () => {
    const shown = ref(true)
    opener(shown)
    await openBar()
    await settle()
    text.focus()
    back().focus()

    key('Escape')
    await settle()

    expect(document.activeElement).toBe(text)
  })

  test('closed from inside with nowhere to return to, focus goes to the selected tab, never the body', async () => {
    const shown = ref(true)
    opener(shown)
    await openBar()
    await settle()
    back().focus()

    shown.value = false
    await settle()

    expect(document.activeElement).toBe(document.querySelector('[role="tab"][aria-selected="true"]'))
  })

  test('a control that leaves with its view hands focus to the Back or Close button', async () => {
    opener(ref(true))
    await openBar()
    await settle()
    const link = panel()!.querySelector<HTMLElement>('[data-testid="open-link"]')!
    link.focus()

    link.click()
    await settle()
    expect(document.activeElement).toBe(back())

    panel()!.querySelector('input')!.focus()
    key('Escape')
    await settle()
    expect(document.activeElement).toBe(back())
  })

  test('F6 goes from the page to the panel, since the tabs are covered, and back', async () => {
    opener(ref(true))
    await openBar()
    await settle()
    text.focus()

    key('F6')
    await settle()
    expect(document.activeElement).toBe(back())

    key('F6')
    await settle()
    expect(document.activeElement).toBe(page)
  })

  test('its title is announced, since the focus stays on the page', async () => {
    vi.useFakeTimers()
    const shown = ref(false)
    await openBar()
    opener(shown)
    shown.value = true
    await nextTick()
    vi.advanceTimersByTime(100)
    await nextTick()

    expect(document.querySelector('[data-testid="bar-live-region"]')!.textContent).toContain('Text')
    vi.useRealTimers()
  })
})
