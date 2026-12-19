// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { defineComponent, h, ref, useTemplateRef } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { HIDE_FADE, KEYBOARD_HEIGHT_KEY, SHOW_FADE, useKeyboardScroller } from './keyboard-scroller'
import { onPhone, stubVisualViewport } from '../../../../test/utils/sheet-media'

enableAutoUnmount(afterEach)

const editing = ref(true)
const selected = ref<HTMLElement>()
let spacer: HTMLElement
let barInset: () => number
let barHidden: () => boolean

const Manager = defineComponent({
  setup() {
    const bar = useTemplateRef<HTMLElement>('bar')
    const scroller = useKeyboardScroller(() => bar.value, () => spacer, () => editing.value, node => selected.value?.contains(node) ?? false)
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
    selected.value = undefined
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

  function tap(element: HTMLElement, clientY = 0) {
    element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY }))
    element.focus()
  }

  function typingInTitle() {
    const parts = setup()
    tap(title)
    parts.viewport.resize({ height: 460 })
    vi.advanceTimersByTime(300)
    expect(barHidden()).toBe(false)
    scrollBy.mockClear()
    return parts
  }

  const cover = () => document.querySelector<HTMLElement>('[data-cwa-keyboard-cover]')

  test('text on the page taking the focus hides the bar, as the keyboard is about to move', () => {
    setup()
    tap(title)
    expect(barHidden()).toBe(true)
  })

  test('a field in the bar, a desktop and a page not being edited never hide it', () => {
    const { wrapper } = setup()
    ;(wrapper.get('[data-testid="in-bar"]').element as HTMLElement).focus()
    expect(barHidden()).toBe(false)

    button.focus()
    onPhone(false)
    tap(title)
    expect(barHidden()).toBe(false)

    button.focus()
    onPhone()
    editing.value = false
    tap(title)
    expect(barHidden()).toBe(false)
  })

  test('the bar comes back 250 ms after the focus when no keyboard starts, as with a hardware one', () => {
    setup()
    tap(title)
    vi.advanceTimersByTime(249)
    expect(barHidden()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(barHidden()).toBe(false)
  })

  test('it stays hidden while the visible area keeps resizing, and comes back 300 ms after the last change with the keyboard up', () => {
    const { viewport } = setup()
    tap(title)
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
    tap(title)
    vi.advanceTimersByTime(250)
    window.dispatchEvent(new Event('scroll'))
    expect(barHidden()).toBe(false)
  })

  test('moving from one text to another with the keyboard up hides it until things settle, with no scroll of our own', () => {
    typingInTitle()
    tap(other)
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
    tap(title)
    vi.advanceTimersByTime(250)
    button.focus()
    expect(barHidden()).toBe(false)
  })

  describe('text taller than the screen, whose top is nowhere near where it was tapped', () => {
    beforeEach(() => {
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(-900, 2000))
      title.style.lineHeight = '20px'
      title.textContent = 'Body text'
    })

    test('scrolls the tapped line above the keyboard, never the top of the text', () => {
      setup()
      tap(title, 700)
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 700 - 10 - (800 - 376 - 20) / 2, behavior: 'auto' })
    })

    test('focused after the tap has ended, scrolls to its cursor, or stays put when no cursor is in it yet', () => {
      setup()
      title.focus()
      expect(scrollBy).not.toHaveBeenCalled()
      button.focus()

      const range = document.createRange()
      range.setStart(title.firstChild!, 2)
      vi.spyOn(range, 'getBoundingClientRect').mockReturnValue(rect(600, 20))
      window.getSelection()!.removeAllRanges()
      window.getSelection()!.addRange(range)
      title.focus()
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 600 - (800 - 376 - 20) / 2, behavior: 'smooth' })
    })
  })

  describe('Edit on page in the bar focuses long text with the cursor at its end, which Safari gives no size', () => {
    let cursor: { top: number, height: number }

    beforeEach(() => {
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(-100, 900))
      title.style.lineHeight = '20px'
      title.textContent = 'Body text'
      cursor = { top: 780, height: 20 }
      vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(function (this: Range) {
        return this.startContainer === title.firstChild && this.startOffset === 8 && this.endOffset === 9 ? rect(cursor.top, cursor.height) : rect(0, 0)
      })
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    function putCursorAtEnd() {
      window.getSelection()!.setBaseAndExtent(title.firstChild!, 9, title.firstChild!, 9)
    }

    function pressEditOnPage(wrapper: ReturnType<typeof setup>['wrapper']) {
      wrapper.get('[data-testid="bar-button"]').element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY: 750 }))
      title.focus()
      putCursorAtEnd()
    }

    test('the page scrolls once, before the keyboard, to the line with the cursor, never to where the button was', () => {
      const { wrapper } = setup()
      pressEditOnPage(wrapper)
      vi.advanceTimersByTime(20)
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 780 - (800 - 376 - 20) / 2, behavior: 'auto' })
    })

    test('also when the next frame comes before the press has ended', () => {
      const frames: FrameRequestCallback[] = []
      vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
      const { wrapper } = setup()
      pressEditOnPage(wrapper)
      frames.forEach(frame => frame(0))
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 780 - (800 - 376 - 20) / 2, behavior: 'auto' })
    })

    test('a cursor the bar would come back over is scrolled clear of it, never the top of the text', () => {
      const { wrapper, viewport } = setup()
      vi.spyOn(spacer, 'offsetHeight', 'get').mockReturnValue(150)
      pressEditOnPage(wrapper)
      vi.advanceTimersByTime(20)
      scrollBy.mockClear()
      cursor.top = 400
      viewport.resize({ height: 460 })
      vi.advanceTimersByTime(300)
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: Math.round(400 - 310 / 3) })
    })

    test('a cursor in view is left alone', () => {
      const { wrapper, viewport } = setup()
      pressEditOnPage(wrapper)
      vi.advanceTimersByTime(20)
      scrollBy.mockClear()
      cursor.top = 200
      viewport.resize({ height: 460 })
      vi.advanceTimersByTime(700)
      expect(scrollBy).not.toHaveBeenCalled()
    })

    test('with no way to tell where the cursor is, text taller than what shows is left where it is', () => {
      const { wrapper, viewport } = setup()
      cursor.height = 0
      pressEditOnPage(wrapper)
      vi.advanceTimersByTime(20)
      scrollBy.mockClear()
      viewport.resize({ height: 460 })
      vi.advanceTimersByTime(700)
      expect(scrollBy).not.toHaveBeenCalled()
    })

    test('a cursor in an empty paragraph is found by that paragraph', () => {
      title.innerHTML = '<p>One</p><p><br></p>'
      const empty = title.lastElementChild!
      vi.mocked(Range.prototype.getBoundingClientRect).mockImplementation(function (this: Range) {
        return this.startContainer === empty && !this.collapsed ? rect(780, 20) : rect(0, 0)
      })
      const { wrapper } = setup()
      wrapper.get('[data-testid="bar-button"]').element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY: 750 }))
      title.focus()
      window.getSelection()!.setBaseAndExtent(empty, 0, empty, 0)
      vi.advanceTimersByTime(20)
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 780 - (800 - 376 - 20) / 2, behavior: 'auto' })
    })
  })

  describe('text in the component already selected is tapped again: iOS alone scrolls the page', () => {
    function holdField() {
      const field = document.body.appendChild(document.createElement('input'))
      field.setAttribute('data-cwa-keyboard-hold', '')
      vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(rect(700, 20))
      return field
    }

    test.each([
      ['as its editor takes the focus', () => tap(title, 700)],
      ['as a field holds the keyboard for an editor still loading', () => {
        title.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY: 700 }))
        holdField().focus()
      }],
      ['as its editor takes the focus late', () => {
        title.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY: 700 }))
        vi.advanceTimersByTime(50)
        title.focus()
      }],
      ['as Edit is chosen in the menu its link opened', () => {
        title.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY: 700 }))
        const menu = document.body.appendChild(document.createElement('div'))
        menu.setAttribute('role', 'menu')
        menu.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
        holdField().focus()
      }],
    ])('%s', (_, focusText) => {
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(690))
      selected.value = title
      const { viewport } = setup()
      focusText()
      title.focus()
      viewport.resize({ height: 460 })
      vi.advanceTimersByTime(2000)
      expect(scrollBy).not.toHaveBeenCalled()
      expect(barHidden()).toBe(false)
    })

    test('and text in another component is scrolled to as before', () => {
      vi.spyOn(other, 'getBoundingClientRect').mockReturnValue(rect(690))
      selected.value = title
      setup()
      tap(title)
      button.focus()
      tap(other, 700)
      expect(scrollBy).toHaveBeenCalledTimes(1)
    })
  })

  describe('text focused by the page after the tap has ended, which brings no keyboard on iOS', () => {
    test('is scrolled to smoothly, and the bar stays', () => {
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(500))
      setup()
      title.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      vi.advanceTimersByTime(1)
      title.focus()
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 500 - (800 - 376 - 40) / 2, behavior: 'smooth' })
      expect(barHidden()).toBe(false)
    })

    test('is scrolled to at once under reduced motion', () => {
      const phone = window.matchMedia
      vi.stubGlobal('matchMedia', (query: string) => query.includes('reduced-motion') ? { matches: true } : phone(query))
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(500))
      setup()
      title.focus()
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ behavior: 'auto' }))
    })

    test('still hides the bar if a keyboard comes after all', () => {
      const { viewport } = setup()
      title.focus()
      viewport.resize({ height: 460 })
      expect(barHidden()).toBe(true)
    })
  })

  test('while the tapped text\'s editor is still loading the bar stays away, as it would cover the text the editor is looked for under, and comes back once the editor has the focus or the wait is given up', () => {
    setup()
    const hold = () => {
      const field = document.body.appendChild(document.createElement('input'))
      field.setAttribute('data-cwa-keyboard-hold', '')
      tap(field)
      return field
    }
    const slow = hold()
    vi.advanceTimersByTime(2500)
    expect(barHidden()).toBe(true)
    title.focus()
    slow.remove()
    vi.advanceTimersByTime(600)
    expect(barHidden()).toBe(false)

    button.focus()
    const never = hold()
    vi.advanceTimersByTime(3000)
    expect(barHidden()).toBe(true)
    never.remove()
    vi.advanceTimersByTime(250)
    expect(barHidden()).toBe(false)
  })

  test('the field holding the keyboard open scrolls the page and hides the bar as tapped text does, and handing the focus to the editor scrolls no more', () => {
    setup()
    const hold = document.body.appendChild(document.createElement('input'))
    hold.setAttribute('data-cwa-keyboard-hold', '')
    vi.spyOn(hold, 'getBoundingClientRect').mockReturnValue(rect(500))
    hold.focus()
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ behavior: 'auto' }))
    expect(barHidden()).toBe(true)

    vi.advanceTimersByTime(200)
    title.focus()
    expect(scrollBy).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(599)
    expect(barHidden()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(barHidden()).toBe(false)
  })

  describe('before the keyboard comes, the page scrolls once so the text is where iOS will centre it, above the keyboard', () => {
    test('guessing 47% of the screen for a keyboard never seen', () => {
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(500))
      setup()
      tap(title)
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 500 - (800 - 376 - 40) / 2, behavior: 'auto' })
    })

    test('using the height this phone\'s keyboard had last time', () => {
      localStorage.setItem(KEYBOARD_HEIGHT_KEY, '300')
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(500))
      setup()
      tap(title)
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 500 - (800 - 300 - 40) / 2, behavior: 'auto' })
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
      tap(other)
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 500 - (800 - 340 - 40) / 2, behavior: 'auto' })
    })

    test('text already where it will be is not moved', () => {
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(193))
      setup()
      tap(title)
      expect(scrollBy).not.toHaveBeenCalled()
    })
  })

  describe('once the keyboard has settled, the caret is checked once per focus', () => {
    test('a caret under the bar is scrolled to a third of the way down what shows, and the bar waits for that scroll to settle', () => {
      const { viewport } = setup()
      vi.spyOn(spacer, 'offsetHeight', 'get').mockReturnValue(160)
      tap(title)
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
      const { viewport } = setup()
      vi.spyOn(spacer, 'offsetHeight', 'get').mockReturnValue(160)
      tap(title)
      scrollBy.mockClear()
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(-60))
      viewport.resize({ height: 460 })
      vi.advanceTimersByTime(300)
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: Math.round(-60 - 300 / 3) })
    })

    test('a caret in view is never moved, and a scroll made after the check is never undone', () => {
      const { viewport } = setup()
      vi.spyOn(spacer, 'offsetHeight', 'get').mockReturnValue(160)
      tap(title)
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
    tap(title)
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
      tap(other)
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

  describe('pressing a button in the bar while typing, as Publish', () => {
    function pressInSafari(element: HTMLElement) {
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      element.dispatchEvent(down)
      down.defaultPrevented || (document.activeElement as HTMLElement).blur()
      const barWasThere = !barHidden()
      element.click()
      return { prevented: down.defaultPrevented, barWasThere }
    }

    test('keeps the focus in the page text, so the keyboard and the bar stay put and the press counts the first time', () => {
      const { wrapper } = typingInTitle()
      const pressed = vi.fn(() => document.activeElement)
      const publish = wrapper.get('[data-testid="bar-button"]').element as HTMLElement
      publish.addEventListener('click', pressed)
      expect(pressInSafari(publish).barWasThere).toBe(true)
      expect(pressed).toHaveReturnedWith(title)
      expect(barHidden()).toBe(false)
    })

    test('a field in the bar keeps the focus until the press has landed, then gives it up before the button acts, so its value is checked first', () => {
      const { wrapper, viewport } = setup()
      const field = wrapper.get('[data-testid="in-bar"]').element as HTMLElement
      const publish = wrapper.get('[data-testid="bar-button"]').element as HTMLElement
      field.focus()
      viewport.resize({ height: 460 })
      const order: string[] = []
      field.addEventListener('blur', () => order.push('blur'))
      publish.addEventListener('click', () => order.push('click'))
      expect(pressInSafari(publish).barWasThere).toBe(true)
      expect(order).toEqual(['blur', 'click'])
    })

    test('a field in the bar can still be tapped into, and with no keyboard, or on a desktop, a press moves the focus as usual', () => {
      const { wrapper } = typingInTitle()
      const publish = wrapper.get('[data-testid="bar-button"]').element as HTMLElement
      expect(pressInSafari(wrapper.get('[data-testid="in-bar"]').element as HTMLElement).prevented).toBe(false)

      title.focus()
      onPhone(false)
      expect(pressInSafari(publish).prevented).toBe(false)

      onPhone()
      title.focus()
      stubVisualViewport({ height: 800 })
      expect(pressInSafari(publish).prevented).toBe(false)
    })
  })

  describe('with no on-screen keyboard, a cursor the bar comes up over is scrolled clear of it', () => {
    beforeEach(() => {
      selected.value = undefined
    })

    function clickText(y: number) {
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(y, 20))
      const parts = setup()
      vi.spyOn(spacer, 'offsetHeight', 'get').mockReturnValue(150)
      tap(title, y + 10)
      scrollBy.mockClear()
      return parts
    }

    test('on a desktop or tablet, by just enough to leave a line below it', () => {
      onPhone(false)
      clickText(700)
      expect(scrollBy).not.toHaveBeenCalled()
      vi.advanceTimersByTime(250)
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 720 + 20 - 650, behavior: 'smooth' })
      expect(barHidden()).toBe(false)
    })

    test('at once under reduced motion', () => {
      onPhone(false, { reducedMotion: true })
      clickText(700)
      vi.advanceTimersByTime(250)
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 90, behavior: 'auto' })
    })

    test('on a phone with a hardware keyboard, as the bar comes back', () => {
      clickText(700)
      vi.advanceTimersByTime(250)
      expect(barHidden()).toBe(true)
      expect(scrollBy).toHaveBeenCalledOnce()
      vi.advanceTimersByTime(300)
      expect(barHidden()).toBe(false)
      expect(scrollBy).toHaveBeenCalledOnce()
    })

    test('and a phone keyboard that comes late still gets its own check', () => {
      const { viewport } = clickText(300)
      vi.advanceTimersByTime(250)
      expect(scrollBy).not.toHaveBeenCalled()
      vi.mocked(title.getBoundingClientRect).mockReturnValue(rect(400, 20))
      viewport.resize({ height: 460 })
      vi.advanceTimersByTime(300)
      expect(scrollBy).toHaveBeenCalledOnce()
    })

    test('never one in view, nor one above the screen on a desktop', () => {
      onPhone(false)
      clickText(600)
      vi.advanceTimersByTime(1000)
      expect(scrollBy).not.toHaveBeenCalled()
      button.focus()
      vi.mocked(title.getBoundingClientRect).mockReturnValue(rect(-60, 20))
      tap(title)
      vi.advanceTimersByTime(1000)
      expect(scrollBy).not.toHaveBeenCalled()
    })

    test('never in the component already selected', () => {
      onPhone(false)
      selected.value = title
      clickText(700)
      vi.advanceTimersByTime(1000)
      expect(scrollBy).not.toHaveBeenCalled()
    })

    test('never outside edit mode', () => {
      onPhone(false)
      editing.value = false
      clickText(700)
      vi.advanceTimersByTime(1000)
      expect(scrollBy).not.toHaveBeenCalled()
    })

    test('a tablet waiting for a slow editor keeps its bar', () => {
      onPhone(false)
      setup()
      const hold = document.body.appendChild(document.createElement('input'))
      hold.setAttribute('data-cwa-keyboard-hold', '')
      tap(hold)
      vi.advanceTimersByTime(1000)
      expect(barHidden()).toBe(false)
      expect(scrollBy).not.toHaveBeenCalled()
    })
  })

  describe('moving from a field in the bar to page text with the keyboard up', () => {
    function moveToTitle() {
      const parts = setup()
      ;(parts.wrapper.get('[data-testid="in-bar"]').element as HTMLElement).focus()
      parts.viewport.resize({ height: 460 })
      title.focus()
      return parts
    }

    test('leaves the bar where it is, as the keyboard is not moving', () => {
      moveToTitle()
      expect(barHidden()).toBe(false)
      vi.advanceTimersByTime(700)
      expect(barHidden()).toBe(false)
      expect(scrollBy).not.toHaveBeenCalled()
    })

    test('still hides it if the keyboard does change height, or the page scrolls', () => {
      const { viewport } = moveToTitle()
      viewport.resize({ height: 420 })
      expect(barHidden()).toBe(true)
      vi.advanceTimersByTime(300)
      expect(barHidden()).toBe(false)
    })

    test('still scrolls a cursor the bar covers into view', () => {
      vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(440))
      moveToTitle()
      vi.advanceTimersByTime(600)
      expect(scrollBy).toHaveBeenCalledOnce()
    })
  })

  test('leaving edit mode shows the bar and leaves nothing behind', async () => {
    typingInTitle()
    tap(other)
    editing.value = false
    await Promise.resolve()
    expect(barHidden()).toBe(false)
    expect(barInset()).toBe(0)
    expect(cover()!.style.display).toBe('none')
  })
})
