// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, defineComponent, reactive } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { drawsOpenLine, drawsOpenState, failingInk, shownColour, trimsToLetters } from '../../../../../../../../test/utils/kit-css'
import { infoPopover } from '#cwa/templates/components/core/ui/field-looks'
import InfoPopoverTitle from '#cwa/templates/components/core/ui/InfoPopoverTitle.vue'
import { drawsFocusRing } from '../../../../../../../../test/utils/focus-ring'
import { axe } from '../../../../../../../../test/utils/axe'
import { createMemoryHistory, createRouter } from 'vue-router'
import ComponentUsageBadge from './ComponentUsageBadge.vue'
import { navigateTo } from '#app/composables/router'
import * as cwaComposable from '#cwa/composables/cwa'
import { fetchComponentUsage } from '#cwa/admin/components/component-usage'
import { NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import NavigationGuard from '#cwa/admin/navigation-guard'
import type { AdminStore } from '#cwa/storage/stores/admin/admin-store'

vi.mock('#cwa/admin/components/component-usage', () => ({
  fetchComponentUsage: vi.fn(),
}))

vi.mock('#app/composables/router', () => ({
  navigateTo: vi.fn(),
}))

const COMPONENT = '/component/html_contents/c1'
const OTHER = '/component/html_contents/c2'

function mockCwa(initial: { iri?: string, byId?: Record<string, any>, displayPageIri?: string } = {}) {
  const state = reactive<{ iri: string | undefined, byId: Record<string, any>, displayPageIri: string | undefined }>({ iri: initial.iri ?? COMPONENT, byId: initial.byId ?? { [COMPONENT]: { '@id': COMPONENT, 'componentPositions': ['/_/component_positions/p1', '/_/component_positions/p2'] } }, displayPageIri: initial.displayPageIri })
  const cwa = {
    admin: { resourceStackManager: { currentIri: computed(() => state.iri) } },
    resources: {
      getResource: (iri: string) => computed(() => state.byId[iri] ? { data: state.byId[iri] } : undefined),
      displayPageIri: computed(() => state.displayPageIri),
    },
  }
  vi.spyOn(cwaComposable, 'useCwa').mockReturnValue(cwa as any)
  return { cwa, state }
}

async function mountBadge() {
  const wrapper = mount(ComponentUsageBadge)
  await flushPromises()
  return wrapper
}

function location(overrides: Record<string, any> = {}) {
  return { componentPosition: '/_/component_positions/p1', pageDataProperty: null, pageData: null, property: null, layout: null, renderedOn: [], renderedOnCount: 0, ...overrides }
}

function page(iri: string, title: string | null, routePath: string | null) {
  return { iri, title, routePath }
}

async function openList(usage: Record<string, any>, cwaOptions: Parameters<typeof mockCwa>[0] = {}) {
  vi.mocked(fetchComponentUsage).mockResolvedValue({ positionCount: 2, pageDataCount: 0, ...usage } as any)
  mockCwa(cwaOptions)
  const wrapper = mount(ComponentUsageBadge, { attachTo: document.body })
  await flushPromises()
  await wrapper.get('[data-testid="component-usage-badge"]').trigger('click')
  await flushPromises()
  const list = document.body.querySelector<HTMLElement>('[data-testid="component-usage-list"]')
  return { wrapper, list }
}

function rows(list: HTMLElement | null) {
  return [...(list?.querySelectorAll<HTMLElement>('[data-testid="component-usage-location"]') ?? [])].map(textsOf)
}

function textsOf(element: HTMLElement) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const texts: string[] = []
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent?.trim()
    if (text) {
      texts.push(text)
    }
  }
  return texts.join(' ')
}

function links(list: HTMLElement | null) {
  return [...(list?.querySelectorAll<HTMLAnchorElement>('a') ?? [])].map(a => [a.textContent?.trim(), a.getAttribute('href')])
}

async function routerEditingOn(path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:path(.*)*', meta: { cwa: { fetch: true } }, component: defineComponent({ render: () => null }) }] })
  const state = { isEditing: false }
  const guard = new NavigationGuard(router, { useStore: () => ({ state }) } as unknown as AdminStore)
  router.beforeEach(guard.adminNavigationGuardFn)
  await router.push(path)
  await router.isReady()
  state.isEditing = true
  return router
}

