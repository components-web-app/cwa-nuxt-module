// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { DropdownMenuContent } from 'reka-ui'
import { onPhone } from '../../../../../../../../test/utils/sheet-media'

const state = vi.hoisted(() => ({ cwa: null as any, router: null as any }))

vi.mock('#cwa/composables/cwa', () => ({
  useCwa: vi.fn(() => state.cwa),
}))

vi.mock('#app/composables/router', () => ({
  useRouter: () => state.router,
}))

vi.mock('#cwa/admin/editing/page-link', async importOriginal => ({
  ...await importOriginal<typeof import('#cwa/admin/editing/page-link')>(),
  followPageLink: vi.fn(async () => {}),
}))

vi.mock('#cwa/admin/editing/edit-on-click', () => ({
  replayEditClick: vi.fn(async () => {}),
}))

const STACK = [
  { iri: '/component/link', displayName: 'Call to action', domElements: ref([]), childIris: ref([]) },
  { iri: '/_/component_positions/p1', domElements: ref([]), childIris: ref([]) },
]

function makeCwa(selected = true) {
  return {
    admin: { resourceStackManager: { selectStack: vi.fn(async () => selected) } },
  }
}

function anchor(href: string) {
  const element = document.createElement('a')
  element.setAttribute('href', href)
  return element
}

const mounted: { unmount: () => void }[] = []

