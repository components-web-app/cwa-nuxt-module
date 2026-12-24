// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, ref, shallowRef } from 'vue'
import type { Ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { registerInstance, unregisterInstance } from '#cwa/admin/editing/manageable-instances'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'
import type Cwa from '#cwa/cwa'
import ResourceManager from './ResourceManager.vue'
import { CwaServices } from '#cwa/cwa-services'
import { fakeAdmin } from '../../../../../../../test/utils/fake-admin'

vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/PageFieldSettings.vue', () => ({
  __esModule: true,
  default: { name: 'PageFieldSettings', props: ['target'], emits: ['close'], template: '<div />' },
}))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/LinkMenu.vue', () => ({
  __esModule: true,
  default: { name: 'LinkMenu', props: ['stack', 'type', 'point', 'link', 'pageSettings'], emits: ['close', 'page-settings'], template: '<div />' },
}))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/data-resolver', () => ({ useDataResolver: vi.fn() }))
vi.mock('#app/nuxt', async importOriginal => ({
  ...await importOriginal<typeof import('#app/nuxt')>(),
  useNuxtApp: () => ({ vueApp: {} }),
}))

const state = vi.hoisted(() => ({ cwa: null as any }))
mockNuxtImport('useCwa', () => () => state.cwa)
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => state.cwa }))

const SHOWN = '/page_data/articles/shown'
const registered: [Cwa, string, Ref<HTMLElement[]>][] = []
const originalMatchMedia = window.matchMedia
let wrapper: VueWrapper<any> | undefined
let editing: Ref<boolean>
let selection: Ref<boolean>

function makeCwa() {
  editing = ref(true)
  selection = ref(false)
  const { admin, events } = fakeAdmin()
  return {
    services: new CwaServices(),
    events,
    get navigationDisabled() {
      return editing.value
    },
    admin: {
      ...admin,
      get isEditing() {
        return editing.value
      },
      resourceStackManager: {
        currentStackItem: shallowRef(),
        isEditingLayout: ref(false),
        showManager: ref(false),
        isPopulating: ref(true),
        isModuleSelect: false,
        resourceStack: ref([]),
        currentIri: ref(),
        completeStack: vi.fn(),
        selectStackIndex: vi.fn(),
        restorePreviousStack: vi.fn(),
        switchScope: vi.fn(async () => true),
        hasActiveTextSelection: () => selection.value,
        getState: vi.fn(),
      },
    },
    auth: { user: { '@id': '/_/users/admin' }, isAdmin: computed(() => true), canEdit: computed(() => true), canPublish: computed(() => true), hasRole: () => true },
    resources: {
      displayPageIri: ref<string | undefined>(SHOWN),
      isDataPage: ref(false),
      getResource: () => ref(),
      isIriPublishableEquivalent: () => false,
      findAllPublishableIris: (iri: string) => [iri],
    },
  }
}

function page(html: string) {
  const root = document.createElement('main')
  root.innerHTML = html
  document.body.append(root)
  root.querySelectorAll<HTMLElement>('*').forEach((element, index) => {
    element.getBoundingClientRect = () => ({ top: index * 10, left: 0, right: 100, bottom: 500, width: 100, height: 500 - index * 10 }) as DOMRect
  })
  root.querySelectorAll<HTMLElement>('[data-resource]').forEach((element) => {
    const elements = ref([element])
    registerInstance(state.cwa, element.dataset.resource!, elements)
    registered.push([state.cwa, element.dataset.resource!, elements])
  })
  return root.querySelector<HTMLElement>('#at')!
}

async function mountManager() {
  wrapper = mount(ResourceManager, {
    attachTo: document.body,
    global: { stubs: { ResourceManagerContextMenu: true, AddComponentDialog: true, PeerOutlines: true, DraftMarkers: true } },
  })
  await vi.dynamicImportSettled()
  await flushPromises()
}

async function click(target: HTMLElement, { detail = 1, from = target, type = 'page' }: { detail?: number, from?: HTMLElement, type?: string } = {}) {
  detail && from.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail, clientX: 12, clientY: 8 })
  target.dispatchEvent(event)
  wrapper!.vm.clickHandler(event, type)
  await vi.dynamicImportSettled()
  await flushPromises()
  return event
}

