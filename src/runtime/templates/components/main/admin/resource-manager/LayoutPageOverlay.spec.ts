// @vitest-environment happy-dom
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { ref, nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import LayoutPageOverlay from './LayoutPageOverlay.vue'
import * as cwaComposable from '#cwa/composables/cwa'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'
import { fakeAdmin } from '../../../../../../../test/utils/fake-admin'

let allCtxs: any[]
function makeCtx() {
  const ctx = {
    reset: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    createPattern: vi.fn(() => 'pattern'),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
  }
  allCtxs.push(ctx)
  return ctx
}
function mainCtx() {
  return allCtxs.find(c => c.reset.mock.calls.length > 0)
}

beforeEach(() => {
  allCtxs = []
  // @ts-expect-error happy-dom HTMLCanvasElement lacks getContext
  HTMLCanvasElement.prototype.getContext = vi.fn(() => makeCtx())
})

function makeBounded(rect: Partial<DOMRect>, scrollHeight?: number): { getBoundingClientRect(): DOMRect, scrollHeight?: number } {
  const full = {
    top: 0,
    left: 0,
    width: 0,
    height: 0,
    right: 0,
    bottom: 0,
    x: 0,
    y: 0,
    toJSON: () => ({}),
    ...rect,
  } as DOMRect
  return { getBoundingClientRect: () => full, scrollHeight }
}

let mockedCwa: Record<string, any>
let admin: ReturnType<typeof fakeAdmin>['admin']

function mockCwa(isEditingLayout = false) {
  const fake = fakeAdmin()
  admin = fake.admin
  const listen = admin.onRedrawFocus.getMockImplementation()!
  admin.onRedrawFocus.mockImplementation(handler => vi.fn(listen(handler)))
  mockedCwa = {
    services: new CwaServices(),
    events: fake.events,
    admin: {
      ...admin,
      isEditing: true,
      resourceStackManager: {
        isEditingLayout: ref(isEditingLayout),
      },
    },
    auth: { user: { '@id': '/_/users/admin' } },
    resources: { displayPageIri: { value: undefined } },
  }
  // @ts-expect-error partial mock
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => mockedCwa)
}

function mountComponent(opts: {
  isEditingLayout?: boolean
  layoutRect?: Partial<DOMRect>
  pageRect?: Partial<DOMRect>
  layoutScrollHeight?: number
} = {}) {
  mockCwa(opts.isEditingLayout)
  const layout = makeBounded(opts.layoutRect ?? { width: 1000, height: 800, top: 0, left: 0 }, opts.layoutScrollHeight)
  const page = makeBounded(opts.pageRect ?? { width: 600, height: 400, top: 50, left: 100 })
  return mount(LayoutPageOverlay, {
    props: { page, layout },
    global: {
      stubs: {
        ClientOnly: { template: '<div><slot /></div>' },
      },
    },
  })
}

