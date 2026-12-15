// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, reactive, ref, shallowRef } from 'vue'
import type { Ref } from 'vue'
import mitt from 'mitt'
import { flushPromises, mount } from '@vue/test-utils'
import HoverOutline from './HoverOutline.vue'
import InfoTooltip from '#cwa/templates/components/core/ui/InfoTooltip.vue'
import * as cwaComposable from '#cwa/composables/public/cwa'
import { registerInstance, unregisterInstance } from '#cwa/admin/editing/manageable-instances'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'
import type { CwaToastOptions } from '#cwa/admin/saving/toaster'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'

const appContainer = vi.hoisted(() => ({ element: undefined as HTMLElement | undefined }))
vi.mock('#app/nuxt', async importOriginal => ({
  ...await importOriginal<typeof import('#app/nuxt')>(),
  useNuxtApp: () => ({ vueApp: { _container: appContainer.element } }),
}))

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }))
vi.mock('#cwa/composables/public/cwa-toast', () => ({ useCwaToast: () => toast }))

const GROUP = '/_/component_groups/g'
const NAMES = ['a', 'b', 'c']
const positionOf = (name: string) => `/_/component_positions/${name}`
const componentOf = (name: string) => `/component/html_contents/${name}`

const registered: Array<[Cwa, string, Ref<HTMLElement[]>]> = []
const originalMatchMedia = window.matchMedia
let wrapper: ReturnType<typeof mount> | undefined

type Rect = { left: number, top: number, width: number, height: number }

function elementAt({ left, top, width, height }: Rect, parent: HTMLElement) {
  const element = document.createElement('div')
  element.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect
  element.animate = vi.fn(() => ({ finished: Promise.resolve() })) as any
  parent.appendChild(element)
  return element
}

async function setup(options: { names?: string[], rect?: (index: number) => Rect, layout?: boolean, dynamic?: string, canPublish?: boolean } = {}) {
  const names = options.names ?? NAMES
  const rect = options.rect ?? (index => ({ left: 0, top: index * 100, width: 400, height: 100 }))
  const container = document.body.appendChild(document.createElement('div'))
  appContainer.element = container
  const area = container.appendChild(document.createElement('div'))
  options.layout || area.setAttribute('data-cwa-page-area', '')
  const state = reactive({ order: names.map(positionOf) })
  const currentStackItem = shallowRef<{ iri: string, domElements: Ref<HTMLElement[]> }>()
  const isEditingLayout = ref(false)
  const isDataPage = ref(false)
  const displayPageIri = ref('/_/pages/home')
  const eventBus = mitt<any>()
  const reorder = vi.fn(({ positionIri, location }: { positionIri: string, location: number }) => {
    const order = state.order.filter(iri => iri !== positionIri)
    order.splice(location - 1, 0, positionIri)
    state.order = order
  })
  eventBus.on('reorder', reorder)
  const refreshComponentGroupOrder = vi.fn(async () => {})
  const queueComponentGroupWrite = vi.fn((_group: string, write: () => Promise<void>) => write())
  const cwa = {
    services: new CwaServices(),
    auth: { user: { '@id': '/_/users/admin' }, canPublish: computed(() => options.canPublish ?? true) },
    admin: {
      eventBus,
      emitRedraw: vi.fn(),
      resourceStackManager: { currentStackItem, isEditingLayout, selectFromModule: vi.fn((dispatch: () => void) => dispatch()) },
    },
    resources: {
      displayPageIri,
      isDataPage,
      findAllPublishableIris: (iri: string) => [iri],
      getOrderedPositionsForGroup: (iri: string) => iri === GROUP ? state.order : undefined,
      getResource: (iri: string) => computed(() => {
        const name = iri.split('/').at(-1)!
        return iri.startsWith('/_/')
          ? { data: { componentGroup: GROUP, component: componentOf(name), _metadata: { isDynamicPosition: name === options.dynamic } } }
          : { data: { '@type': 'HtmlContent' } }
      }),
    },
    resourcesManager: { queueComponentGroupWrite, refreshComponentGroupOrder },
  } as unknown as Cwa
  vi.spyOn(cwaComposable, 'useCwa').mockReturnValue(cwa)
  const add = (iri: string, element: HTMLElement) => {
    const elements = ref([element])
    registerInstance(cwa, iri, elements)
    registered.push([cwa, iri, elements])
    return elements
  }
  const elements = Object.fromEntries(names.map((name, index) => {
    const element = elementAt(rect(index), area)
    add(positionOf(name), element)
    add(componentOf(name), element)
    return [name, element]
  })) as Record<string, HTMLElement>
  wrapper = mount(HoverOutline)
  await flushPromises()
  return { cwa, area, state, elements, add, reorder, currentStackItem, isEditingLayout, isDataPage, displayPageIri, refreshComponentGroupOrder, queueComponentGroupWrite }
}