async function mountMenu(opts: { stack?: typeof STACK, href?: string, type?: 'page' | 'layout', pageSettings?: boolean, edit?: { start: { x: number, y: number } }, selected?: boolean } = {}) {
  state.cwa = makeCwa(opts.selected)
  state.router = { options: { history: { base: '' } } }
  const { default: LinkMenu } = await import('./LinkMenu.vue')
  const wrapper = mount(LinkMenu, {
    attachTo: document.body,
    props: { stack: opts.stack ?? STACK, type: opts.type ?? 'layout', point: { x: 120, y: 80 }, link: anchor(opts.href ?? '/blog/post'), pageSettings: opts.pageSettings, edit: opts.edit },
  })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

function items() {
  return [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
}

describe('LinkMenu', () => {
  afterEach(() => {
    mounted.splice(0).forEach(wrapper => wrapper.unmount())
    document.body.innerHTML = ''
    vi.clearAllMocks()
  })

  test('opens at the click point as a kit menu: Edit <component> first, then Visit <path>', async () => {
    const wrapper = await mountMenu()

    expect(wrapper.findComponent(DropdownMenuContent).props('reference').getBoundingClientRect()).toMatchObject({ x: 120, y: 80, width: 0, height: 0 })
    expect(items().map(item => item.textContent!.trim())).toEqual(['Edit Call to action', 'Visit /blog/post'])
  })

  test('a link whose address is code can be edited but not followed', async () => {
    await mountMenu({ href: 'javascript:alert(1)' })

    expect(items().map(item => [item.textContent!.trim(), item.getAttribute('aria-disabled')])).toEqual([['Edit Call to action', null], ['Unsafe link', 'true']])
  })

  test('Edit has focus when the menu opens, so Enter selects the component as the click used to', async () => {
    await mountMenu()

    expect(document.activeElement).toBe(items()[0])
  })

  test('Edit selects the clicked stack in its scope, leaving the scope confirm to the stack manager, and closes the menu', async () => {
    const wrapper = await mountMenu({ type: 'layout' })

    items()[0]!.click()
    await flushPromises()

    expect(state.cwa.admin.resourceStackManager.selectStack).toHaveBeenCalledWith(STACK, 'layout')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  test('Visit follows the link without selecting anything or asking about the scope', async () => {
    const { followPageLink } = await import('#cwa/admin/editing/page-link')
    const wrapper = await mountMenu()

    items()[1]!.click()
    await flushPromises()

    expect(followPageLink).toHaveBeenCalledWith(state.cwa, state.router, { kind: 'internal', path: '/blog/post' })
    expect(state.cwa.admin.resourceStackManager.selectStack).not.toHaveBeenCalled()
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  test('a link to another site offers to open it in a new tab', async () => {
    await mountMenu({ href: 'https://example.com/' })

    expect(items().map(item => item.textContent!.trim())).toEqual(['Edit Call to action', 'Open in new tab ↗'])
  })

  test('a link outside every component, or in one that cannot be edited here, offers Visit alone', async () => {
    await mountMenu({ stack: [] })

    expect(items().map(item => item.textContent!.trim())).toEqual(['Visit /blog/post'])
  })

  test('a link marked as a page settings field offers Edit in page settings first, and choosing it says so (#540)', async () => {
    const wrapper = await mountMenu({ stack: [], pageSettings: true })

    expect(items().map(item => item.textContent!.trim())).toEqual(['Edit in page settings', 'Visit /blog/post'])
    expect(document.activeElement).toBe(items()[0])
    items()[0]!.click()
    await flushPromises()
    expect(wrapper.emitted('page-settings')).toHaveLength(1)
  })
  test('a link in text that edits on click: Edit selects and then replays the click where the link was clicked, so the caret lands there (#648)', async () => {
    const { replayEditClick } = await import('#cwa/admin/editing/edit-on-click')
    const edit = { start: { x: 120, y: 80 } }
    await mountMenu({ edit })

    items()[0]!.click()
    await flushPromises()

    expect(state.cwa.admin.resourceStackManager.selectStack).toHaveBeenCalledWith(STACK, 'layout')
    expect(replayEditClick).toHaveBeenCalledWith(state.cwa.admin.resourceStackManager, edit, undefined, undefined)
  })

  describe.each([['a phone\'s sheet', true], ['a tablet\'s menu', false]])('on a touch screen, from %s', (_, phone) => {
    const held = () => document.querySelector('[data-cwa-keyboard-hold]')
    const edit = { start: { x: 120, y: 80 } }

    beforeEach(() => {
      phone ? onPhone() : onPhone(false)
      const media = window.matchMedia
      vi.stubGlobal('matchMedia', (query: string) => query === '(pointer: coarse)' ? { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } : media.call(window, query))
    })

    afterEach(() => {
      vi.unstubAllGlobals()
    })

    test('Edit opens the keyboard at the link as a tap on the text does, so the page moves once, and the closing menu never takes the focus back', async () => {
      const { replayEditClick } = await import('#cwa/admin/editing/edit-on-click')
      await mountMenu({ edit })
      items()[0]!.click()
      await Promise.resolve()
      await nextTick()
      expect(held()).not.toBeNull()
      await flushPromises()
      await new Promise(resolve => setTimeout(resolve, 20))

      expect(document.activeElement).toBe(held())
      expect((held() as HTMLElement).style.left).toBe('120px')
      expect(replayEditClick).toHaveBeenCalledWith(state.cwa.admin.resourceStackManager, edit, undefined, { moveTo: expect.any(Function), handTo: expect.any(Function), typeInto: expect.any(Function), release: expect.any(Function) })
    })

    test('a selection that is refused lets the keyboard go, and a link in text that does not edit on click never opens it', async () => {
      await mountMenu({ edit, selected: false })
      items()[0]!.click()
      await flushPromises()
      expect(held()).toBeNull()
      mounted.splice(0).forEach(wrapper => wrapper.unmount())

      await mountMenu()
      items()[0]!.click()
      await nextTick()
      expect(held()).toBeNull()
      await flushPromises()
    })
  })

  test('Edit replays nothing when the selection did not happen, or for a link in text that does not edit on click (#648)', async () => {
    const { replayEditClick } = await import('#cwa/admin/editing/edit-on-click')
    await mountMenu({ edit: { start: { x: 120, y: 80 } }, selected: false })
    items()[0]!.click()
    await flushPromises()
    mounted.splice(0).forEach(wrapper => wrapper.unmount())
    document.body.innerHTML = ''

    await mountMenu()
    items()[0]!.click()
    await flushPromises()

    expect(state.cwa.admin.resourceStackManager.selectStack).toHaveBeenCalled()
    expect(replayEditClick).not.toHaveBeenCalled()
  })
})