async function hovered(target: HTMLElement) {
  target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
  await flushPromises()
  return document.querySelector('[data-cwa-hovered]')?.id
}

async function press(target: HTMLElement, key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  await vi.dynamicImportSettled()
  await flushPromises()
  return event
}

const opened = () => wrapper!.findComponent({ name: 'PageFieldSettings' }).props('target')
const isOpen = () => wrapper!.findComponent({ name: 'PageFieldSettings' }).exists()
const menu = () => wrapper!.findComponent({ name: 'LinkMenu' })
const selects = () => state.cwa.admin.resourceStackManager.selectStackIndex

describe('elements marked as page settings fields (#540)', () => {
  beforeEach(() => {
    state.cwa = makeCwa()
    window.matchMedia = vi.fn((query: string) => ({ matches: query === '(hover: hover) and (pointer: fine)', addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList)
  })

  afterEach(() => {
    useCloneMode(state.cwa).end()
    wrapper?.unmount()
    wrapper = undefined
    registered.splice(0).forEach(entry => unregisterInstance(...entry))
    document.body.innerHTML = ''
    window.matchMedia = originalMatchMedia
  })

  test.each([
    ['a marked element alone', '<h1 id="field" data-cwa-page-field="title"><b id="at">T</b></h1>', 'field'],
    ['a component inside a marked element', '<div id="field" data-cwa-page-field="title"><p id="component" data-resource="/component/texts/a"><b id="at">T</b></p></div>', 'component'],
    ['a marked element inside a component', '<div id="component" data-resource="/component/texts/a"><h1 id="field" data-cwa-page-field="title"><b id="at">T</b></h1></div>', 'field'],
    ['a marked element that is the component\'s own root', '<h1 id="field" data-resource="/component/texts/a" data-cwa-page-field="title"><b id="at">T</b></h1>', 'field'],
    ['a component in a marked element in a component', '<div data-resource="/component/texts/a"><div data-cwa-page-field="title"><p id="component" data-resource="/component/texts/b"><b id="at">T</b></p></div></div>', 'component'],
    ['a marked element in a component in a marked element', '<div data-cwa-page-field="metaDescription"><div data-resource="/component/texts/a"><h1 id="field" data-cwa-page-field="title"><b id="at">T</b></h1></div></div>', 'field'],
  ])('%s: the deepest target is the one outlined on hover and the one a click opens', async (_name, html, deepest) => {
    const at = page(html)
    await mountManager()

    expect(await hovered(at)).toBe(deepest)
    await click(at)

    if (deepest === 'field') {
      expect(opened()).toEqual({ iri: SHOWN, field: 'title' })
      expect(selects()).not.toHaveBeenCalled()
    }
    else {
      expect(isOpen()).toBe(false)
      expect(selects()).toHaveBeenCalledWith(0, false)
    }
  })

  test('for someone who cannot publish a marked element is no target: the component around it is outlined and selected, and the keyboard opens nothing (#634)', async () => {
    state.cwa.auth.canPublish = computed(() => false)
    const at = page('<div id="component" data-resource="/component/texts/a"><h1 id="field" data-cwa-page-field="title"><b id="at">T</b></h1></div>')
    await mountManager()

    expect(await hovered(at)).toBe('component')
    await click(at)
    expect(isOpen()).toBe(false)
    expect(selects()).toHaveBeenCalledWith(0, false)
    const field = document.getElementById('field')!
    expect(field.hasAttribute('tabindex')).toBe(false)
    await press(field, 'Enter')
    expect(isOpen()).toBe(false)
  })

  test('a drag over text that edits on click inside a marked element stays the marked element\'s: its text selection is kept, so it opens nothing (#648)', async () => {
    const at = page('<h1 id="field" data-cwa-page-field="title"><span id="at" data-cwa-edit-on-click>Title</span></h1>')
    await mountManager()
    window.getSelection()!.setBaseAndExtent(at.firstChild!, 0, at.firstChild!, 3)
    selection.value = true

    await click(at)

    expect(window.getSelection()!.toString()).toBe('Tit')
    expect(isOpen()).toBe(false)
  })

  test('the settings opened are those of the page named around the element, else of the page on screen', async () => {
    const at = page('<article data-cwa-page="/_/pages/parent"><h1 id="at" data-cwa-page-field="title">T</h1></article><h2 id="own" data-cwa-page-field="title">T</h2>')
    await mountManager()

    await click(at)
    expect(opened()).toEqual({ iri: '/_/pages/parent', field: 'title' })
    await click(document.getElementById('own')!)
    expect(opened()).toEqual({ iri: SHOWN, field: 'title' })
  })

  test('an element marked with a tab opens that tab, and closing removes the settings', async () => {
    const at = page('<p id="at" data-cwa-page-tab="formats">£5</p>')
    await mountManager()

    await click(at)
    expect(opened()).toEqual({ iri: SHOWN, tab: 'formats' })
    wrapper!.findComponent({ name: 'PageFieldSettings' }).vm.$emit('close')
    await flushPromises()
    expect(isOpen()).toBe(false)
  })

  test('an element marked with a tab and a field opens that tab at that field', async () => {
    const at = page('<p id="at" data-cwa-page-tab="formats" data-cwa-page-field="price">£5</p>')
    await mountManager()

    await click(at)
    expect(opened()).toEqual({ iri: SHOWN, tab: 'formats', field: 'price' })
  })

  test('a marked element in the layout keeps the selection and its scope, and asks nothing', async () => {
    const at = page('<h1 id="at" data-cwa-page-field="title">T</h1>')
    await mountManager()
    const stackManager = state.cwa.admin.resourceStackManager

    await click(at, { type: 'layout' })

    expect(isOpen()).toBe(true)
    expect(stackManager.completeStack).toHaveBeenCalledWith({ clickTarget: at }, false, undefined)
    expect(stackManager.restorePreviousStack).toHaveBeenCalledOnce()
    expect(stackManager.switchScope).not.toHaveBeenCalled()
  })

  test.each([
    ['inside a marked element', '<p data-cwa-page-field="title"><a id="link" href="/blog"><b id="at">T</b></a></p>'],
    ['around a marked element', '<a id="link" href="/blog"><b id="at" data-cwa-page-field="title">T</b></a>'],
    ['that is marked itself', '<a id="link" href="/blog" data-cwa-page-field="title"><b id="at">T</b></a>'],
  ])('a link %s, outside any component, opens the link menu with Edit in page settings and does not navigate', async (_name, html) => {
    const at = page(html)
    await mountManager()
    state.cwa.admin.resourceStackManager.isPopulating.value = false

    const event = await click(at, { type: 'layout' })

    expect(event.defaultPrevented).toBe(true)
    expect(isOpen()).toBe(false)
    expect(menu().props()).toEqual({ stack: [], type: 'layout', point: { x: 12, y: 8 }, link: document.getElementById('link'), pageSettings: true })
    menu().vm.$emit('page-settings')
    await flushPromises()
    expect(opened()).toEqual({ iri: SHOWN, field: 'title' })
    expect(document.activeElement).toBe(document.getElementById('link'))
  })

  test.each([
    ['a button', '<button id="at">Buy</button>'],
    ['a tab', '<span role="tab" id="at">Details</span>'],
    ['a field', '<input id="at">'],
  ])('%s inside a marked element only does its own job: nothing is outlined, opened or selected', async (_name, control) => {
    const at = page(`<div data-resource="/component/texts/a"><div data-cwa-page-field="title">${control}</div></div>`)
    await mountManager()

    expect(await hovered(at)).toBeUndefined()
    const event = await click(at)

    expect(event.defaultPrevented).toBe(false)
    expect(isOpen()).toBe(false)
    expect(selects()).not.toHaveBeenCalled()
  })

  test.each(['true', 'plaintext-only'])('a link in text being edited (contenteditable="%s") inside a marked element is part of that text: no link menu and no settings open, and nothing is selected', async (editable) => {
    const at = page(`<div data-cwa-page-field="title"><div contenteditable="${editable}"><a href="/blog"><b id="at">T</b></a></div></div>`)
    await mountManager()

    const event = await click(at)

    expect(menu().exists()).toBe(false)
    expect(isOpen()).toBe(false)
    expect(selects()).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  test('a link in read-only text inside a marked element still opens the link menu', async () => {
    const at = page('<div data-cwa-page-field="title"><div contenteditable="false"><a id="link" href="/blog"><b id="at">T</b></a></div></div>')
    await mountManager()

    await click(at)

    expect(menu().props('link')).toBe(document.getElementById('link'))
  })

  test('a button that is marked itself opens the settings', async () => {
    const at = page('<button id="at" data-cwa-page-field="title">Edit title</button>')
    await mountManager()

    await click(at, { detail: 0 })
    expect(isOpen()).toBe(true)
    expect(at.hasAttribute('tabindex')).toBe(false)
  })

  test('selecting text in a marked element opens nothing and leaves the stack alone, and neither does a drag that began elsewhere', async () => {
    const at = page('<h1 id="at" data-cwa-page-field="title">T</h1><p id="other">O</p>')
    await mountManager()

    selection.value = true
    await click(at)
    expect(isOpen()).toBe(false)
    expect(state.cwa.admin.resourceStackManager.restorePreviousStack).not.toHaveBeenCalled()

    selection.value = false
    await click(at, { from: document.getElementById('other')! })
    expect(isOpen()).toBe(false)
  })

  test('in clone mode a marked element is no target: the component around it is outlined, and neither a click nor Enter opens the settings', async () => {
    const at = page('<div id="component" data-resource="/component/texts/a"><h1 id="at" data-cwa-page-field="title">T</h1></div>')
    await mountManager()
    useCloneMode(state.cwa).start({ iri: '/component/texts/b', displayName: 'Text' } as any)

    expect(await hovered(at)).toBe('component')
    await click(at)
    await press(at, 'Enter')
    expect(isOpen()).toBe(false)
  })

  test('a component the module selects itself, as after adding one, is selected though its root is marked', async () => {
    const at = page('<h1 id="at" data-resource="/component/texts/a" data-cwa-page-field="title">T</h1>')
    await mountManager()
    state.cwa.admin.resourceStackManager.isModuleSelect = true

    await click(at)
    expect(isOpen()).toBe(false)
    expect(selects()).toHaveBeenCalledWith(0, false)
  })

  test('with no page on screen and none named, a marked element is no target', async () => {
    const at = page('<h1 id="at" data-cwa-page-field="title">T</h1>')
    state.cwa.resources.displayPageIri.value = undefined
    await mountManager()

    expect(await hovered(at)).toBeUndefined()
    await click(at)
    expect(isOpen()).toBe(false)
  })

  test.each(['Enter', ' '])('the key "%s" on a focused marked element opens the settings, before the component it is the root of can be selected', async (key) => {
    const at = page('<h1 id="at" data-resource="/component/texts/a" data-cwa-page-field="title">T</h1>')
    const prevented = vi.fn()
    at.addEventListener('keydown', event => prevented(event.defaultPrevented))
    await mountManager()

    await press(at, key)
    expect(opened()).toEqual({ iri: SHOWN, field: 'title' })
    expect(prevented).toHaveBeenCalledWith(true)
  })

  test('a key typed inside a marked element is left alone', async () => {
    const at = page('<div data-cwa-page-field="title"><input id="at"></div>')
    await mountManager()

    expect((await press(at, 'Enter')).defaultPrevented).toBe(false)
    expect(isOpen()).toBe(false)
  })

  test('marked elements are tab stops described as editable only in edit mode, late ones included, keeping the app\'s own attributes', async () => {
    editing = ref(false)
    const at = page('<h1 id="at" data-cwa-page-field="title">T</h1><p id="own" tabindex="-1" aria-description="Mine" data-cwa-page-tab="formats">£5</p>')
    const own = document.getElementById('own')!
    const attributes = (element: HTMLElement) => [element.getAttribute('tabindex'), element.getAttribute('aria-description')]
    await mountManager()
    expect(attributes(at)).toEqual([null, null])
    await click(at)
    expect(await hovered(at)).toBeUndefined()
    expect(isOpen()).toBe(false)

    editing.value = true
    await flushPromises()
    expect(attributes(at)).toEqual(['0', 'Edit in page settings'])
    expect(attributes(own)).toEqual(['-1', 'Mine'])

    const late = document.createElement('p')
    late.dataset.cwaPageField = 'metaDescription'
    document.body.append(late)
    await vi.waitFor(() => expect(attributes(late)).toEqual(['0', 'Edit in page settings']))

    editing.value = false
    await flushPromises()
    expect(attributes(at)).toEqual([null, null])
    expect(attributes(late)).toEqual([null, null])
    expect(attributes(own)).toEqual(['-1', 'Mine'])
  })
})
