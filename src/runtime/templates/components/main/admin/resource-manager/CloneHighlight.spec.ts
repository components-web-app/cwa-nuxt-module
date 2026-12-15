// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { computed, nextTick, reactive, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import CloneHighlight from './CloneHighlight.vue'
import * as cwaComposable from '#cwa/composables/cwa'
import { registerInstance, unregisterInstance } from '#cwa/admin/manageable-instances'
import { PLACED_FLASH_MS, useCloneMode } from '#cwa/admin/clone-mode'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'

const appContainer = vi.hoisted(() => ({ element: undefined as HTMLElement | undefined }))

vi.mock('#app/nuxt', async importOriginal => ({
  ...await importOriginal<typeof import('#app/nuxt')>(),
  useNuxtApp: () => ({ vueApp: { _container: appContainer.element } }),
}))

const SOURCE_IRI = '/component/html_contents/source'
const { instanceListenerStops } = vi.hoisted(() => ({ instanceListenerStops: [] as Array<ReturnType<typeof vi.fn>> }))

vi.mock('#cwa/admin/manageable-instances', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#cwa/admin/manageable-instances')>()
  return {
    ...actual,
    onInstancesChange: vi.fn((...args: Parameters<typeof actual.onInstancesChange>) => {
      const stop = vi.fn(actual.onInstancesChange(...args))
      instanceListenerStops.push(stop)
      return stop
    }),
  }
})
const cwas: Cwa[] = []

function mockCwa() {
  const handlers: Record<string, Set<() => void>> = {}
  const admin = reactive({
    isEditing: true,
    eventBus: {
      on: vi.fn((event: string, handler: () => void) => {
        (handlers[event] ??= new Set()).add(handler)
      }),
      off: vi.fn((event: string, handler: () => void) => {
        handlers[event]?.delete(handler)
      }),
    },
  })
  const page = reactive<{ iri: string | undefined, loading: boolean }>({ iri: '/_/pages/home', loading: false })
  const cwa = {
    services: new CwaServices(),
    admin,
    auth: reactive({ user: { '@id': '/_/users/admin' } }),
    resources: {
      findAllPublishableIris: vi.fn((iri: string) => [iri]),
      displayPageIri: computed(() => page.iri),
      isLoading: computed(() => page.loading),
    },
  } as unknown as Cwa
  cwas.push(cwa)
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => cwa)
  return {
    cwa,
    page,
    emit: (event: string) => handlers[event]?.forEach(handler => handler()),
  }
}

function elementAt(rect: { top: number, left: number, right: number, bottom: number }) {
  const element = document.createElement('div')
  element.getBoundingClientRect = vi.fn(() => ({ ...rect, width: rect.right - rect.left, height: rect.bottom - rect.top }) as DOMRect)
  document.body.appendChild(element)
  return element
}

function mountHighlight() {
  return mount(CloneHighlight, { global: { stubs: { teleport: true } } })
}

beforeAll(async () => {
  await import('#cwa/admin/manageable-resource')
})

afterEach(() => {
  for (const cwa of cwas.splice(0)) {
    useCloneMode(cwa).end()
  }
  vi.restoreAllMocks()
})