function fullText(badge: { element: Element }) {
  const text = (node: Node): string => node instanceof Element
    ? node.getAttribute('aria-hidden') === 'true' ? '' : [...node.childNodes].map(text).join('')
    : node.textContent ?? ''
  return text(badge.element).trim()
}

describe('ComponentUsageBadge', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.mocked(navigateTo).mockReset()
    document.body.innerHTML = ''
  })

  test('says the selected component is shared and in how many places when it is used more than once', async () => {
    vi.mocked(fetchComponentUsage).mockResolvedValue({ positionCount: 2, pageDataCount: 1, total: 3 })
    const { cwa } = mockCwa()
    const wrapper = await mountBadge()
    expect(fetchComponentUsage).toHaveBeenCalledWith(cwa, COMPONENT)
    expect(fullText(wrapper.get('[data-testid="component-usage-badge"]'))).toBe('Shared · 3 places')
  })

  test.each([
    ['used once', { positionCount: 1, pageDataCount: 0, total: 1 }],
    ['not answered', undefined],
  ])('shows nothing for a component %s', async (_label, usage) => {
    vi.mocked(fetchComponentUsage).mockResolvedValue(usage)
    mockCwa()
    const wrapper = await mountBadge()
    expect(wrapper.find('[data-testid="component-usage-badge"]').exists()).toBe(false)
  })

  test.each([
    ['a position', '/_/component_positions/p1', {}],
    ['a group', '/_/component_groups/g1', {}],
    ['a component being added', NEW_RESOURCE_IRI, {}],
    ['a component not yet saved', COMPONENT, { [COMPONENT]: { '@id': COMPONENT, '_metadata': { persisted: false } } }],
  ])('never asks for usage for %s', async (_label, iri, byId) => {
    mockCwa({ iri, byId })
    const wrapper = await mountBadge()
    expect(fetchComponentUsage).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="component-usage-badge"]').exists()).toBe(false)
  })

  test('reads usage again when another component is selected, dropping the previous answer at once', async () => {
    vi.mocked(fetchComponentUsage).mockResolvedValueOnce({ positionCount: 3, pageDataCount: 0, total: 3 })
    const { state } = mockCwa({ byId: { [COMPONENT]: { '@id': COMPONENT }, [OTHER]: { '@id': OTHER } } })
    const wrapper = await mountBadge()
    let resolveOther: (value: any) => void = () => {}
    vi.mocked(fetchComponentUsage).mockReturnValueOnce(new Promise((resolve) => {
      resolveOther = resolve
    }))
    state.iri = OTHER
    await flushPromises()
    expect(wrapper.find('[data-testid="component-usage-badge"]').exists()).toBe(false)
    resolveOther({ positionCount: 2, pageDataCount: 0, total: 2 })
    await flushPromises()
    expect(fullText(wrapper.get('[data-testid="component-usage-badge"]'))).toBe('Shared · 2 places')
    expect(vi.mocked(fetchComponentUsage).mock.calls.map(call => call[1])).toEqual([COMPONENT, OTHER])
  })

  test('an answer for a component no longer selected is ignored', async () => {
    let resolveFirst: (value: any) => void = () => {}
    vi.mocked(fetchComponentUsage).mockReturnValueOnce(new Promise((resolve) => {
      resolveFirst = resolve
    }))
    vi.mocked(fetchComponentUsage).mockResolvedValueOnce({ positionCount: 1, pageDataCount: 0, total: 1 })
    const { state } = mockCwa({ byId: { [COMPONENT]: { '@id': COMPONENT }, [OTHER]: { '@id': OTHER } } })
    const wrapper = await mountBadge()
    state.iri = OTHER
    await flushPromises()
    resolveFirst({ positionCount: 5, pageDataCount: 0, total: 5 })
    await flushPromises()
    expect(wrapper.find('[data-testid="component-usage-badge"]').exists()).toBe(false)
  })

  test('a slow answer from before the component changed never overwrites the newer one', async () => {
    let resolveFirst: (value: any) => void = () => {}
    vi.mocked(fetchComponentUsage).mockReturnValueOnce(new Promise((resolve) => {
      resolveFirst = resolve
    }))
    vi.mocked(fetchComponentUsage).mockResolvedValueOnce({ positionCount: 1, pageDataCount: 0, total: 1 })
    const { state } = mockCwa()
    const wrapper = await mountBadge()
    state.byId[COMPONENT] = { ...state.byId[COMPONENT], componentPositions: ['/_/component_positions/p1'] }
    await flushPromises()
    resolveFirst({ positionCount: 2, pageDataCount: 0, total: 2 })
    await flushPromises()
    expect(wrapper.find('[data-testid="component-usage-badge"]').exists()).toBe(false)
  })

  test('reads usage again when the component gains or loses a position, as after a clone or a removal', async () => {
    vi.mocked(fetchComponentUsage).mockResolvedValueOnce({ positionCount: 2, pageDataCount: 0, total: 2 })
    const { state } = mockCwa()
    const wrapper = await mountBadge()
    vi.mocked(fetchComponentUsage).mockResolvedValueOnce({ positionCount: 1, pageDataCount: 0, total: 1 })
    state.byId[COMPONENT] = { ...state.byId[COMPONENT], componentPositions: ['/_/component_positions/p1'] }
    await flushPromises()
    expect(fetchComponentUsage).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-testid="component-usage-badge"]').exists()).toBe(false)
  })

  test('reads nothing for a selected component the store no longer holds, as a published draft is removed before the selection moves to its live version', async () => {
    vi.mocked(fetchComponentUsage).mockResolvedValue({ positionCount: 2, pageDataCount: 0, total: 2 })
    const { state } = mockCwa()
    const wrapper = await mountBadge()
    delete state.byId[COMPONENT]
    await flushPromises()
    expect(fetchComponentUsage).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="component-usage-badge"]').exists()).toBe(false)
  })

  describe('the list of places', () => {
    test('stays a plain count, not a button, when the API sends no locations, as for a non-admin or an older bundle', async () => {
      vi.mocked(fetchComponentUsage).mockResolvedValue({ positionCount: 2, pageDataCount: 0, total: 2 })
      mockCwa()
      const wrapper = await mountBadge()
      const badge = wrapper.get('[data-testid="component-usage-badge"]')
      expect(badge.element.tagName).toBe('SPAN')
      expect(fullText(badge)).toBe('Shared · 2 places')
      expect(wrapper.find('button').exists()).toBe(false)
    })

    test('the badge is a button that opens the list when the API sends locations', async () => {
      const { wrapper, list } = await openList({ total: 2, locations: [location({ renderedOn: [page('/_/pages/a', 'Home', '/')], renderedOnCount: 1 }), location({ renderedOn: [page('/_/pages/b', 'About', '/about')], renderedOnCount: 1 })] })
      const badge = wrapper.get('[data-testid="component-usage-badge"]')
      expect(badge.element.tagName).toBe('BUTTON')
      expect(fullText(badge)).toBe('Shared · 2 places')
      expect(list).not.toBeNull()
    })

    test('as a button, the badge is the control height the CTA beside it shares, with its pill drawn inside, and draws its focus ring', async () => {
      const { wrapper } = await openList({ total: 2, locations: [location({ renderedOn: [page('/_/pages/a', 'Home', '/')], renderedOnCount: 1 }), location({ renderedOn: [page('/_/pages/b', 'About', '/about')], renderedOnCount: 1 })] })
      const badge = wrapper.get('[data-testid="component-usage-badge"]')
      expect(badge.classes()).toEqual(expect.arrayContaining(['cwa:h-control', 'cwa:pointer-coarse:h-hit', 'cwa:inline-flex', 'cwa:items-center']))
      expect(badge.get('[data-testid="component-usage-pill"]').classes()).toContain('cwa:border')
      expect(drawsFocusRing(badge.classes())).toBe(true)
      wrapper.unmount()
    })

    test.each([
      ['a button', { total: 2, locations: [location({ renderedOn: [page('/_/pages/a', 'Home', '/')], renderedOnCount: 1 }), location({ renderedOn: [page('/_/pages/b', 'About', '/about')], renderedOnCount: 1 })] }],
      ['a plain count', { positionCount: 2, pageDataCount: 0, total: 2 }],
    ])('as %s, the badge and its pill are square like the kit\'s other controls', async (_label, usage) => {
      vi.mocked(fetchComponentUsage).mockResolvedValue(usage as never)
      mockCwa()
      const wrapper = await mountBadge()
      const badge = wrapper.get('[data-testid="component-usage-badge"]')
      const drawn = [badge, ...badge.findAll('[data-testid="component-usage-pill"]')]
      expect(drawn.flatMap(each => each.classes()).filter(name => /(?:^|:)rounded/.test(name))).toEqual([])
      expect(drawn.some(each => each.classes().includes('cwa:border'))).toBe(true)
      wrapper.unmount()
    })

    test('the badge, a labelled trigger, shows its list open with its fill and the line under its label, and not once it closes, with no axe violations open', async () => {
      const { wrapper } = await openList({ total: 2, locations: [location({ renderedOn: [page('/_/pages/a', 'Home', '/')], renderedOnCount: 1 }), location({ renderedOn: [page('/_/pages/b', 'About', '/about')], renderedOnCount: 1 })] })
      const badge = wrapper.get('[data-testid="component-usage-badge"]')
      expect(drawsOpenState(badge.element)).toBe(true)
      expect(drawsOpenLine(badge.element)).toBe(true)
      expect(await axe(document.body, { rules: { region: { enabled: false } } })).toHaveNoViolations()

      await badge.trigger('click')
      await flushPromises()
      expect(drawsOpenState(badge.element)).toBe(false)
      wrapper.unmount()
    })

    test('the list is the kit\'s information popover the ⓘ opens, with its panel, padding, type and caret, never the menu surface (#461)', async () => {
      const { wrapper, list } = await openList({ total: 2, locations: [location({ renderedOn: [page('/_/pages/a', 'Apple', '/a')], renderedOnCount: 1 }), location({ renderedOn: [page('/_/pages/b', 'Banana', '/b')], renderedOnCount: 1 })] })
      expect([...list!.classList]).toEqual(expect.arrayContaining(infoPopover.split(' ')))
      expect([...list!.classList]).toEqual(expect.arrayContaining(['cwa:bg-surface-info', 'cwa:p-popover', 'cwa:text-control', 'cwa:leading-normal']))
      expect(list!.classList).not.toContain('cwa:bg-surface-menu')
      const caret = [...list!.querySelectorAll('svg')].at(-1)!
      expect(caret.getAttribute('class')).toContain('cwa:fill-surface-info')
      expect(await axe(document.body, { rules: { region: { enabled: false } } })).toHaveNoViolations()
      wrapper.unmount()
    })

    test('its title is the information popover\'s own title row, the blue ⓘ and "Used in N places" with Close, and Close shuts the list (#461)', async () => {
      const { wrapper, list } = await openList({ total: 3, locations: [location({ renderedOn: [page('/_/pages/a', 'Apple', '/a')], renderedOnCount: 1 }), location({ renderedOn: [page('/_/pages/b', 'Banana', '/b')], renderedOnCount: 1 })] })
      expect(wrapper.findComponent(InfoPopoverTitle).exists()).toBe(true)
      const glyph = list!.querySelector('[data-glyph="info"]')!
      const title = glyph.nextElementSibling!
      expect(title.textContent).toBe('Used in 3 places')
      expect(shownColour(glyph)).toBe('accent-on-info')
      expect(shownColour(title)).toBe('accent-on-info')
      expect(trimsToLetters(title)).toBe(true)
      expect(list!.getAttribute('aria-label')).toBe('Used in 3 places')
      list!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click()
      await flushPromises()
      expect(document.body.querySelector('[data-testid="component-usage-list"]')).toBeNull()
      wrapper.unmount()
    })

    test('its links and the page on screen are in the on-info colours, the counts muted on it, every line reading on the panel in both themes, and the links draw a focus ring (#461)', async () => {
      const { wrapper, list } = await openList({ total: 9, locations: [
        location({ layout: { iri: '/_/layouts/l1', reference: 'primary' } }),
        location({ pageDataProperty: 'hero', renderedOn: [page('/_/pages/a', 'Apple', '/a'), page('/_/pages/b', 'Banana', null)], renderedOnCount: 5 }),
        location({ renderedOn: [page('/_/pages/c', 'Cherry', '/c')], renderedOnCount: 1 }),
      ] }, { displayPageIri: '/_/pages/c' })
      const link = list!.querySelector('a')!
      expect(shownColour(link)).toBe('accent-on-info')
      expect(drawsFocusRing([...link.classList])).toBe(true)
      const thisPage = [...list!.querySelectorAll('span')].find(span => span.textContent === 'This page')!
      expect(shownColour(thisPage)).toBe('muted-on-info')
      const more = [...list!.querySelectorAll('li')].find(item => item.textContent?.trim() === 'and 3 more')!
      expect(shownColour(more)).toBe('muted-on-info')
      expect(shownColour(list!.querySelector('[data-testid="component-usage-more"]')!)).toBe('muted-on-info')
      const drawn = [list!, ...list!.querySelectorAll('*')].flatMap(element => [...element.classList])
      expect(drawn.filter(name => /(?:^|:)(?:rounded|border|text-(?:fg|accent-fg|stone-|sm))/.test(name))).toEqual([])
      expect(failingInk(list!)).toEqual([])
      wrapper.unmount()
    })

    test('lists the places in the order the API returns them, without re-sorting', async () => {
      const { list } = await openList({ total: 3, locations: [
        location({ renderedOn: [page('/_/pages/z', 'Zebra', '/z')], renderedOnCount: 1 }),
        location({ renderedOn: [page('/_/pages/a', 'Apple', '/a')], renderedOnCount: 1 }),
        location({ renderedOn: [page('/_/pages/m', 'Mango', null)], renderedOnCount: 1 }),
      ] })
      expect(rows(list)).toEqual(['Zebra', 'Apple', 'Mango'])
    })

    test('a layout use names the layout and says it is on every page using it, with no link', async () => {
      const { list } = await openList({ total: 2, locations: [
        location({ layout: { iri: '/_/layouts/l1', reference: 'primary' } }),
        location({ renderedOn: [page('/_/pages/a', 'Apple', '/a')], renderedOnCount: 1 }),
      ] })
      expect(rows(list)[0]).toBe('Layout: primary on every page using it')
      expect(links(list)).toEqual([['Apple', '/a']])
    })

    test('each page a use renders on is linked to its route, and a page without a route is listed unlinked', async () => {
      const { list } = await openList({ total: 2, locations: [
        location({ renderedOn: [page('/_/pages/a', 'Apple', '/a'), page('/page_data/b', 'Banana', '/fruit/b'), page('/_/pages/t', 'Fruit template', null)], renderedOnCount: 3 }),
        location({ renderedOn: [page('/_/pages/u', 'Unrouted', null)], renderedOnCount: 1 }),
      ] })
      expect(links(list)).toEqual([['Apple', '/a'], ['Banana', '/fruit/b']])
      expect(rows(list)).toEqual(['Apple Banana Fruit template', 'Unrouted'])
    })

    test('a page with no title is named by its route', async () => {
      const { list } = await openList({ total: 2, locations: [
        location({ renderedOn: [page('/_/pages/a', null, '/a')], renderedOnCount: 1 }),
        location({ renderedOn: [page('/_/pages/b', null, null)], renderedOnCount: 1 }),
      ] })
      expect(rows(list)).toEqual(['/a', 'Untitled page'])
    })

    test('marks the page on screen as this page, unlinked', async () => {
      const { list } = await openList({ total: 2, locations: [
        location({ renderedOn: [page('/_/pages/a', 'Apple', '/a')], renderedOnCount: 1 }),
        location({ renderedOn: [page('/_/pages/b', 'Banana', '/b')], renderedOnCount: 1 }),
      ] }, { displayPageIri: '/_/pages/b' })
      expect(rows(list)).toEqual(['Apple', 'Banana This page'])
      expect(links(list)).toEqual([['Apple', '/a']])
    })

    test('says how many more pages a use renders on beyond those listed', async () => {
      const { list } = await openList({ total: 2, locations: [
        location({ renderedOn: [page('/_/pages/a', 'Apple', '/a'), page('/_/pages/b', 'Banana', '/b')], renderedOnCount: 25 }),
        location({ renderedOn: [page('/_/pages/c', 'Cherry', '/c')], renderedOnCount: 1 }),
      ] })
      expect(rows(list)).toEqual(['Apple Banana and 23 more', 'Cherry'])
    })

    test('ends with how many more places there are beyond those listed', async () => {
      const { list } = await openList({ total: 52, locations: [
        location({ renderedOn: [page('/_/pages/a', 'Apple', '/a')], renderedOnCount: 1 }),
        location({ renderedOn: [page('/_/pages/b', 'Banana', '/b')], renderedOnCount: 1 }),
      ] })
      expect(list?.querySelector('[data-testid="component-usage-more"]')?.textContent?.trim()).toBe('and 50 more places')
    })

    test('says nothing more when every place is listed', async () => {
      const { list } = await openList({ total: 2, locations: [
        location({ renderedOn: [page('/_/pages/a', 'Apple', '/a')], renderedOnCount: 1 }),
        location({ renderedOn: [page('/_/pages/b', 'Banana', '/b')], renderedOnCount: 1 }),
      ] })
      expect(list?.querySelector('[data-testid="component-usage-more"]')).toBeNull()
      expect(list?.textContent).not.toContain('more')
    })

    test('a dynamic position\'s fallback is labelled as the template\'s default for that slot', async () => {
      const { list } = await openList({ total: 2, locations: [
        location({ pageDataProperty: 'heroComponent', renderedOn: [page('/page_data/a', 'Article A', '/blog/a'), page('/_/pages/t', 'Blog template', null)], renderedOnCount: 2 }),
        location({ renderedOn: [page('/_/pages/b', 'Banana', '/b')], renderedOnCount: 1 }),
      ] })
      expect(rows(list)[0]).toBe('Template default for heroComponent Article A Blog template')
    })

    test('following a link while editing navigates past the editing guard, as Visit does, and closes the list', async () => {
      const router = await routerEditingOn('/start')
      vi.mocked(navigateTo).mockImplementation(to => router.push(to as any) as any)
      const { list } = await openList({ total: 2, locations: [
        location({ renderedOn: [page('/_/pages/a', 'Apple', '/a')], renderedOnCount: 1 }),
        location({ renderedOn: [page('/_/pages/b', 'Banana', '/b')], renderedOnCount: 1 }),
      ] })
      list?.querySelector<HTMLAnchorElement>('a[href="/b"]')?.click()
      await flushPromises()
      expect(navigateTo).toHaveBeenCalledTimes(1)
      expect(router.currentRoute.value.fullPath).toBe('/b')
      expect(document.body.querySelector('[data-testid="component-usage-list"]')).toBeNull()
    })

    test('the editing guard in that test is live: a plain push while editing is blocked', async () => {
      const router = await routerEditingOn('/start')
      await router.push('/b')
      expect(router.currentRoute.value.fullPath).toBe('/start')
    })
  })

  test('below sm the badge is a share glyph and the count, and its accessible name stays the full text (#460)', async () => {
    vi.mocked(fetchComponentUsage).mockResolvedValue({ positionCount: 2, pageDataCount: 0, total: 2 })
    mockCwa()
    const wrapper = await mountBadge()
    const badge = wrapper.get('[data-testid="component-usage-badge"]')
    const compact = badge.get('[data-testid="component-usage-compact"]')

    expect(compact.attributes('aria-hidden')).toBe('true')
    expect(compact.classes()).toContain('cwa:sm:hidden')
    expect(compact.find('svg').exists()).toBe(true)
    expect(compact.text()).toBe('2')
    const full = badge.findAll('span').find(span => span.classes().includes('cwa:sr-only'))!
    expect(full.text()).toBe('Shared · 2 places')
    expect(full.classes()).toContain('cwa:sm:not-sr-only')
  })
})