const find = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const handle = () => find('move-handle')

async function hover(target: Element) {
  target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
  await flushPromises()
}

function pointer(type: string, x: number, y: number) {
  return new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, button: 0, pointerType: 'mouse' })
}

async function drag(element: HTMLElement, x: number, y: number) {
  await hover(element)
  const from = element.getBoundingClientRect()
  handle()!.dispatchEvent(pointer('pointerdown', from.right - 20, from.top + 30))
  document.body.dispatchEvent(pointer('pointermove', x, y))
  await flushPromises()
}

async function drop(x: number, y: number) {
  document.body.dispatchEvent(pointer('pointerup', x, y))
  await flushPromises()
}

const lastToast = () => toast.show.mock.lastCall![0] as CwaToastOptions

beforeEach(() => {
  window.matchMedia = vi.fn((query: string) => ({ matches: query === '(hover: hover) and (pointer: fine)' }) as MediaQueryList)
})

afterEach(async () => {
  wrapper?.unmount()
  wrapper = undefined
  registered.splice(0).forEach(([cwa, iri, elements]) => unregisterInstance(cwa, iri, elements))
  vi.useRealTimers()
  await new Promise(resolve => setTimeout(resolve, 0))
  window.matchMedia = originalMatchMedia
  document.body.innerHTML = ''
  toast.show.mockReset()
  toast.dismiss.mockReset()
  vi.restoreAllMocks()
})

