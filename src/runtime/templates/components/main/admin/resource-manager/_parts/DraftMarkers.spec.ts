// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, nextTick, reactive, ref } from 'vue'
import type { Ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import DraftMarkers from './DraftMarkers.vue'
import * as cwaComposable from '#cwa/composables/cwa'
import { registerInstance, unregisterInstance } from '#cwa/admin/editing/manageable-instances'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { axe } from '../../../../../../../../test/utils/axe'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'
import { elementAt } from '../../../../../../../../test/utils/element-at'
import { fakeAdmin } from '../../../../../../../../test/utils/fake-admin'

const app = vi.hoisted(() => ({ container: undefined as HTMLElement | undefined }))

vi.mock('#app/nuxt', async importOriginal => ({
  ...await importOriginal<typeof import('#app/nuxt')>(),
  useNuxtApp: () => ({ vueApp: { _container: app.container } }),
}))

const LIVE = '/component/html_contents/live'
const DRAFT = '/component/html_contents/draft'
const PLAIN = '/component/collections/plain'
const POSITION = '/_/component_positions/1'
const GROUP = '/_/component_groups/1'
const UNSCHEDULED_TEXT = 'Draft. Visitors don\'t see this version.'

type Publishable = { published: boolean, publishedAt?: string }

function focusableAt(top: number, parent: HTMLElement = document.body) {
  const element = elementAt({ top, left: 20, right: 220, bottom: top + 50 }, parent)
  element.tabIndex = 0
  return element
}

function setup(selected?: { iri: string, domElements: Ref<HTMLElement[]> }) {
  const { admin } = fakeAdmin()
  const state = reactive({
    selected,
    publishable: { [LIVE]: { published: true, publishedAt: '2020-01-01T00:00:00.000Z' }, [DRAFT]: { published: false }, [PLAIN]: undefined, [POSITION]: { published: false } } as Record<string, Publishable | undefined>,
  })
  const selectFromModule = vi.fn((dispatch: () => void) => dispatch())
  const cwa = {
    services: new CwaServices(),
    admin: {
      ...admin,
      resourceStackManager: { currentStackItem: computed(() => state.selected), selectFromModule },
    },
    resources: {
      getResource: (iri: string) => computed(() => iri in state.publishable ? { data: { '@id': iri, '_metadata': { publishable: state.publishable[iri] } } } : undefined),
      displayPageIri: computed(() => '/_/pages/home'),
      isLoading: computed(() => false),
    },
  } as unknown as Cwa
  vi.spyOn(cwaComposable, 'useCwa').mockReturnValue(cwa)
  return { cwa, state, selectFromModule, admin }
}

const dots = () => [...document.querySelectorAll<HTMLElement>('[data-testid="draft-marker"]')]
const tooltip = () => document.querySelector('[data-testid="draft-marker-tooltip"]')
const descriptionOf = (element: Element) => document.getElementById(element.getAttribute('aria-describedby') ?? '')?.textContent

let wrapper: ReturnType<typeof mount> | undefined

function setPageWidth(width: number) {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(width)
}

async function mountMarkers() {
  wrapper = mount(DraftMarkers, { attachTo: document.body })
  await flushPromises()
}

describe('DraftMarkers (#531)', () => {
  beforeEach(() => {
    setPageWidth(1280)
    app.container = document.createElement('div')
    document.body.appendChild(app.container)
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  test('marks a component shown as a draft on its top right corner, in the app\'s own container, and never a live one, one that is not publishable or a position', async () => {
    const { cwa } = setup()
    registerInstance(cwa, LIVE, ref([focusableAt(0)]))
    registerInstance(cwa, PLAIN, ref([focusableAt(100)]))
    registerInstance(cwa, POSITION, ref([focusableAt(200)]))
    registerInstance(cwa, DRAFT, ref([focusableAt(300)]))
    await mountMarkers()

    expect(dots().map(dot => dot.getAttribute('style'))).toEqual(['top: 307px; left: 220px;'])
    expect(app.container!.contains(dots()[0]!)).toBe(true)
    expect(dots()[0]!.classList).toContain('cwa:bg-warning')
  })

  test.each([220, 150])('a component reaching the page\'s right edge, or past it, holds its whole dot, so a dot never widens the page: page %ipx wide', async (width) => {
    const { cwa } = setup()
    setPageWidth(width)
    registerInstance(cwa, DRAFT, ref([focusableAt(0)]))
    await mountMarkers()

    expect(dots()[0]!.style.left).toBe('213px')
  })

  test('the draft state is the component\'s own description for a screen reader, with no extra tab stop, and goes with the dot', async () => {
    const { cwa, state } = setup()
    const draft = focusableAt(0)
    draft.setAttribute('role', 'group')
    draft.setAttribute('aria-label', 'Rich text component')
    registerInstance(cwa, DRAFT, ref([draft]))
    await mountMarkers()

    expect(descriptionOf(draft)).toBe(UNSCHEDULED_TEXT)
    expect(app.container!.querySelectorAll('[tabindex], button, a')).toHaveLength(0)
    expect(await axe(document.body)).toHaveNoViolations()

    state.publishable[DRAFT] = { published: true }
    await flushPromises()
    expect(dots()).toHaveLength(0)
    expect(draft.hasAttribute('aria-describedby')).toBe(false)
  })

  test('keeps a description the app gave the component', async () => {
    const { cwa } = setup()
    const draft = focusableAt(0)
    draft.setAttribute('aria-describedby', 'app-text')
    registerInstance(cwa, DRAFT, ref([draft]))
    await mountMarkers()
    wrapper!.unmount()

    expect(draft.getAttribute('aria-describedby')).toBe('app-text')
  })

  test.each(['2999-01-02T10:00:00.000Z', '2001-01-02T10:00:00.000Z'])('a draft the API has not published names its date, whatever the browser clock says: %s', async (publishedAt) => {
    const { cwa, state } = setup()
    state.publishable[DRAFT] = { published: false, publishedAt }
    const draft = focusableAt(0)
    registerInstance(cwa, DRAFT, ref([draft]))
    await mountMarkers()

    expect(descriptionOf(draft)).toBe(`Draft, scheduled to go live on ${formatDateTime(publishedAt)}.`)
  })

  test('a scheduled draft\'s dot is the clock\'s blue, still and not orange, and an unscheduled draft\'s stays orange', async () => {
    const { cwa, state } = setup()
    state.publishable[DRAFT] = { published: false, publishedAt: '2999-01-02T10:00:00.000Z' }
    registerInstance(cwa, DRAFT, ref([elementAt(0)]))
    await mountMarkers()

    const scheduled = dots()[0]!
    expect(scheduled.classList).toContain('cwa:bg-accent-fg')
    expect(scheduled.classList).not.toContain('cwa:bg-warning')
    expect([...scheduled.classList].some(name => name.includes('animate'))).toBe(false)
    expect(scheduled.dataset.scheduled).toBe('true')

    state.publishable[DRAFT] = { published: false }
    await flushPromises()
    expect(dots()[0]!.classList).toContain('cwa:bg-warning')
    expect(dots()[0]!.dataset.scheduled).toBeUndefined()
  })

  test('the selected component has no dot, whether it or its position is selected, and its other copies and a selected group\'s components keep theirs', async () => {
    const selected = ref([focusableAt(0)])
    const { cwa, state } = setup({ iri: DRAFT, domElements: selected })
    registerInstance(cwa, DRAFT, selected)
    registerInstance(cwa, DRAFT, ref([focusableAt(100)]))
    await mountMarkers()
    expect(dots().map(dot => dot.style.top)).toEqual(['107px'])

    state.selected = { iri: POSITION, domElements: selected } as never
    await nextTick()
    expect(dots()).toHaveLength(1)

    state.selected = { iri: GROUP, domElements: selected } as never
    await nextTick()
    expect(dots()).toHaveLength(2)

    state.selected = undefined
    await nextTick()
    expect(dots()).toHaveLength(2)
  })

  test('follows the version on screen: the first edit swaps the live component for its draft, and showing the published version or deleting the draft swaps it back', async () => {
    const { cwa } = setup()
    const elements = ref([focusableAt(0)])
    registerInstance(cwa, LIVE, elements)
    await mountMarkers()
    expect(dots()).toHaveLength(0)

    unregisterInstance(cwa, LIVE, elements)
    registerInstance(cwa, DRAFT, elements)
    await nextTick()
    expect(dots()).toHaveLength(1)

    unregisterInstance(cwa, DRAFT, elements)
    registerInstance(cwa, LIVE, elements)
    await nextTick()
    expect(dots()).toHaveLength(0)
  })

  test('a draft hidden by the page, or cut off by a scrolling or collapsed parent, has no dot until it shows', async () => {
    const { cwa, admin } = setup()
    const hidden = focusableAt(0)
    hidden.style.display = 'none'
    const panel = document.createElement('div')
    panel.style.overflow = 'hidden'
    let panelBottom = 100
    panel.getBoundingClientRect = () => ({ top: 100, left: 0, right: 400, bottom: panelBottom }) as DOMRect
    document.body.appendChild(panel)
    registerInstance(cwa, DRAFT, ref([hidden]))
    registerInstance(cwa, DRAFT, ref([focusableAt(100, panel)]))
    await mountMarkers()
    expect(dots()).toHaveLength(0)

    panelBottom = 200
    panel.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await nextTick()
    expect(dots().map(dot => dot.style.top)).toEqual(['107px'])

    hidden.style.display = ''
    admin.redrawFocus()
    await nextTick()
    expect(dots()).toHaveLength(2)
  })

  test('hovering the dot with a mouse says it is a draft and hovers its component, so the hover outline shows which one it marks, and the tooltip goes when the draft does', async () => {
    const { cwa, state } = setup()
    const draft = focusableAt(0)
    registerInstance(cwa, DRAFT, ref([draft]))
    await mountMarkers()
    const componentHovered = vi.fn()
    draft.addEventListener('mouseover', componentHovered)

    dots()[0]!.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'touch' }))
    await flushPromises()
    expect(tooltip()).toBeNull()
    expect(componentHovered).not.toHaveBeenCalled()

    dots()[0]!.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    await flushPromises()
    expect(tooltip()?.textContent).toContain(UNSCHEDULED_TEXT)
    expect(componentHovered).toHaveBeenCalledTimes(1)

    state.publishable[DRAFT] = { published: true }
    await flushPromises()
    expect(tooltip()).toBeNull()
  })

  test('a click selects the marked component as a click on it would, and a right-click opens its stack at the pointer', async () => {
    const { cwa, selectFromModule } = setup()
    const draft = focusableAt(0)
    registerInstance(cwa, DRAFT, ref([draft]))
    await mountMarkers()
    const clicked = vi.fn()
    const opened = vi.fn((event: MouseEvent) => event.preventDefault())
    draft.addEventListener('click', clicked)
    draft.addEventListener('contextmenu', opened)

    dots()[0]!.click()
    expect(selectFromModule).toHaveBeenCalledTimes(1)
    expect(clicked).toHaveBeenCalledTimes(1)

    const rightClick = new MouseEvent('contextmenu', { clientX: 12, clientY: 34, bubbles: true, cancelable: true })
    dots()[0]!.dispatchEvent(rightClick)
    expect(opened).toHaveBeenCalledWith(expect.objectContaining({ clientX: 12, clientY: 34 }))
    expect(rightClick.defaultPrevented).toBe(true)
  })

  test('leaves nothing behind when edit mode ends', async () => {
    const { cwa, admin } = setup()
    const stopRedraw = vi.fn()
    admin.onRedrawFocus.mockReturnValueOnce(stopRedraw)
    const draft = focusableAt(0)
    registerInstance(cwa, DRAFT, ref([draft]))
    await mountMarkers()
    expect(admin.onRedrawFocus).toHaveBeenCalledTimes(1)

    wrapper!.unmount()
    expect(dots()).toHaveLength(0)
    expect(draft.hasAttribute('aria-describedby')).toBe(false)
    expect(stopRedraw).toHaveBeenCalledTimes(1)
  })
})
