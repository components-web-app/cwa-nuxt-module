// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { defineComponent, h, useTemplateRef } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { pageHeight, useTypingClearOfKeyboard } from './keyboard-inset'
import { stubVisualViewport } from '../../../../test/utils/sheet-media'

enableAutoUnmount(afterEach)

const editing = { value: true }

const Page = defineComponent({
  setup() {
    const bar = useTemplateRef<HTMLElement>('bar')
    useTypingClearOfKeyboard(() => bar.value, () => editing.value)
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

  test('nothing moves when the text is already in the upper half of what is visible, or when no keyboard opens (a mouse and hardware keyboard)', () => {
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
    at(notes, 420)

    notes.focus()

    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 267 })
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

describe('the page height the keyboard is measured against', () => {
  afterEach(() => {
    document.body.replaceChildren()
    vi.unstubAllGlobals()
  })

  test('keeps the last real height while typing when the page briefly reports only the area above the keyboard, and takes a smaller height otherwise', () => {
    const field = document.createElement('input')
    document.body.append(field)
    vi.stubGlobal('innerHeight', 800)
    const viewport = stubVisualViewport({ height: 800 })
    expect(pageHeight()).toBe(800)

    field.focus()
    vi.stubGlobal('innerHeight', 460)
    viewport.resize({ height: 460 })
    expect(pageHeight()).toBe(800)

    vi.stubGlobal('innerHeight', 600)
    viewport.resize({ height: 300 })
    expect(pageHeight()).toBe(600)

    field.blur()
    vi.stubGlobal('innerHeight', 500)
    viewport.resize({ height: 500 })
    expect(pageHeight()).toBe(500)
  })
})
