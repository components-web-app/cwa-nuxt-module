// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { defineComponent, h, ref, useTemplateRef } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { HIDE_FADE, KEYBOARD_HEIGHT_KEY, SHOW_FADE, useKeyboardScroller } from './keyboard-scroller'
import { onPhone, stubVisualViewport } from '../../../../test/utils/sheet-media'

enableAutoUnmount(afterEach)

const editing = ref(true)
let spacer: HTMLElement
let barInset: () => number
let barHidden: () => boolean

const Manager = defineComponent({
  setup() {
    const bar = useTemplateRef<HTMLElement>('bar')
    const scroller = useKeyboardScroller(() => bar.value, () => spacer, () => editing.value)
    barInset = () => scroller.inset.value
    barHidden = () => scroller.hidden.value
    return () => h('div', { ref: 'bar', style: 'background-color: rgb(20, 20, 30)' }, [h('input', { 'type': 'text', 'data-testid': 'in-bar' }), h('button', { 'data-testid': 'bar-button' })])
  },
})

function rect(top: number, height = 40) {
  return { top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top, toJSON: () => ({}) } as DOMRect
}

describe('on a phone in edit mode, the manager bar keeps out of the way while the keyboard moves, and iOS scrolls the page to the caret itself', () => {
  let title: HTMLElement
  let other: HTMLElement
  let button: HTMLElement
  let scrollBy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useFakeTimers()
    editing.value = true
    onPhone()
    localStorage.clear()
    vi.stubGlobal('innerHeight', 800)
    vi.stubGlobal('scrollY', 1000)
    scrollBy = vi.fn()
    vi.stubGlobal('scrollBy', scrollBy)
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
    document.documentElement.style.cssText = 'background-color: rgb(1, 2, 3)'
    spacer = document.body.appendChild(document.createElement('div'))
    title = document.body.appendChild(document.createElement('h1'))
    title.contentEditable = 'true'
    other = document.body.appendChild(document.createElement('h2'))
    other.contentEditable = 'true'
    button = document.body.appendChild(document.createElement('button'))
    vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(100))
    vi.spyOn(other, 'getBoundingClientRect').mockReturnValue(rect(200))
  })

  afterEach(() => {
    document.body.replaceChildren()
    document.documentElement.style.cssText = ''
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function setup() {
    const viewport = stubVisualViewport({ height: 800 })
    const wrapper = mount(Manager, { attachTo: document.body })
    const bar = wrapper.element as HTMLElement
    vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue(rect(650, 150))
    return { viewport, wrapper, bar }
  }

  function typingInTitle() {
    const parts = setup()
    title.focus()
    parts.viewport.resize({ height: 460 })
    vi.advanceTimersByTime(300)
    expect(barHidden()).toBe(false)
    scrollBy.mockClear()
    return parts
  }

  const cover = () => document.querySelector<HTMLElement>('[data-cwa-keyboard-cover]')

  test('text on the page taking the focus hides the bar, as the keyboard is about to move', () => {
    setup()
    title.focus()
    expect(barHidden()).toBe(true)
  })

  test('a field in the bar, a desktop and a page not being edited never hide it', () => {
    const { wrapper } = setup()
    ;(wrapper.get('[data-testid="in-bar"]').element as HTMLElement).focus()
    expect(barHidden()).toBe(false)

    button.focus()
    onPhone(false)
    title.focus()
    expect(barHidden()).toBe(false)

    button.focus()
    onPhone()
    editing.value = false
    title.focus()
    expect(barHidden()).toBe(false)
  })

  test('the bar comes back 250 ms after the focus when no keyboard starts, as selecting a component focuses its text without one', () => {
    setup()
    title.focus()
    vi.advanceTimersByTime(249)
    expect(barHidden()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(barHidden()).toBe(false)
  })

  test('it stays hidden while the visible area keeps resizing, and comes back 300 ms after the last change with the keyboard up', () => {
    const { viewport } = setup()
    title.focus()
    vi.advanceTimersByTime(200)
    viewport.resize({ height: 600 })
    vi.advanceTimersByTime(200)
    viewport.resize({ height: 460 })
    vi.advanceTimersByTime(299)
    expect(barHidden()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(barHidden()).toBe(false)
  })

  test('a scroll of the page with the keyboard up hides it again until things settle', () => {
    typingInTitle()
    window.dispatchEvent(new Event('scroll'))
    expect(barHidden()).toBe(true)
    vi.advanceTimersByTime(300)
    expect(barHidden()).toBe(false)
  })

  test('with no keyboard up, a scroll of the page leaves the bar alone', () => {
    setup()
    title.focus()
    vi.advanceTimersByTime(250)
    window.dispatchEvent(new Event('scroll'))
    expect(barHidden()).toBe(false)
  })

  test('moving from one text to another with the keyboard up hides it until things settle, with no scroll of our own', () => {
    typingInTitle()
    other.focus()
    expect(barHidden()).toBe(true)
    expect(scrollBy).not.toHaveBeenCalled()
    vi.advanceTimersByTime(599)
    expect(barHidden()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(barHidden()).toBe(false)
  })

  test('the text losing the focus with the keyboard up hides the bar until the keyboard has gone', () => {
    typingInTitle()
    button.focus()
    expect(barHidden()).toBe(true)
    vi.advanceTimersByTime(1199)
    expect(barHidden()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(barHidden()).toBe(false)
  })

  test('the text losing the focus with no keyboard up leaves the bar alone', () => {
    setup()
    title.focus()
    vi.advanceTimersByTime(250)
    button.focus()
    expect(barHidden()).toBe(false)
  })

  describe('before the keyboard comes, the page scrolls once so the text is where iOS will centre it, above the keyboard', () => {
    test('guessing 47% of the screen for a keyboard never seen', () => {
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(500))
      setup()
      title.focus()
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 500 - (800 - 376 - 40) / 2 })
    })

    test('using the height this phone\'s keyboard had last time', () => {
      localStorage.setItem(KEYBOARD_HEIGHT_KEY, '300')
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(500))
      setup()
      title.focus()
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 500 - (800 - 300 - 40) / 2 })
    })

    test('and the height the keyboard had in this visit before any other, which is also kept for the next', () => {
      localStorage.setItem(KEYBOARD_HEIGHT_KEY, '300')
      const { viewport } = typingInTitle()
      expect(localStorage.getItem(KEYBOARD_HEIGHT_KEY)).toBe('340')
      button.focus()
      localStorage.setItem(KEYBOARD_HEIGHT_KEY, '300')
      viewport.resize({ height: 800 })
      vi.advanceTimersByTime(1200)
      scrollBy.mockClear()
      vi.spyOn(other, 'getBoundingClientRect').mockReturnValue(rect(500))
      other.focus()
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 500 - (800 - 340 - 40) / 2 })
    })

    test('text already where it will be is not moved', () => {
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(193))
      setup()
      title.focus()
      expect(scrollBy).not.toHaveBeenCalled()
    })
  })

  describe('once the keyboard has settled, the caret is checked once per focus', () => {
    test('a caret under the bar is scrolled to a third of the way down what shows, and the bar waits for that scroll to settle', () => {
      const { viewport, bar } = setup()
      vi.spyOn(bar, 'offsetHeight', 'get').mockReturnValue(160)
      title.focus()
      scrollBy.mockClear()
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(400))
      viewport.resize({ height: 460 })
      vi.advanceTimersByTime(300)
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: Math.round(400 - 300 / 3) })
      expect(barHidden()).toBe(true)
      vi.advanceTimersByTime(300)
      expect(barHidden()).toBe(false)
    })

    test('a caret above what shows is scrolled down to the same place', () => {
      const { viewport, bar } = setup()
      vi.spyOn(bar, 'offsetHeight', 'get').mockReturnValue(160)
      title.focus()
      scrollBy.mockClear()
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(-60))
      viewport.resize({ height: 460 })
      vi.advanceTimersByTime(300)
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: Math.round(-60 - 300 / 3) })
    })

    test('a caret in view is never moved, and a scroll made after the check is never undone', () => {
      const { viewport, bar } = setup()
      vi.spyOn(bar, 'offsetHeight', 'get').mockReturnValue(160)
      title.focus()
      viewport.resize({ height: 460 })
      vi.advanceTimersByTime(300)
      expect(barHidden()).toBe(false)
      scrollBy.mockClear()

      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(-400))
      window.dispatchEvent(new Event('scroll'))
      vi.advanceTimersByTime(300)
      expect(scrollBy).not.toHaveBeenCalled()
      expect(barHidden()).toBe(false)
    })
  })

  test('while typing, the bar is lifted by how far its bottom is below what shows, even when iOS reports the wrong offset for the visible area', () => {
    const { viewport } = setup()
    title.focus()
    viewport.resize({ height: 460, offsetTop: 330 })
    expect(barInset()).toBe(800 - 460)
    button.focus()
    expect(barInset()).toBe(0)
  })

  describe('the strip between the bar and the keyboard', () => {
    test('is covered in the bar\'s colour from the bar\'s bottom, at most 110px tall, and shows with the bar', () => {
      typingInTitle()
      const strip = cover()!
      expect(strip.style.display).toBe('block')
      expect(strip.style.top).toBe(`${1000 + 800 - 1}px`)
      expect(strip.style.height).toBe('110px')
      expect(strip.style.backgroundColor).toBe('rgb(20, 20, 30)')
      expect(strip.style.opacity).toBe('1')
    })

    test('never reaches past the end of the page', () => {
      vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(1850)
      typingInTitle()
      expect(cover()!.style.height).toBe(`${1850 - 1799}px`)
    })

    test('fades out and in with the bar, on the bar\'s own timing', () => {
      const { bar } = typingInTitle()
      other.focus()
      expect(cover()!.style.opacity).toBe('0')
      expect(cover()!.style.transition).toBe(HIDE_FADE)
      expect(bar.style.transition).toBe(HIDE_FADE)
      vi.advanceTimersByTime(600)
      expect(cover()!.style.opacity).toBe('1')
      expect(cover()!.style.transition).toBe(SHOW_FADE)
      expect(bar.style.transition).toBe(SHOW_FADE)
      vi.advanceTimersByTime(320)
      expect(bar.style.transition).toBe('')
    })

    test('the page and the bar\'s spacer take the bar\'s colour while typing, and get their own back after', () => {
      spacer.style.backgroundColor = 'rgb(9, 9, 9)'
      typingInTitle()
      expect(document.documentElement.style.backgroundColor).toBe('rgb(20, 20, 30)')
      expect(spacer.style.backgroundColor).toBe('rgb(20, 20, 30)')
      button.focus()
      expect(cover()!.style.display).toBe('none')
      expect(document.documentElement.style.backgroundColor).toBe('rgb(1, 2, 3)')
      expect(spacer.style.backgroundColor).toBe('rgb(9, 9, 9)')
    })

    test('goes with the manager', () => {
      const { wrapper } = typingInTitle()
      wrapper.unmount()
      expect(cover()).toBeNull()
      expect(document.documentElement.style.backgroundColor).toBe('rgb(1, 2, 3)')
    })
  })

  test('leaving edit mode shows the bar and leaves nothing behind', async () => {
    typingInTitle()
    other.focus()
    editing.value = false
    await Promise.resolve()
    expect(barHidden()).toBe(false)
    expect(barInset()).toBe(0)
    expect(cover()!.style.display).toBe('none')
  })
})
