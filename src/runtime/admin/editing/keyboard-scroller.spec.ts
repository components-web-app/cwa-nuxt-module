// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { defineComponent, h, ref, useTemplateRef } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { useKeyboardScroller } from './keyboard-scroller'
import { useTypingClearOfKeyboard } from './typing-clear-of-keyboard'
import { pageOffset } from './page-offset'
import { onPhone, stubVisualViewport } from '../../../../test/utils/sheet-media'

enableAutoUnmount(afterEach)

const editing = ref(true)
let container: HTMLElement
let barInset: () => number
let settling: () => boolean

const Manager = defineComponent({
  setup() {
    const bar = useTemplateRef<HTMLElement>('bar')
    const scroller = useKeyboardScroller(() => container, () => bar.value, () => editing.value)
    barInset = () => scroller.inset.value
    settling = () => scroller.settling.value
    useTypingClearOfKeyboard(() => bar.value, () => editing.value, scroller.target)
    return () => h('div', { ref: 'bar', style: 'background-color: rgb(20, 20, 30)' }, [h('input', { 'type': 'text', 'data-testid': 'in-bar' }), h('button', { 'data-testid': 'bar-button' })])
  },
})

describe('while typing on a phone in edit mode, the page scrolls inside the app\'s container so the bar stays on the keyboard', () => {
  let page: { scrollY: number }
  let title: HTMLElement
  let dialogInput: HTMLElement

  beforeEach(() => {
    editing.value = true
    onPhone()
    vi.stubGlobal('innerHeight', 800)
    page = { scrollY: 1200 }
    vi.stubGlobal('scrollY', 1200)
    vi.stubGlobal('scrollTo', vi.fn((_x: number, y: number) => {
      page.scrollY = y
      vi.stubGlobal('scrollY', y)
    }))
    vi.stubGlobal('scrollBy', vi.fn())
    document.documentElement.style.cssText = ''
    document.body.style.cssText = 'background-color: rgb(250, 250, 250)'
    container = document.createElement('div')
    container.id = '__nuxt'
    container.style.cssText = 'color: red'
    title = document.createElement('h1')
    title.contentEditable = 'true'
    title.textContent = 'About us'
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialogInput = document.createElement('input')
    dialog.append(dialogInput)
    container.append(title, dialog)
    document.body.append(container)
  })

  afterEach(() => {
    container.remove()
    document.body.style.cssText = ''
    document.documentElement.style.cssText = ''
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function setup() {
    const viewport = stubVisualViewport({ height: 800 })
    const wrapper = mount(Manager, { attachTo: container })
    return { viewport, wrapper }
  }

  function scrolledWith() {
    return container.style.position === 'fixed' && container.style.overflowY === 'auto'
  }

  describe('while the keyboard closes after focus leaves the text, the page is settling, so the bar can stay out of sight', () => {
    function typing() {
      const parts = setup()
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 140, left: 0, right: 300, width: 300, height: 40, x: 0, y: 100, toJSON: () => ({}) })
      const button = container.appendChild(document.createElement('button'))
      title.focus()
      parts.viewport.resize({ height: 460 })
      return { ...parts, button }
    }

    test('it settles from the moment focus leaves until the keyboard has gone, then stops listening', () => {
      const { viewport, button } = typing()

      button.focus()
      expect(scrolledWith()).toBe(false)
      expect(settling()).toBe(true)

      viewport.resize({ height: 600 })
      expect(settling()).toBe(true)
      viewport.resize({ height: 800 })
      expect(settling()).toBe(false)
      expect(viewport.listening()).toBe(0)
    })

    test('it settles for at most a second, if the keyboard never says it has gone', () => {
      vi.useFakeTimers()
      const { button, viewport } = typing()

      button.focus()
      vi.advanceTimersByTime(999)
      expect(settling()).toBe(true)
      vi.advanceTimersByTime(1)
      expect(settling()).toBe(false)
      expect(viewport.listening()).toBe(0)
      vi.useRealTimers()
    })

    test('text focused again while settling ends it and takes the container again', () => {
      const { button } = typing()

      button.focus()
      title.focus()

      expect(settling()).toBe(false)
      expect(scrolledWith()).toBe(true)
    })

    test('focus moving to a button in the bar never settles, so the bar being tapped never fades', () => {
      const { wrapper } = typing()

      ;(wrapper.get('[data-testid="bar-button"]').element as HTMLElement).focus()

      expect(settling()).toBe(false)
      expect(scrolledWith()).toBe(false)
    })

    test('text left with no keyboard up never settles', () => {
      setup()
      const button = container.appendChild(document.createElement('button'))
      title.focus()
      button.focus()

      expect(settling()).toBe(false)
    })
  })

  test('A: when the keyboard opens, the container is fixed to the visible area at the page\'s scroll position, the page goes to the top, and the strip under the bar takes the bar\'s colour', () => {
    const { viewport } = setup()
    vi.spyOn(title, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 140, left: 0, right: 300, width: 300, height: 40, x: 0, y: 100, toJSON: () => ({}) })
    title.focus()
    viewport.resize({ height: 460, offsetTop: 0 })

    expect(scrolledWith()).toBe(true)
    expect(container.style.top).toBe('0px')
    expect(container.style.height).toBe('460px')
    expect(container.scrollTop).toBe(1200)
    expect(page.scrollY).toBe(0)
    expect(container.style.backgroundColor).toBe('rgb(250, 250, 250)')
    expect(document.documentElement.style.backgroundColor).toBe('rgb(20, 20, 30)')
    expect(document.body.style.backgroundColor).toBe('rgb(20, 20, 30)')
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 460, left: 0, right: 390, width: 390, height: 460, x: 0, y: 0, toJSON: () => ({}) })
    expect(pageOffset().y).toBe(1200)

    viewport.resize({ height: 450, offsetTop: 0 })
    expect(container.style.top).toBe('0px')
    expect(container.style.height).toBe('450px')
  })

  test('iOS still reports the old page scroll as its visible area\'s offset for a few frames after the page goes to the top, so the container stays at the top of the screen and its height ignores that offset (the page went blank, then slid back down)', () => {
    vi.useFakeTimers()
    const { viewport } = setup()
    vi.spyOn(title, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 140, left: 0, right: 300, width: 300, height: 40, x: 0, y: 100, toJSON: () => ({}) })
    title.focus()

    viewport.resize({ height: 460, offsetTop: 600 })
    expect(container.style.top).toBe('0px')
    expect(container.style.height).toBe('460px')

    viewport.resize({ height: 460, offsetTop: 570 })
    vi.advanceTimersToNextFrame()
    expect(container.style.top).toBe('0px')
    expect(container.style.height).toBe('460px')
    vi.useRealTimers()
  })

  test('the container is placed again on the next frame, as iOS can still be moving its visible area', () => {
    vi.useFakeTimers()
    const { viewport } = setup()
    vi.spyOn(title, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 140, left: 0, right: 300, width: 300, height: 40, x: 0, y: 100, toJSON: () => ({}) })
    title.focus()
    viewport.resize({ height: 460, offsetTop: 0 })

    Object.assign(window.visualViewport!, { offsetTop: 40, height: 420 })
    vi.advanceTimersToNextFrame()

    expect(container.style.top).toBe('0px')
    expect(container.style.height).toBe('420px')
    vi.useRealTimers()
  })

  test('B and E: when the keyboard closes, the page scrolls to where the container was, and nothing the container or the strip were given is left behind', () => {
    const { viewport } = setup()
    title.focus()
    viewport.resize({ height: 460, offsetTop: 0 })
    container.scrollTop = 1500

    viewport.resize({ height: 800, offsetTop: 0 })

    expect(page.scrollY).toBe(1500)
    document.documentElement.scrollTop = 1640
    expect(pageOffset().y).toBe(1640)
    document.documentElement.scrollTop = 0
    expect(container.style.cssText).toBe('color: red;')
    expect(document.body.style.cssText).toBe('background-color: rgb(250, 250, 250);')
    expect(document.documentElement.style.cssText).toBe('')
  })

  test('while the container is in use the bar is given the keyboard\'s height, so typing on the page keeps the bar on the keyboard', () => {
    const { viewport } = setup()
    vi.spyOn(title, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 140, left: 0, right: 300, width: 300, height: 40, x: 0, y: 100, toJSON: () => ({}) })
    expect(barInset()).toBe(0)
    title.focus()
    viewport.resize({ height: 460, offsetTop: 0 })
    expect(barInset()).toBe(340)
    viewport.resize({ height: 450, offsetTop: 0 })
    expect(barInset()).toBe(350)
    viewport.resize({ height: 800, offsetTop: 0 })
    expect(barInset()).toBe(0)
  })

  function onTitleNearTop() {
    vi.spyOn(title, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 140, left: 0, right: 300, width: 300, height: 40, x: 0, y: 100, toJSON: () => ({}) })
  }

  test('focus leaving the text hands the scroll position back at once, before iOS says the keyboard has gone, so the bar never waits raised over an empty space', () => {
    const { viewport } = setup()
    onTitleNearTop()
    const before = viewport.listening()
    title.focus()
    viewport.resize({ height: 460, offsetTop: 0 })
    container.scrollTop = 1400

    title.blur()

    expect(scrolledWith()).toBe(false)
    expect(page.scrollY).toBe(1400)
    expect(barInset()).toBe(0)
    viewport.resize({ height: 800 })
    expect(viewport.listening()).toBe(before)
  })

  test('focus moving from one text field to another keeps the container, with no hand-back between them', () => {
    const { viewport } = setup()
    onTitleNearTop()
    const notes = container.appendChild(document.createElement('textarea'))
    title.focus()
    viewport.resize({ height: 460, offsetTop: 0 })
    container.scrollTop = 1400
    const handBack = vi.mocked(window.scrollTo).mock.calls.length

    notes.focus()

    expect(scrolledWith()).toBe(true)
    expect(container.scrollTop).toBe(1400)
    expect(vi.mocked(window.scrollTo).mock.calls.length).toBe(handBack)
  })

  test('text that keeps the focus but is read-only for a moment (an editor rebuilt as a save makes a draft) is taken again by the next keystroke, with no new focus or keyboard change', () => {
    const { viewport } = setup()
    onTitleNearTop()
    title.focus()
    viewport.resize({ height: 460, offsetTop: 0 })
    title.contentEditable = 'false'
    viewport.resize({ height: 460, offsetTop: 0 })
    expect(scrolledWith()).toBe(false)

    title.contentEditable = 'true'
    document.dispatchEvent(new Event('selectionchange'))

    expect(scrolledWith()).toBe(true)
  })

  test('the keyboard hidden with the text still focused hands the position back, and showing it again by tapping the text takes the container again', () => {
    const { viewport } = setup()
    onTitleNearTop()
    title.focus()
    viewport.resize({ height: 460, offsetTop: 0 })
    viewport.resize({ height: 800, offsetTop: 0 })
    expect(scrolledWith()).toBe(false)

    viewport.resize({ height: 460, offsetTop: 0 })
    expect(scrolledWith()).toBe(true)
  })

  function openAndCloseOnce(viewport: ReturnType<typeof stubVisualViewport>) {
    title.focus()
    viewport.resize({ height: 460, offsetTop: 0 })
    title.blur()
    viewport.resize({ height: 800, offsetTop: 0 })
  }

  test('near the end of a page iOS pans the visible area down by the keyboard\'s height instead of covering the page, which leaves no gap to measure, so the keyboard is known by the visible area alone and the container still takes over', () => {
    const { viewport } = setup()
    title.focus()
    viewport.resize({ height: 460, offsetTop: 340 })

    expect(scrolledWith()).toBe(true)
    expect(page.scrollY).toBe(0)

    viewport.resize({ height: 460, offsetTop: 0 })
    expect(container.style.top).toBe('0px')
    expect(container.style.height).toBe('460px')
    expect(barInset()).toBe(340)
  })

  test('while the keyboard slides up iOS can report the page as only as tall as the area above it, for a frame, and the page never drops into that height', () => {
    const { viewport } = setup()
    title.focus()
    viewport.resize({ height: 460, offsetTop: 0 })
    expect(container.style.height).toBe('460px')

    vi.stubGlobal('innerHeight', 460)
    viewport.resize({ height: 460, offsetTop: 0 })

    expect(scrolledWith()).toBe(true)
    expect(container.style.height).toBe('460px')
    expect(barInset()).toBe(340)
  })

  test('a visible area made smaller by zooming in is not a keyboard', () => {
    const { viewport } = setup()
    title.focus()
    Object.assign(window.visualViewport!, { scale: 2 })
    viewport.resize({ height: 400, offsetTop: 0 })

    expect(scrolledWith()).toBe(false)
  })

  test('the first keyboard of a visit is waited for, as nothing is known of its height', () => {
    setup()
    title.focus()

    expect(scrolledWith()).toBe(false)
    expect(barInset()).toBe(0)
  })

  test('after that, text taking the focus takes the container at once with the last keyboard\'s height, as iOS reports a keyboard only once it is up, so the page never shows under Safari\'s bars while it rises, and nothing jumps when it arrives', () => {
    const { viewport } = setup()
    openAndCloseOnce(viewport)
    vi.stubGlobal('scrollY', 900)
    page.scrollY = 900

    title.focus()

    expect(scrolledWith()).toBe(true)
    expect(container.style.top).toBe('0px')
    expect(container.style.height).toBe('460px')
    expect(container.scrollTop).toBe(900)
    expect(barInset()).toBe(340)

    viewport.resize({ height: 800, offsetTop: 0 })
    expect(scrolledWith()).toBe(true)
    expect(barInset()).toBe(340)

    viewport.resize({ height: 450, offsetTop: 0 })
    expect(container.style.height).toBe('450px')
    expect(barInset()).toBe(350)

    viewport.resize({ height: 800, offsetTop: 0 })
    expect(scrolledWith()).toBe(false)
  })

  test('when no keyboard comes within a second of that guess (a hardware keyboard), the container is let go and the page put back where it was', () => {
    vi.useFakeTimers()
    try {
      const { viewport } = setup()
      openAndCloseOnce(viewport)
      vi.advanceTimersByTime(2000)
      vi.stubGlobal('scrollY', 900)
      page.scrollY = 900

      title.focus()
      vi.advanceTimersByTime(999)
      expect(scrolledWith()).toBe(true)
      vi.advanceTimersByTime(1)

      expect(scrolledWith()).toBe(false)
      expect(page.scrollY).toBe(900)
      expect(barInset()).toBe(0)
      expect(container.style.cssText).toBe('color: red;')
    }
    finally {
      vi.useRealTimers()
    }
  })

  test('a text field focused and left with no keyboard (a hardware keyboard) leaves nothing listening', () => {
    const { viewport } = setup()
    const before = viewport.listening()
    title.focus()
    title.blur()
    expect(viewport.listening()).toBe(before)
  })

  test('typing on the page with the container in use lifts the text by scrolling the container, not the page', () => {
    const { viewport } = setup()
    vi.spyOn(title, 'getBoundingClientRect').mockReturnValue({ top: 440, bottom: 480, left: 0, right: 300, width: 300, height: 40, x: 0, y: 440, toJSON: () => ({}) })
    const lift = vi.spyOn(container, 'scrollBy').mockImplementation(() => {})
    title.focus()
    viewport.resize({ height: 460, offsetTop: 0 })

    expect(lift).toHaveBeenCalledExactlyOnceWith({ top: 287 })
    expect(window.scrollBy).not.toHaveBeenCalled()
  })

  test.each([
    ['outside edit mode', () => { editing.value = false }, () => title],
    ['on a screen wider than a phone', () => onPhone(false), () => title],
    ['typing in a dialog', () => {}, () => dialogInput],
  ])('C: nothing changes %s', (_name, arrange, target) => {
    arrange()
    const { viewport } = setup()
    target().focus()
    viewport.resize({ height: 460, offsetTop: 0 })

    expect(scrolledWith()).toBe(false)
    expect(container.style.cssText).toBe('color: red;')
    expect(page.scrollY).toBe(1200)
  })

  test.each([
    ['leaving edit mode', async () => {
      editing.value = false
      await Promise.resolve()
    }],
    ['unmounting', async (wrapper: { unmount: () => void }) => wrapper.unmount()],
  ])('D: %s while the keyboard is up hands the scroll position back to the page', async (_name, leave) => {
    const { viewport, wrapper } = setup()
    title.focus()
    viewport.resize({ height: 460, offsetTop: 0 })
    container.scrollTop = 900

    await leave(wrapper)

    expect(page.scrollY).toBe(900)
    expect(container.style.cssText).toBe('color: red;')
    expect(document.body.style.cssText).toBe('background-color: rgb(250, 250, 250);')
  })
})