describe('LayoutPageOverlay', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('clone mode (#157)', () => {
    test('shows no blur or hatching while cloning, since both the page and the layout can take the clone, and returns when cloning ends', async () => {
      const wrapper = mountComponent()
      const cloneMode = useCloneMode(mockedCwa as unknown as Cwa)
      cloneMode.start('/component/source', 'Source')
      await nextTick()
      expect(wrapper.find('#cwa-layout-page-overlay').exists()).toBe(false)

      cloneMode.end()
      await nextTick()
      expect(wrapper.find('#cwa-layout-page-overlay').exists()).toBe(true)
    })
  })

  describe('initial render', () => {
    test('renders the overlay container and a canvas', () => {
      const wrapper = mountComponent()
      expect(wrapper.find('#cwa-layout-page-overlay').exists()).toBe(true)
      expect(wrapper.find('canvas').exists()).toBe(true)
    })

    test('renders four div overlays in page-focus mode (default)', () => {
      const wrapper = mountComponent({ isEditingLayout: false })
      const overlays = wrapper.findAll('.cwa\\:backdrop-blur-\\[1\\.5px\\]')
      expect(overlays).toHaveLength(4)
    })

    test('renders a single div overlay in layout-editing mode', () => {
      const wrapper = mountComponent({ isEditingLayout: true })
      const overlays = wrapper.findAll('.cwa\\:backdrop-blur-\\[1\\.5px\\]')
      expect(overlays).toHaveLength(1)
    })
  })

  describe('page-focus overlay geometry', () => {
    test('the four overlays describe the area around the page (top, left, right, bottom)', () => {
      const wrapper = mountComponent({
        isEditingLayout: false,
        layoutRect: { width: 1000, height: 800, top: 0, left: 0 },
        pageRect: { width: 600, height: 400, top: 50, left: 100 },
      })
      const overlays = wrapper.findAll('.cwa\\:backdrop-blur-\\[1\\.5px\\]')
      const styles = overlays.map(o => o.attributes('style'))
      expect(styles[0]).toContain('width: 1000px')
      expect(styles[0]).toContain('height: 50px')
      expect(styles[1]).toContain('width: 100px')
      expect(styles[1]).toContain('height: 400px')
      expect(styles[2]).toContain('left: 700px')
      expect(styles[3]).toContain('top: 450px')
    })
  })

  describe('while the keyboard holds the page in a container shorter than the layout', () => {
    test('the dim under the page reaches the layout\'s end, as the layout then overflows its own box', () => {
      const wrapper = mountComponent({
        layoutRect: { width: 390, height: 349, top: -761, left: 0 },
        pageRect: { width: 390, height: 2255, top: -685, left: 0 },
        layoutScrollHeight: 2568,
      })
      const styles = wrapper.findAll('.cwa\\:backdrop-blur-\\[1\\.5px\\]').map(o => o.attributes('style'))
      expect(styles[3]).toContain('top: 2331px')
      expect(styles[3]).toContain('height: 237px')
    })
  })

  describe('layout-editing overlay geometry', () => {
    test('the single overlay covers exactly the page rect (relative to layout)', () => {
      const wrapper = mountComponent({
        isEditingLayout: true,
        layoutRect: { width: 1000, height: 800, top: 10, left: 20 },
        pageRect: { width: 600, height: 400, top: 60, left: 120 },
      })
      const overlay = wrapper.find('.cwa\\:backdrop-blur-\\[1\\.5px\\]')
      const style = overlay.attributes('style')
      expect(style).toContain('top: 50px')
      expect(style).toContain('left: 100px')
      expect(style).toContain('width: 600px')
      expect(style).toContain('height: 400px')
    })
  })

  describe('redraw focus wiring', () => {
    test('listens for redrawing the focus on mount', () => {
      mountComponent()
      expect(admin.onRedrawFocus).toHaveBeenCalledExactlyOnceWith(expect.any(Function))
    })

    test('stops listening for redrawing the focus on unmount', () => {
      const wrapper = mountComponent()
      const stop = admin.onRedrawFocus.mock.results[0]!.value
      expect(stop).not.toHaveBeenCalled()
      wrapper.unmount()
      expect(stop).toHaveBeenCalledOnce()
    })

    test('redrawing the focus recomputes the div overlays', async () => {
      const wrapper = mountComponent({ isEditingLayout: false })
      admin.redrawFocus()
      await nextTick()
      await flushPromises()
      expect(wrapper.findAll('.cwa\\:backdrop-blur-\\[1\\.5px\\]')).toHaveLength(4)
    })
  })

  describe('canvas drawing', () => {
    async function triggerRedraw() {
      admin.redrawFocus()
      await nextTick()
      await flushPromises()
    }

    test('draws the page-focus shape on the canvas after redraw', async () => {
      mountComponent({ isEditingLayout: false })
      await triggerRedraw()
      const ctx = mainCtx()
      expect(ctx).toBeTruthy()
      expect(ctx.reset).toHaveBeenCalled()
      expect(ctx.fill).toHaveBeenCalled()
      expect(ctx.moveTo).toHaveBeenCalledWith(0, 0)
    })

    test('draws the layout-focus shape (starting at the page corner) when editing layout', async () => {
      mountComponent({
        isEditingLayout: true,
        layoutRect: { width: 1000, height: 800, top: 0, left: 0 },
        pageRect: { width: 600, height: 400, top: 50, left: 100 },
      })
      await triggerRedraw()
      const ctx = mainCtx()
      expect(ctx).toBeTruthy()
      expect(ctx.moveTo).toHaveBeenCalledWith(100, 50)
    })

    test('fills the canvas using a repeating hatch pattern', async () => {
      mountComponent()
      await triggerRedraw()
      const ctx = mainCtx()
      expect(ctx).toBeTruthy()
      expect(ctx.createPattern).toHaveBeenCalledWith(expect.anything(), 'repeat')
      expect(ctx.fillStyle).toBe('pattern')
    })
  })
})
