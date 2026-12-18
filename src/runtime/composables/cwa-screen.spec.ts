// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createSSRApp, defineComponent, h, nextTick } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { useCwaScreen } from './cwa-screen'
import { SHEET_QUERY } from '#cwa/templates/components/core/ui/sheet-media'

enableAutoUnmount(afterEach)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

function screenOf(width: number, coarse = false) {
  const listeners = new Set<() => void>()
  let now = width
  const matchesNow = (query: string) => {
    const min = /^\(min-width: ([\d.]+)px\)$/.exec(query)
    const max = /^\(max-width: ([\d.]+)px\)$/.exec(query)
    return min ? now >= Number(min[1]) : max ? now <= Number(max[1]) : query === '(pointer: coarse)' && coarse
  }
  vi.stubGlobal('matchMedia', (query: string) => {
    const handlers = new Map<unknown, () => void>()
    return {
      get matches() {
        return matchesNow(query)
      },
      media: query,
      addEventListener(_: string, handler: (event: { matches: boolean }) => void) {
        const run = () => handler({ matches: matchesNow(query) })
        handlers.set(handler, run)
        listeners.add(run)
      },
      removeEventListener(_: string, handler: unknown) {
        listeners.delete(handlers.get(handler)!)
      },
    }
  })
  return {
    listeners,
    resize(to: number) {
      now = to
      listeners.forEach(run => run())
    },
  }
}

const names = ['mobile', 'tablet', 'desktop', 'widescreen', 'touch'] as const

const Shown = defineComponent({
  setup() {
    const screen = useCwaScreen()
    return () => h('p', names.filter(name => screen[name].value).join(' '))
  },
})

describe('useCwaScreen, so a component asks for a tablet or a touch screen without writing a media query', () => {
  test.each([
    [320, 'mobile'],
    [639, 'mobile'],
    [640, 'tablet'],
    [1023, 'tablet'],
    [1024, 'tablet desktop'],
    [1535, 'tablet desktop'],
    [1536, 'tablet desktop widescreen'],
  ])('is mobile first: at %ipx it is %s, since each size is true from its width up and mobile only below tablet', async (width, expected) => {
    screenOf(width)
    const wrapper = mount(Shown)
    await nextTick()

    expect(wrapper.text()).toBe(expected)
  })

  test.each([320, 639, 640, 1024])('mobile at %ipx is exactly when the kit opens its pickers as sheets', async (width) => {
    screenOf(width)
    const wrapper = mount(Shown)
    await nextTick()

    expect(wrapper.text().includes('mobile')).toBe(window.matchMedia(SHEET_QUERY).matches)
  })

  test('touch follows the pointer, not the width, so a wide tablet with a finger is desktop and touch', async () => {
    screenOf(1100, true)
    const wrapper = mount(Shown)
    await nextTick()

    expect(wrapper.text()).toBe('tablet desktop touch')
  })

  test('follows a window being resized and stops listening with its component', async () => {
    const screen = screenOf(1600)
    const wrapper = mount(Shown)
    await nextTick()
    expect(screen.listeners.size).toBeGreaterThan(0)

    screen.resize(500)
    await nextTick()
    expect(wrapper.text()).toBe('mobile')

    wrapper.unmount()
    expect(screen.listeners.size).toBe(0)
  })

  test('a server render hydrates on a touch desktop with no mismatch, then shows the real screen', async () => {
    vi.stubGlobal('matchMedia', undefined)
    const html = await renderToString(createSSRApp(Shown))
    expect(html).toBe('<p>mobile</p>')

    screenOf(1280, true)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const container = document.createElement('div')
    container.innerHTML = html
    const app = createSSRApp(Shown)
    app.mount(container)

    expect([...warnings.mock.calls, ...errors.mock.calls]).toEqual([])
    await nextTick()
    expect(container.textContent).toBe('tablet desktop touch')
    app.unmount()
  })

  test('outside a component it answers at once, since nothing is waiting to hydrate', () => {
    screenOf(1100)

    expect(useCwaScreen().desktop.value).toBe(true)
  })
})