describe('the move handle', () => {
  test('shows on the component under the pointer, in the app\'s container, out of the tab order and the accessibility tree', async () => {
    const { elements } = await setup()
    expect(handle()).toBeNull()
    await hover(elements.b!)
    expect(handle()!.dataset.side).toBe('inside')
    expect(handle()!.style.top).toBe('122px')
    expect(appContainer.element!.contains(handle())).toBe(true)
    expect(handle()!.getAttribute('aria-hidden')).toBe('true')
    expect(handle()!.matches('button, [tabindex]')).toBe(false)
  })

  test('says Drag to reorder while the pointer is on it, and no longer once pressed', async () => {
    const { elements } = await setup()
    await hover(elements.a!)
    handle()!.dispatchEvent(pointer('pointerenter', 380, 30))
    await flushPromises()
    expect(find('move-handle-tooltip')?.textContent).toContain('Drag to reorder')
    handle()!.dispatchEvent(pointer('pointerdown', 380, 30))
    await flushPromises()
    expect(find('move-handle-tooltip')).toBeNull()
  })

  test('its tooltip stays while the pointer moves from the handle onto it, so it can be read (#667)', async () => {
    const { elements } = await setup()
    await hover(elements.a!)
    handle()!.dispatchEvent(pointer('pointerenter', 380, 30))
    await flushPromises()
    handle()!.dispatchEvent(pointer('pointerleave', 380, 30))
    const tip = find('move-handle-tooltip')!
    tip.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    tip.dispatchEvent(pointer('pointerenter', 380, 10))
    await new Promise(resolve => setTimeout(resolve, 250))
    await flushPromises()

    expect(handle()).not.toBeNull()
    expect(find('move-handle-tooltip')?.textContent).toContain('Drag to reorder')
  })

  test('for someone who cannot publish it shows, disabled, saying who can reorder, and never drags (#634)', async () => {
    const { elements, reorder } = await setup({ canPublish: false })
    await hover(elements.a!)
    expect(handle()!.dataset.disabled).toBe('true')
    handle()!.dispatchEvent(pointer('pointerenter', 380, 30))
    await flushPromises()
    expect(find('move-handle-tooltip')?.textContent).toContain('Someone who can publish needs to do this.')
    await drag(elements.a!, 200, 250)
    expect(find('move-drop-line')).toBeNull()
    await drop(200, 250)
    expect(reorder).not.toHaveBeenCalled()
  })

  test('never shows on the selected component, even under the pointer', async () => {
    const { elements, currentStackItem } = await setup()
    currentStackItem.value = { iri: componentOf('a'), domElements: ref([elements.a!]) }
    await hover(elements.a!)
    expect(handle()).toBeNull()
    await hover(elements.b!)
    expect(handle()).not.toBeNull()
  })

  test('never shows in clone or move mode', async () => {
    const { cwa, elements } = await setup()
    useCloneMode(cwa).start(componentOf('c'))
    await hover(elements.a!)
    expect(find('hover-outline')).not.toBeNull()
    expect(handle()).toBeNull()
    useCloneMode(cwa).end()
  })

  test('never shows on a page data slot, while the components beside it have one', async () => {
    const { elements } = await setup({ dynamic: 'a' })
    await hover(elements.a!)
    expect(handle()).toBeNull()
    await hover(elements.b!)
    expect(handle()).not.toBeNull()
  })

  test('a component alone in its group has none, and never its parent\'s', async () => {
    const { elements, add, cwa } = await setup()
    const inner = elementAt({ left: 10, top: 10, width: 200, height: 60 }, elements.a!)
    const getOrdered = cwa.resources.getOrderedPositionsForGroup
    const getResource = cwa.resources.getResource
    ;(cwa.resources as any).getOrderedPositionsForGroup = (iri: string) => iri === '/_/component_groups/inner' ? [positionOf('inner')] : (getOrdered as any)(iri)
    ;(cwa.resources as any).getResource = (iri: string) => iri === positionOf('inner') ? computed(() => ({ data: { componentGroup: '/_/component_groups/inner', component: componentOf('inner') } })) : getResource.call(cwa.resources, iri)
    add(positionOf('inner'), inner)
    add(componentOf('inner'), inner)
    await hover(inner)
    expect(find('hover-outline')).not.toBeNull()
    expect(handle()).toBeNull()
  })

  test('a layout component has one only while the layout is being edited, and a page component only while the page is', async () => {
    const layout = await setup({ layout: true })
    await hover(layout.elements.a!)
    expect(handle()).toBeNull()
    layout.isEditingLayout.value = true
    await flushPromises()
    expect(handle()).not.toBeNull()
    wrapper!.unmount()
    const page = await setup()
    page.isEditingLayout.value = true
    await hover(page.elements.a!)
    expect(handle()).toBeNull()
  })

  test('on a data page a component of the template\'s own groups, which cannot be selected there, has none', async () => {
    const { elements, isDataPage } = await setup()
    isDataPage.value = true
    await hover(elements.a!)
    expect(handle()).toBeNull()
  })

  test('a marked page field under the pointer is the target, so there is no handle', async () => {
    const { elements } = await setup()
    const title = elements.a!.parentElement!.appendChild(document.createElement('h1'))
    title.setAttribute('data-cwa-page-field', 'title')
    title.appendChild(elements.a!)
    await hover(title)
    expect(handle()).toBeNull()
    await hover(elements.a!)
    expect(handle()).not.toBeNull()
  })

  test('a click on it selects the component, and a right-click opens the component\'s menu', async () => {
    const { elements, cwa } = await setup()
    const clicked = vi.fn()
    const menu = vi.fn((event: MouseEvent) => event.preventDefault())
    const page = vi.fn()
    elements.b!.addEventListener('click', clicked)
    elements.b!.addEventListener('contextmenu', menu)
    appContainer.element!.addEventListener('click', event => event.target === handle() && page())
    await hover(elements.b!)
    handle()!.dispatchEvent(pointer('pointerdown', 380, 130))
    handle()!.dispatchEvent(pointer('pointerup', 380, 130))
    handle()!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(clicked).toHaveBeenCalledOnce()
    expect(page).not.toHaveBeenCalled()
    expect(cwa.admin.resourceStackManager.selectFromModule).toHaveBeenCalledOnce()
    const contextmenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    handle()!.dispatchEvent(contextmenu)
    expect(menu).toHaveBeenCalledOnce()
    expect(contextmenu.defaultPrevented).toBe(true)
  })

  describe('outside a small link', () => {
    const row = (index: number) => ({ left: index * 80, top: 100, width: 50, height: 24 })

    test('stays for 200 ms after the pointer leaves the link, and for as long as the pointer is on it', async () => {
      const { elements, area } = await setup({ rect: row })
      vi.useFakeTimers()
      await hover(elements.a!)
      expect(handle()!.dataset.side).toBe('below')
      expect(handle()!.style.top).toBe('124px')
      expect(handle()!.style.paddingTop).toBe('10px')
      await hover(area)
      await vi.advanceTimersByTimeAsync(199)
      expect(handle()).not.toBeNull()
      await hover(handle()!)
      await vi.advanceTimersByTimeAsync(1000)
      expect(handle()).not.toBeNull()
      await hover(area)
      await vi.advanceTimersByTimeAsync(200)
      expect(handle()).toBeNull()
    })

    test('its tooltip opens away from the link, never over it', async () => {
      const { elements } = await setup({ rect: row })
      await hover(elements.a!)
      expect(wrapper!.findComponent(InfoTooltip).props('side')).toBe('bottom')
    })

    test('on the way past another link the one left last wins after the 200 ms', async () => {
      const { elements } = await setup({ rect: row })
      vi.useFakeTimers()
      await hover(elements.a!)
      await hover(elements.b!)
      await vi.advanceTimersByTimeAsync(150)
      await hover(elements.c!)
      await vi.advanceTimersByTimeAsync(50)
      expect(find('hover-outline')!.style.left).toBe('160px')
    })
  })
})

