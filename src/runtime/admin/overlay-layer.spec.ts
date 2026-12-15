// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, reactive } from 'vue'
import { mount } from '@vue/test-utils'
import type Cwa from '#cwa/cwa'
import { useOverlayLayer } from './overlay-layer'
import type { OverlayLayer, OverlayLayerOptions } from './overlay-layer'

const app = vi.hoisted(() => ({ container: undefined as HTMLElement | undefined }))
const instances = vi.hoisted(() => ({ listeners: new Set<() => void>() }))

vi.mock('#app/nuxt', async importOriginal => ({
  ...await importOriginal<typeof import('#app/nuxt')>(),
  useNuxtApp: () => ({ vueApp: { _container: app.container } }),
}))

vi.mock('#cwa/admin/manageable-instances', () => ({
  onInstancesChange: vi.fn((_cwa: Cwa, listener: () => void) => {
    instances.listeners.add(listener)
    return () => instances.listeners.delete(listener)
  }),
}))

function mockCwa() {
  const handlers: Record<string, Set<() => void>> = {}
  const state = reactive({ pageIri: '/_/pages/home', loading: false })
  const cwa = {
    admin: {
      eventBus: {
        on: vi.fn((event: string, handler: () => void) => (handlers[event] ??= new Set()).add(handler)),
        off: vi.fn((event: string, handler: () => void) => handlers[event]?.delete(handler)),
      },
    },
    resources: {
      displayPageIri: computed(() => state.pageIri),
      isLoading: computed(() => state.loading),
    },
  } as unknown as Cwa
  return { cwa, state, emit: (event: string) => handlers[event]?.forEach(handler => handler()) }
}

function mountLayer(cwa: Cwa, options?: OverlayLayerOptions) {
  let layer!: OverlayLayer
  const wrapper = mount(defineComponent({
    setup() {
      layer = useOverlayLayer(cwa, options)
      return () => h('div')
    },
  }))
  return { wrapper, layer }
}

let frames: FrameRequestCallback[]

beforeEach(() => {
  frames = []
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => frames.push(callback)))
  vi.stubGlobal('cancelAnimationFrame', vi.fn((id: number) => {
    frames[id - 1] = () => {}
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  instances.listeners.clear()
  app.container?.remove()
  app.container = undefined
})

function runFrames() {
  const due = frames
  frames = []
  due.forEach(callback => callback(0))
}

describe('useOverlayLayer', () => {
  test('teleports into the app\'s own container, so the admin header stays above what it draws', () => {
    app.container = document.createElement('div')
    document.body.appendChild(app.container)
    const { layer, wrapper } = mountLayer(mockCwa().cwa)

    expect(layer.teleportTarget).toBe(app.container)
    wrapper.unmount()
  })

  test('teleports into the body before the app has a container', () => {
    const { layer, wrapper } = mountLayer(mockCwa().cwa)

    expect(layer.teleportTarget).toBe('body')
    wrapper.unmount()
  })

  test('redraws on the admin\'s redrawFocus and on resize', () => {
    const { cwa, emit } = mockCwa()
    const { layer, wrapper } = mountLayer(cwa)

    emit('redrawFocus')
    window.dispatchEvent(new Event('resize'))

    expect(layer.redrawCount.value).toBe(2)
    wrapper.unmount()
  })

  test('redraws on the events it captures from anywhere in the page', () => {
    const { layer, wrapper } = mountLayer(mockCwa().cwa, { captured: ['scroll', 'animationend'] })
    const inner = document.createElement('div')
    document.body.appendChild(inner)

    inner.dispatchEvent(new Event('scroll'))
    inner.dispatchEvent(new Event('animationend'))
    inner.dispatchEvent(new Event('transitionend'))

    expect(layer.redrawCount.value).toBe(2)
    inner.remove()
    wrapper.unmount()
  })

  test('redraws at once and again in the frame after the next render when an instance changes or the page on screen changes or finishes loading', async () => {
    const { cwa, state } = mockCwa()
    const { layer, wrapper } = mountLayer(cwa)

    instances.listeners.forEach(listener => listener())
    expect(layer.redrawCount.value).toBe(1)
    await nextTick()
    runFrames()
    expect(layer.redrawCount.value).toBe(2)

    state.pageIri = '/_/pages/about'
    await nextTick()
    expect(layer.redrawCount.value).toBe(3)
    await nextTick()
    runFrames()
    expect(layer.redrawCount.value).toBe(4)

    state.loading = true
    await nextTick()
    expect(layer.redrawCount.value).toBe(5)
    wrapper.unmount()
  })

  test('draws the frame after the render once, however many changes asked for it', async () => {
    const { layer, wrapper } = mountLayer(mockCwa().cwa)

    layer.redrawAfterRender()
    layer.redrawAfterRender()
    await nextTick()
    runFrames()

    expect(layer.redrawCount.value).toBe(3)
    wrapper.unmount()
  })

  test('follows neither instances nor the page when told not to', async () => {
    const { cwa, state } = mockCwa()
    const { layer, wrapper } = mountLayer(cwa, { followsPage: false })

    state.pageIri = '/_/pages/about'
    await nextTick()

    expect(instances.listeners.size).toBe(0)
    expect(layer.redrawCount.value).toBe(0)
    wrapper.unmount()
  })

  test('stops listening and drops a waiting frame once unmounted', async () => {
    const { cwa, emit } = mockCwa()
    const { layer, wrapper } = mountLayer(cwa, { captured: ['scroll'] })
    layer.redrawAfterRender()
    await nextTick()

    wrapper.unmount()
    runFrames()
    emit('redrawFocus')
    window.dispatchEvent(new Event('resize'))
    document.body.dispatchEvent(new Event('scroll'))

    expect(layer.redrawCount.value).toBe(1)
    expect(instances.listeners.size).toBe(0)
  })
})