describe('CloneHighlight', () => {
  test('mounts inside the app\'s own container, as the selection outline does, so the admin header stays above it when the page scrolls', async () => {
    const { cwa } = mockCwa()
    appContainer.element = document.createElement('div')
    document.body.appendChild(appContainer.element)
    registerInstance(cwa, SOURCE_IRI, ref([elementAt({ top: 10, left: 20, right: 120, bottom: 60 })]))
    useCloneMode(cwa).start(SOURCE_IRI)
    try {
      const wrapper = mount(CloneHighlight)
      await flushPromises()
      const highlight = document.querySelector('[data-testid="clone-highlight"]')
      expect(highlight).not.toBeNull()
      expect(appContainer.element.contains(highlight)).toBe(true)
      wrapper.unmount()
    }
    finally {
      appContainer.element.remove()
      appContainer.element = undefined
    }
  })

  test('leaves out an instance whose elements have left the page, so navigating away leaves no highlight behind', async () => {
    const { cwa } = mockCwa()
    const detached = elementAt({ top: 10, left: 20, right: 120, bottom: 60 })
    detached.remove()
    registerInstance(cwa, SOURCE_IRI, ref([detached]))
    registerInstance(cwa, SOURCE_IRI, ref([elementAt({ top: 300, left: 40, right: 240, bottom: 380 })]))
    useCloneMode(cwa).start(SOURCE_IRI, 'Html Content')

    const wrapper = mountHighlight()
    await flushPromises()

    const highlights = wrapper.findAll('[data-testid="clone-highlight"]')
    expect(highlights).toHaveLength(1)
    expect(highlights[0].attributes('style')).toBe('top: 300px; left: 40px; width: 200px; height: 80px;')
  })

  test('highlights every on-screen instance of the clone source', async () => {
    const { cwa } = mockCwa()
    registerInstance(cwa, SOURCE_IRI, ref([elementAt({ top: 10, left: 20, right: 120, bottom: 60 })]))
    registerInstance(cwa, SOURCE_IRI, ref([elementAt({ top: 300, left: 40, right: 240, bottom: 380 })]))
    registerInstance(cwa, '/component/html_contents/other', ref([elementAt({ top: 0, left: 0, right: 5, bottom: 5 })]))
    useCloneMode(cwa).start(SOURCE_IRI, 'Html Content')

    const wrapper = mountHighlight()
    await flushPromises()

    const highlights = wrapper.findAll('[data-testid="clone-highlight"]')
    expect(highlights).toHaveLength(2)
    expect(highlights[0].attributes('style')).toBe('top: 10px; left: 20px; width: 100px; height: 50px;')
    expect(highlights[1].attributes('style')).toBe('top: 300px; left: 40px; width: 200px; height: 80px;')
  })

  test('highlights an instance that mounts during clone mode, and drops one that unmounts', async () => {
    const { cwa } = mockCwa()
    useCloneMode(cwa).start(SOURCE_IRI)
    const wrapper = mountHighlight()
    await flushPromises()
    expect(wrapper.findAll('[data-testid="clone-highlight"]')).toHaveLength(0)

    const instance = ref([elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    registerInstance(cwa, SOURCE_IRI, instance)
    await nextTick()
    expect(wrapper.findAll('[data-testid="clone-highlight"]')).toHaveLength(1)

    unregisterInstance(cwa, SOURCE_IRI, instance)
    await nextTick()
    expect(wrapper.findAll('[data-testid="clone-highlight"]')).toHaveLength(0)
  })

  test('renders nothing outside clone mode', async () => {
    const { cwa } = mockCwa()
    registerInstance(cwa, SOURCE_IRI, ref([elementAt({ top: 10, left: 20, right: 120, bottom: 60 })]))
    const cloneMode = useCloneMode(cwa)

    const wrapper = mountHighlight()
    await flushPromises()
    expect(wrapper.findAll('[data-testid="clone-highlight"]')).toHaveLength(0)

    cloneMode.start(SOURCE_IRI)
    await nextTick()
    expect(wrapper.findAll('[data-testid="clone-highlight"]')).toHaveLength(1)

    cloneMode.end()
    await nextTick()
    expect(wrapper.findAll('[data-testid="clone-highlight"]')).toHaveLength(0)
  })

  test('the clone highlight is styled differently from the selection outline', async () => {
    const { cwa } = mockCwa()
    registerInstance(cwa, SOURCE_IRI, ref([elementAt({ top: 10, left: 20, right: 120, bottom: 60 })]))
    useCloneMode(cwa).start(SOURCE_IRI)

    const wrapper = mountHighlight()
    await flushPromises()

    const classes = wrapper.get('[data-testid="clone-highlight"]').classes()
    expect(classes).toEqual(expect.arrayContaining(['cwa:outline-solid', 'cwa:outline-1', 'cwa:outline-yellow']))
    expect(classes).not.toContain('cwa:outline-dashed')
    expect(classes).not.toContain('cwa:animate-pulse')
    expect(classes).not.toContain('cwa:outline-green')
    expect(classes).not.toContain('cwa:outline-orange')
    expect(classes).not.toContain('cwa:outline-magenta')
  })

  test.each([
    ['a clone', undefined],
    ['a move', { positionIri: '/_/component_positions/from', fromLayout: false, from: { componentPosition: '/_/component_positions/from' } }],
  ] as const)('in %s the instance the editor started from is outlined 4px, the others with a 1px solid line', async (_label, move) => {
    const { cwa } = mockCwa()
    const origin = elementAt({ top: 10, left: 20, right: 120, bottom: 60 })
    registerInstance(cwa, SOURCE_IRI, ref([elementAt({ top: 300, left: 40, right: 240, bottom: 380 })]))
    registerInstance(cwa, SOURCE_IRI, ref([origin]))
    registerInstance(cwa, '/_/component_positions/from', ref([origin]))
    useCloneMode(cwa).start(SOURCE_IRI, 'Body Text', move, { positionIri: '/_/component_positions/from' })

    const wrapper = mountHighlight()
    await flushPromises()

    const highlights = wrapper.findAll('[data-testid="clone-highlight"]')
    expect(highlights).toHaveLength(2)
    const [other, from] = highlights
    expect(from!.attributes('style')).toBe('top: 10px; left: 20px; width: 100px; height: 50px;')
    expect(from!.attributes('data-origin')).toBe('true')
    expect(from!.classes()).toEqual(expect.arrayContaining(['cwa:outline-solid', 'cwa:outline-4']))
    expect(from!.classes()).not.toContain('cwa:outline-1')
    expect(other!.attributes('data-origin')).toBeUndefined()
    expect(other!.classes()).toEqual(expect.arrayContaining(['cwa:outline-solid', 'cwa:outline-1']))
    expect(other!.classes()).not.toContain('cwa:outline-4')
  })

  test('an instance whose elements sit inside the starting position counts as the one started from', async () => {
    const { cwa } = mockCwa()
    const position = elementAt({ top: 10, left: 20, right: 120, bottom: 60 })
    const inner = document.createElement('p')
    inner.getBoundingClientRect = vi.fn(() => ({ top: 10, left: 20, right: 120, bottom: 60, width: 100, height: 50 }) as DOMRect)
    position.appendChild(inner)
    registerInstance(cwa, SOURCE_IRI, ref([inner]))
    registerInstance(cwa, '/_/component_positions/from', ref([position]))
    useCloneMode(cwa).start(SOURCE_IRI, 'Body Text', undefined, { positionIri: '/_/component_positions/from' })

    const wrapper = mountHighlight()
    await flushPromises()

    expect(wrapper.get('[data-testid="clone-highlight"]').attributes('data-origin')).toBe('true')
  })

  test('outlines the target clicked for placing in solid blue, apart from the yellow source outline, until it is cleared (#426)', async () => {
    const { cwa } = mockCwa()
    registerInstance(cwa, SOURCE_IRI, ref([elementAt({ top: 10, left: 20, right: 120, bottom: 60 })]))
    const cloneMode = useCloneMode(cwa)
    cloneMode.start(SOURCE_IRI)
    const wrapper = mountHighlight()
    await flushPromises()
    expect(wrapper.find('[data-testid="clone-target"]').exists()).toBe(false)

    cloneMode.setTarget([elementAt({ top: 200, left: 30, right: 130, bottom: 240 }), elementAt({ top: 240, left: 30, right: 180, bottom: 260 })])
    await nextTick()

    const target = wrapper.get('[data-testid="clone-target"]')
    expect(target.attributes('style')).toBe('top: 200px; left: 30px; width: 150px; height: 60px;')
    expect(target.classes()).toEqual(expect.arrayContaining(['cwa:outline-solid', 'cwa:outline-2', 'cwa:outline-blue-600']))
    expect(target.classes()).not.toContain('cwa:outline-dashed')
    expect(target.classes()).not.toContain('cwa:outline-yellow')
    expect(target.classes()).not.toContain('cwa:outline-green')
    expect(wrapper.findAll('[data-testid="clone-highlight"]')).toHaveLength(1)

    cloneMode.setTarget()
    await nextTick()
    expect(wrapper.find('[data-testid="clone-target"]').exists()).toBe(false)
  })

  test('the placed instance flashes after clone mode ends, until the flash is over', async () => {
    vi.useFakeTimers()
    try {
      const { cwa } = mockCwa()
      registerInstance(cwa, '/_/component_positions/new', ref([elementAt({ top: 5, left: 6, right: 16, bottom: 25 })]))
      const cloneMode = useCloneMode(cwa)
      const wrapper = mountHighlight()
      cloneMode.showPlaced('/_/component_positions/new')
      await nextTick()

      const placed = wrapper.get('[data-testid="clone-placed"]')
      expect(placed.attributes('style')).toBe('top: 5px; left: 6px; width: 10px; height: 20px;')
      expect(placed.classes()).toContain('cwa:animate-clone-placed')
      expect(wrapper.findAll('[data-testid="clone-highlight"]')).toHaveLength(0)

      vi.advanceTimersByTime(PLACED_FLASH_MS)
      await nextTick()
      expect(wrapper.find('[data-testid="clone-placed"]').exists()).toBe(false)
    }
    finally {
      vi.useRealTimers()
    }
  })

  test.each(['redrawFocus', 'resize'])('redraws on %s', async (trigger) => {
    const { cwa, emit } = mockCwa()
    const element = elementAt({ top: 10, left: 20, right: 120, bottom: 60 })
    registerInstance(cwa, SOURCE_IRI, ref([element]))
    useCloneMode(cwa).start(SOURCE_IRI)
    const wrapper = mountHighlight()
    await flushPromises()
    element.getBoundingClientRect = vi.fn(() => ({ top: 70, left: 20, right: 120, bottom: 120 }) as DOMRect)

    if (trigger === 'resize') {
      window.dispatchEvent(new Event('resize'))
    }
    else {
      emit('redrawFocus')
    }
    await nextTick()

    expect(wrapper.get('[data-testid="clone-highlight"]').attributes('style')).toContain('top: 70px')
  })

  test.each([
    ['the page on screen changes', (page: { iri: string | undefined, loading: boolean }) => {
      page.iri = '/_/pages/second'
    }],
    ['the page finishes loading', (page: { iri: string | undefined, loading: boolean }) => {
      page.loading = false
    }],
  ])('redraws when %s, and again on the next frame once it has rendered', async (_label, change) => {
    const { cwa, page } = mockCwa()
    page.loading = true
    const element = elementAt({ top: 10, left: 20, right: 120, bottom: 60 })
    registerInstance(cwa, SOURCE_IRI, ref([element]))
    useCloneMode(cwa).start(SOURCE_IRI)
    const wrapper = mountHighlight()
    await flushPromises()
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback)
      return frames.length
    })

    change(page)
    element.remove()
    await nextTick()
    await nextTick()
    expect(wrapper.findAll('[data-testid="clone-highlight"]')).toHaveLength(0)

    document.body.appendChild(element)
    element.getBoundingClientRect = vi.fn(() => ({ top: 70, left: 20, right: 120, bottom: 120 }) as DOMRect)
    frames.forEach(frame => frame(0))
    await nextTick()
    expect(wrapper.get('[data-testid="clone-highlight"]').attributes('style')).toContain('top: 70px')
  })

  test('an instance registered before its elements are on the page is highlighted on the next frame', async () => {
    const { cwa } = mockCwa()
    useCloneMode(cwa).start(SOURCE_IRI)
    const wrapper = mountHighlight()
    await flushPromises()
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback)
      return frames.length
    })
    const element = elementAt({ top: 10, left: 20, right: 120, bottom: 60 })
    element.remove()

    registerInstance(cwa, SOURCE_IRI, ref([element]))
    await nextTick()
    await nextTick()
    expect(wrapper.findAll('[data-testid="clone-highlight"]')).toHaveLength(0)

    document.body.appendChild(element)
    frames.forEach(frame => frame(0))
    await nextTick()
    expect(wrapper.findAll('[data-testid="clone-highlight"]')).toHaveLength(1)
  })

  test('stops redrawing once unmounted', () => {
    instanceListenerStops.length = 0
    const { cwa } = mockCwa()
    const removeSpy = vi.spyOn(window, 'removeEventListener')
    const wrapper = mountHighlight()
    const [[, redrawHandler]] = vi.mocked(cwa.admin.eventBus.on).mock.calls

    wrapper.unmount()

    expect(cwa.admin.eventBus.off).toHaveBeenCalledWith('redrawFocus', redrawHandler)
    expect(removeSpy).toHaveBeenCalledWith('resize', redrawHandler)
    expect(instanceListenerStops).toHaveLength(1)
    expect(instanceListenerStops[0]).toHaveBeenCalled()
  })
})