describe('dragging by the move handle', () => {
  test('shows one drop line and a ghost of the component at its own size, dims the component, hides the outline and the markers, and moves nothing until the drop', async () => {
    const { elements, reorder } = await setup()
    await drag(elements.a!, 100, 260)
    expect(find('move-drop-line')!.dataset.direction).toBe('horizontal')
    expect([find('drag-ghost')!.style.width, find('drag-ghost')!.style.height]).toEqual(['400px', '100px'])
    expect(elements.a!.hasAttribute('data-cwa-reorder-held')).toBe(true)
    expect(document.documentElement.hasAttribute('data-cwa-reordering')).toBe(true)
    expect(find('hover-outline')).toBeNull()
    expect(reorder).not.toHaveBeenCalled()
    await drop(100, 260)
    expect(reorder).toHaveBeenCalledExactlyOnceWith({ positionIri: positionOf('a'), location: 3 })
    expect(find('move-drop-line')).toBeNull()
    expect(find('drag-ghost')).toBeNull()
    expect(elements.a!.hasAttribute('data-cwa-reorder-held')).toBe(false)
    expect(document.documentElement.hasAttribute('data-cwa-reordering')).toBe(false)
  })

  test('the handle stays in the page while the pointer passes over other components, so the drag is never cut off', async () => {
    const { elements } = await setup()
    await drag(elements.a!, 100, 260)
    const held = handle()
    await hover(elements.c!)
    expect(handle()).toBe(held)
    expect(find('drag-ghost')).not.toBeNull()
  })

  test('its tooltip stays away while dragging, though capturing the pointer enters the handle again', async () => {
    const { elements } = await setup()
    await drag(elements.a!, 100, 260)
    handle()!.dispatchEvent(pointer('pointerenter', 100, 260))
    await flushPromises()
    expect(find('move-handle-tooltip')).toBeNull()
  })

  test('a quick flick, which reaches the next component before the drag has started, still drags', async () => {
    const { elements, reorder } = await setup()
    await hover(elements.a!)
    handle()!.dispatchEvent(pointer('pointerdown', 380, 30))
    await hover(elements.c!)
    document.body.dispatchEvent(pointer('pointermove', 100, 260))
    await flushPromises()
    expect(find('drag-ghost')).not.toBeNull()
    await drop(100, 260)
    expect(reorder).toHaveBeenCalledExactlyOnceWith({ positionIri: positionOf('a'), location: 3 })
    await hover(elements.b!)
    expect(find('hover-outline')!.style.top).toBe('100px')
  })

  test('Escape puts everything back and changes nothing', async () => {
    const { elements, reorder } = await setup()
    await drag(elements.a!, 100, 260)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await drop(100, 260)
    expect(reorder).not.toHaveBeenCalled()
    expect(toast.show).not.toHaveBeenCalled()
    expect(find('drag-ghost')).toBeNull()
    expect(elements.a!.hasAttribute('data-cwa-reorder-held')).toBe(false)
    expect(document.documentElement.hasAttribute('data-cwa-reordering')).toBe(false)
  })

  test('a group shown twice is measured where it is being dragged, not in its hidden copy', async () => {
    const { elements, add, area } = await setup()
    const copy = document.createElement('div')
    area.before(copy)
    for (const name of NAMES) {
      const hidden = elementAt({ left: 0, top: 0, width: 0, height: 0 }, copy)
      add(positionOf(name), hidden)
    }
    registered.filter(([, iri]) => iri.startsWith('/_/')).slice(0, 3).forEach(([cwa, iri, instance]) => {
      unregisterInstance(cwa, iri, instance)
      registerInstance(cwa, iri, instance)
    })
    await drag(elements.a!, 100, 260)
    expect(find('move-drop-line')!.style.top).toBe('304.5px')
  })

  test('after the drop the moved components slide to their places, and with reduced motion nothing animates', async () => {
    const { elements } = await setup()
    await drag(elements.a!, 100, 260)
    const at = (element: HTMLElement, top: number) => {
      element.getBoundingClientRect = () => ({ left: 0, right: 400, top, bottom: top + 100, width: 400, height: 100 }) as DOMRect
    }
    document.body.dispatchEvent(pointer('pointerup', 100, 260))
    at(elements.a!, 200)
    at(elements.b!, 0)
    await flushPromises()
    expect(elements.b!.animate).toHaveBeenCalledWith([{ translate: '0px 100px' }, { translate: '0px 0px' }], expect.objectContaining({ duration: 200, composite: 'add' }))
    expect(elements.c!.animate).not.toHaveBeenCalled()

    vi.mocked(elements.a!.animate).mockClear()
    window.matchMedia = vi.fn(() => ({ matches: true }) as MediaQueryList)
    await drag(elements.a!, 100, 20)
    document.body.dispatchEvent(pointer('pointerup', 100, 20))
    at(elements.a!, 0)
    await flushPromises()
    expect(elements.a!.animate).not.toHaveBeenCalled()
  })

  test('unmounting mid-drag (leaving edit mode) leaves nothing behind', async () => {
    const { elements, reorder } = await setup()
    await drag(elements.a!, 100, 260)
    wrapper!.unmount()
    await drop(100, 260)
    expect(reorder).not.toHaveBeenCalled()
    expect(elements.a!.hasAttribute('data-cwa-reorder-held')).toBe(false)
    expect(document.documentElement.hasAttribute('data-cwa-reordering')).toBe(false)
  })
})

