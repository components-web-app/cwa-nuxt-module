// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { defineComponent, h, useTemplateRef } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { useTypingClearOfKeyboard } from './typing-clear-of-keyboard'
import { stubVisualViewport } from '../../../../test/utils/sheet-media'

enableAutoUnmount(afterEach)

const editing = { value: true }
let holder: { scrollBy: ReturnType<typeof vi.fn> } | undefined

const Page = defineComponent({
  setup() {
    const bar = useTemplateRef<HTMLElement>('bar')
    useTypingClearOfKeyboard(() => bar.value, () => editing.value, () => holder ?? window)
    return () => h('div', [
      h('h1', { 'contenteditable': 'true', 'data-testid': 'title' }, 'About us'),
      h('textarea', { 'data-testid': 'notes' }),
      h('input', { 'type': 'checkbox', 'data-testid': 'tick' }),
      h('div', { role: 'dialog' }, [h('input', { 'type': 'text', 'data-testid': 'in-dialog' })]),
      h('div', { ref: 'bar' }, [h('input', { 'type': 'text', 'data-testid': 'in-bar' })]),
    ])
  },
})

function at(el: Element, top: number) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 40, left: 0, right: 300, width: 300, height: 40, x: 0, y: top, toJSON: () => ({}) })
}

describe('typing on the page with the on-screen keyboard up (iOS 26)', () => {
  let scrollBy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.stubGlobal('innerHeight', 800)
    scrollBy = vi.fn()
    vi.stubGlobal('scrollBy', scrollBy)
    editing.value = true
    holder = undefined
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function setup() {
    const viewport = stubVisualViewport({ height: 800 })
    const wrapper = mount(Page, { attachTo: document.body })
    const get = (id: string) => wrapper.get(`[data-testid="${id}"]`).element as HTMLElement
    return { viewport, wrapper, get }
  }

  test('once the keyboard opens, the text being typed into moves up to a third of the way down what is visible, rather than resting on the keyboard\'s floating bar', () => {
    const { viewport, get } = setup()
    const title = get('title')
    at(title, 440)

    title.focus()
    expect(scrollBy).not.toHaveBeenCalled()

    viewport.resize({ height: 460, offsetTop: 0 })
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 287 })

    viewport.resize({ height: 450, offsetTop: 0 })
    expect(scrollBy).toHaveBeenCalledOnce()
  })

  test('the visible area\'s own scroll is allowed for, and a textarea counts too', () => {
    const { viewport, get } = setup()
    const notes = get('notes')
    at(notes, 700)

    notes.focus()
    viewport.resize({ height: 450, offsetTop: 120 })

    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 430 })
  })

  test('while the page is held in its container, iOS still reporting the old page scroll as its visible area\'s offset is ignored: the text is lifted within the container, measured from the top of the screen (a title tapped low on the page stayed under the bar)', () => {
    holder = { scrollBy: vi.fn() }
    const { viewport, get } = setup()
    const title = get('title')
    at(title, 440)

    title.focus()
    viewport.resize({ height: 384, offsetTop: 574 })

    expect(holder.scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 312 })
    expect(scrollBy).not.toHaveBeenCalled()
  })

  test('nothing moves when the text is already in view, or when no keyboard opens (a mouse and hardware keyboard)', () => {
    const { viewport, get } = setup()
    const title = get('title')
    at(title, 150)

    title.focus()
    viewport.resize({ height: 460 })
    expect(scrollBy).not.toHaveBeenCalled()

    title.blur()
    viewport.resize({ height: 800 })
    at(title, 700)
    title.focus()
    viewport.resize({ height: 800 })
    expect(scrollBy).not.toHaveBeenCalled()
  })

  test('moving into a field with the keyboard already up moves it at once', () => {
    const { viewport, get } = setup()
    viewport.resize({ height: 460 })
    const notes = get('notes')
    at(notes, 430)

    notes.focus()

    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 277 })
  })

  test('text already in view above the manager bar stays where it is, even in the lower half, so selecting it again never moves the page; text the bar would cover moves up a third of the way', () => {
    const { viewport, wrapper, get } = setup()
    at(wrapper.get('[data-testid="in-bar"]').element.parentElement!, 380)
    viewport.resize({ height: 460 })
    const title = get('title')
    const notes = get('notes')

    at(title, 300)
    title.focus()
    expect(scrollBy).not.toHaveBeenCalled()

    at(notes, 350)
    notes.focus()
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 197 })
  })

  test('the manager bar, dialogs and controls that take no typing are left to themselves', () => {
    const { viewport, get } = setup()
    viewport.resize({ height: 460 })
    for (const id of ['in-bar', 'in-dialog', 'tick']) {
      at(get(id), 440)
      get(id).focus()
    }

    expect(scrollBy).not.toHaveBeenCalled()
  })

  test('outside edit mode a page\'s own fields are left to the browser', () => {
    editing.value = false
    const { viewport, get } = setup()
    viewport.resize({ height: 460 })
    at(get('notes'), 440)

    get('notes').focus()

    expect(scrollBy).not.toHaveBeenCalled()
    expect(viewport.listening()).toBe(0)
  })

  test('leaving the text, or unmounting, stops waiting for the keyboard', () => {
    const { viewport, wrapper, get } = setup()
    const title = get('title')
    title.focus()
    expect(viewport.listening()).toBe(1)

    title.blur()
    expect(viewport.listening()).toBe(0)

    title.focus()
    wrapper.unmount()
    expect(viewport.listening()).toBe(0)
  })
})