describe('undoing a drop', () => {
  async function dropped() {
    const context = await setup()
    await drag(context.elements.a!, 100, 260)
    await drop(100, 260)
    expect(context.state.order).toEqual(['b', 'c', 'a'].map(positionOf))
    context.reorder.mockClear()
    return context
  }

  test('a toast offers Undo for 10 seconds, which re-reads the saved order in the group\'s queue and then moves the component back', async () => {
    const { reorder, state, queueComponentGroupWrite, refreshComponentGroupOrder } = await dropped()
    expect(lastToast()).toMatchObject({ title: 'Order changed', duration: 10_000, actions: [{ label: 'Undo' }] })
    refreshComponentGroupOrder.mockImplementation(async () => expect(reorder).not.toHaveBeenCalled())
    lastToast().actions![0]!.onClick()
    await flushPromises()
    expect(queueComponentGroupWrite).toHaveBeenCalledWith(GROUP, expect.any(Function))
    expect(refreshComponentGroupOrder).toHaveBeenCalledExactlyOnceWith(GROUP)
    expect(reorder).toHaveBeenCalledExactlyOnceWith({ positionIri: positionOf('a'), location: 1 })
    expect(state.order).toEqual(NAMES.map(positionOf))
    expect(toast.show).toHaveBeenCalledOnce()
  })

  test.each([
    ['the order changes again', ({ state }: Awaited<ReturnType<typeof dropped>>) => { state.order = [...state.order].reverse() }],
    ['a component is added', ({ state }: Awaited<ReturnType<typeof dropped>>) => { state.order = [...state.order, positionOf('d')] }],
    ['another page is shown', ({ displayPageIri }: Awaited<ReturnType<typeof dropped>>) => { displayPageIri.value = '/_/pages/other' }],
    ['edit mode ends', () => { wrapper!.unmount() }],
  ])('is withdrawn when %s', async (_label, change) => {
    const context = await dropped()
    expect(toast.dismiss).not.toHaveBeenCalled()
    change(context)
    await flushPromises()
    expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith(lastToast().id)
  })

  test('overwrites nothing when the saved order turns out to have been changed by someone else, and says so', async () => {
    const { reorder, state, refreshComponentGroupOrder } = await dropped()
    refreshComponentGroupOrder.mockImplementation(async () => {
      state.order = ['c', 'b', 'a'].map(positionOf)
    })
    lastToast().actions![0]!.onClick()
    await flushPromises()
    expect(reorder).not.toHaveBeenCalled()
    expect(lastToast()).toMatchObject({ tone: 'info', title: 'Order not undone' })
  })
})
