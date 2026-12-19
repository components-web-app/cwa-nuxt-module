// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, ref } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'
import type { ResourceModelField } from '#cwa/resources/model-editors'
import InlineEdit from '#cwa/templates/components/core/ui/InlineEdit.vue'
import { editClickPoints, replayEditClick } from './edit-on-click'
import type { EditClickDom, EditPoints } from './edit-on-click'

const cwa = await vi.hoisted(async () => ({ services: new (await import('#cwa/cwa-services')).CwaServices(), resources: { isIriPublishableEquivalent: () => false } }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => cwa }))

enableAutoUnmount(afterEach)

afterEach(() => {
  document.body.innerHTML = ''
  window.getSelection()?.removeAllRanges()
})

const frame = () => new Promise<void>(resolve => setTimeout(resolve, 0))

function click(target: Element, init: MouseEventInit = {}) {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: 40, clientY: 12, ...init })
  Object.defineProperty(event, 'target', { value: target })
  return event
}

function stack() {
  let active = false
  return {
    get active() {
      return active
    },
    replayClick: vi.fn((dispatch: () => void) => {
      active = true
      try {
        dispatch()
      }
      finally {
        active = false
      }
    }),
  }
}

function dom(under: () => Element | null, caret: (x: number, y: number) => { node: Node, offset: number } | undefined, rectOf: EditClickDom['rectOf'] = () => ({ left: 0, top: 0, width: 10, height: 10 })): EditClickDom {
  return { elementFromPoint: vi.fn(() => under()), caretFromPoint: vi.fn(caret), frame, rectOf }
}

function points(edit: EditPoints | undefined) {
  return edit && { start: edit.start, ...(edit.end ? { end: edit.end } : {}) }
}

function fieldModel(initial: string) {
  const model: ResourceModelField<string> = {
    model: ref(initial),
    state: ref<CwaFieldState>({ status: 'idle', waiting: false, slow: false }),
    remoteChange: computed(() => undefined),
    focusListeners: { onFocusin: vi.fn(), onFocusout: vi.fn(), onPointerdown: vi.fn() },
    editorKey: { iri: () => '/component/title', field: 'title' },
  }
  return model
}

function textOf(element: Element | null | undefined) {
  return element?.firstChild ?? undefined
}

describe('editClickPoints (#648)', () => {
  function optedIn() {
    const component = document.body.appendChild(document.createElement('div'))
    const text = component.appendChild(document.createElement('p'))
    text.setAttribute('data-cwa-edit-on-click', '')
    const word = text.appendChild(document.createElement('strong'))
    word.textContent = 'kitchen'
    const plain = component.appendChild(document.createElement('span'))
    return { component, text, word, plain }
  }

  test('a click on opted-in text is an edit at the click point', () => {
    const { word } = optedIn()

    expect(points(editClickPoints(click(word), { target: word, x: 40, y: 12 }))).toEqual({ start: { x: 40, y: 12 } })
  })

  test('a click outside opted-in text is not, so it only selects', () => {
    const { plain } = optedIn()

    expect(editClickPoints(click(plain), { target: plain, x: 40, y: 12 })).toBeUndefined()
  })

  test('a drag that starts and ends in opted-in text carries where it started and where it ended', () => {
    const { text, word } = optedIn()
    window.getSelection()!.setBaseAndExtent(word.firstChild!, 1, word.firstChild!, 5)

    expect(points(editClickPoints(click(text, { clientX: 90, clientY: 14 }), { target: word, x: 30, y: 10 }))).toEqual({ start: { x: 30, y: 10 }, end: { x: 90, y: 14 } })
  })

  test('a drag that leaves the opted-in text is not an edit, so the text selection keeps the selection as it was', () => {
    const { component, word } = optedIn()
    window.getSelection()!.setBaseAndExtent(word.firstChild!, 1, word.firstChild!, 5)

    expect(editClickPoints(click(component), { target: word, x: 30, y: 10 })).toBeUndefined()
  })

  test('a click in text already being edited is left to its editor', () => {
    const { text, word } = optedIn()
    text.setAttribute('contenteditable', 'true')

    expect(editClickPoints(click(word), { target: word, x: 40, y: 12 })).toBeUndefined()
  })

  test('a click with no element pressed on, as when the press landed on the document, is judged by where it was released', () => {
    const { word, plain } = optedIn()

    expect(points(editClickPoints(click(word), { target: document, x: 40, y: 12 }))).toEqual({ start: { x: 40, y: 12 } })
    expect(editClickPoints(click(plain), { target: document, x: 40, y: 12 })).toBeUndefined()
  })

  test('keeps where the pressed element and each element around it were on screen, so the point can follow the text if the page moves', () => {
    const { component, text, word } = optedIn()
    const tops = new Map<Element, number>([[word, 300], [text, 296], [component, 280]])
    const rectOf = (element: Element) => ({ left: 10, top: tops.get(element) ?? 0, width: 10, height: 10 })

    const anchors = editClickPoints(click(word), { target: word, x: 40, y: 12 }, rectOf)!.anchors

    expect(anchors.slice(0, 3)).toEqual([{ element: word, left: 10, top: 300 }, { element: text, left: 10, top: 296 }, { element: component, left: 10, top: 280 }])
    expect(anchors.at(-1)!.element).toBe(document.documentElement)
  })
})

describe('replayEditClick (#648)', () => {
  test('replays the click on what is under the point once the page has redrawn, as a click the selection ignores and that follows no link', async () => {
    const link = document.body.appendChild(document.createElement('a'))
    link.setAttribute('href', '/elsewhere')
    const heard: { event: MouseEvent, replaying: boolean }[] = []
    const stackManager = stack()
    link.addEventListener('click', event => heard.push({ event, replaying: stackManager.active }))
    let shown: Element | null = null

    const replay = replayEditClick(stackManager, { start: { x: 40, y: 12 } }, dom(() => shown, () => undefined))
    shown = link
    await replay

    expect(heard).toHaveLength(1)
    expect(heard[0]!.replaying).toBe(true)
    expect(heard[0]!.event.defaultPrevented).toBe(true)
    expect([heard[0]!.event.clientX, heard[0]!.event.clientY]).toEqual([40, 12])
  })

  test('one click into an editor that opens on click starts editing and puts the caret at the clicked character', async () => {
    const wrapper = mount(InlineEdit, { props: { model: fieldModel('How we build a kitchen'), label: 'Title' }, attachTo: document.body })
    const under = () => wrapper.find('[data-testid="inline-edit-editor"]').exists() ? wrapper.get('[data-testid="inline-edit-editor"]').element : wrapper.get('[data-testid="inline-edit-value"]').element

    await replayEditClick(stack(), { start: { x: 40, y: 12 } }, dom(under, () => ({ node: textOf(under())!, offset: 7 })))

    const editor = wrapper.get<HTMLElement>('[data-testid="inline-edit-editor"]').element
    expect(document.activeElement).toBe(editor)
    const selection = window.getSelection()!
    expect([selection.anchorNode, selection.anchorOffset, selection.isCollapsed]).toEqual([editor.firstChild, 7, true])
  })

  test('text the manager bar has come up over while its editor loads is scrolled clear of the bar, once even on a site that scrolls smoothly, and gets the caret', async () => {
    vi.stubGlobal('innerHeight', 800)
    const bar = document.body.appendChild(document.createElement('div'))
    bar.setAttribute('data-testid', 'manager-bar')
    vi.spyOn(bar, 'offsetHeight', 'get').mockReturnValue(150)
    const editor = document.body.appendChild(document.createElement('p'))
    editor.textContent = 'How we build a kitchen'
    let top = 700
    const scrollBy = vi.fn(({ top: by }: ScrollToOptions) => void setTimeout(() => {
      top -= by!
    }, 20))
    vi.stubGlobal('scrollBy', scrollBy)
    let frames = 0
    const under = (_: number, y: number) => {
      if (y > 650) {
        return bar
      }
      if (++frames > 3) {
        editor.contentEditable = 'true'
        editor.focus()
      }
      return editor
    }
    const at = { ...dom(() => null, () => ({ node: editor.firstChild!, offset: 7 }), element => ({ left: 0, top: element === editor ? top : 0, width: 10, height: 20 })), elementFromPoint: vi.fn(under) }

    await replayEditClick(stack(), { start: { x: 40, y: 712 }, anchors: [{ element: editor, left: 0, top: 700 }] }, at)
    vi.unstubAllGlobals()

    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 712 + 48 - 650 })
    expect(document.activeElement).toBe(editor)
    expect([window.getSelection()!.anchorNode, window.getSelection()!.anchorOffset]).toEqual([editor.firstChild, 7])
    expect(at.caretFromPoint).toHaveBeenCalledWith(40, 602)
  })

  test('an editor that mounts only after the component is selected still gets the click point', async () => {
    const selected = ref(false)
    const model = fieldModel('How we build a kitchen')
    const Component = defineComponent(() => () => h('h1', selected.value ? h(InlineEdit, { model, label: 'Title' }) : h('span', { 'data-cwa-edit-on-click': '' }, 'How we build a kitchen')))
    const wrapper = mount(Component, { attachTo: document.body })
    const under = () => wrapper.element.querySelector('[contenteditable]') ?? wrapper.element.querySelector('[data-cwa-edit-on-click]')

    selected.value = true
    await replayEditClick(stack(), { start: { x: 40, y: 12 } }, dom(under, () => ({ node: textOf(under())!, offset: 4 })))

    const editor = wrapper.get<HTMLElement>('[data-testid="inline-edit-editor"]').element
    expect(document.activeElement).toBe(editor)
    expect([window.getSelection()!.anchorNode, window.getSelection()!.anchorOffset]).toEqual([editor.firstChild, 4])
  })

  test('a drag over the text selects the same range in the editor, from where it started to where it ended', async () => {
    const wrapper = mount(InlineEdit, { props: { model: fieldModel('How we build a kitchen'), label: 'Title' }, attachTo: document.body })
    const under = () => wrapper.find('[data-testid="inline-edit-editor"]').exists() ? wrapper.get('[data-testid="inline-edit-editor"]').element : wrapper.get('[data-testid="inline-edit-value"]').element

    await replayEditClick(stack(), { start: { x: 90, y: 12 }, end: { x: 30, y: 12 } }, dom(under, x => ({ node: textOf(under())!, offset: x === 90 ? 12 : 4 })))

    const editor = wrapper.get<HTMLElement>('[data-testid="inline-edit-editor"]').element
    const selection = window.getSelection()!
    expect([selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset]).toEqual([editor.firstChild, 12, editor.firstChild, 4])
    expect(selection.toString()).toBe('we build')
  })

  test('waits for an editor that takes focus frames later, as one loading a shared document, then places the caret', async () => {
    const text = document.body.appendChild(document.createElement('div'))
    text.textContent = 'Hello there'
    let frames = 0
    const slow: EditClickDom = {
      elementFromPoint: () => text,
      caretFromPoint: () => ({ node: text.firstChild!, offset: 5 }),
      frame: async () => {
        await frame()
        if (++frames === 4) {
          text.setAttribute('contenteditable', 'true')
          text.tabIndex = 0
          text.focus()
          window.getSelection()!.collapse(text.firstChild!, 0)
        }
      },
    }

    await replayEditClick(stack(), { start: { x: 40, y: 12 } }, slow)

    expect([window.getSelection()!.anchorNode, window.getSelection()!.anchorOffset]).toEqual([text.firstChild, 5])
  })

  test.each([
    ['presses elsewhere', () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
    ['types', () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))],
  ])('moves nothing once the admin %s while it waits', async (_name, act) => {
    const text = document.body.appendChild(document.createElement('div'))
    text.textContent = 'Hello there'
    let frames = 0
    const slow: EditClickDom = {
      elementFromPoint: () => text,
      caretFromPoint: () => ({ node: text.firstChild!, offset: 5 }),
      frame: async () => {
        await frame()
        ++frames === 2 && act()
        if (frames === 4) {
          text.setAttribute('contenteditable', 'true')
          text.tabIndex = 0
          text.focus()
          window.getSelection()!.collapse(text.firstChild!, 0)
        }
      },
    }

    await replayEditClick(stack(), { start: { x: 40, y: 12 } }, slow)
    await frame()

    expect(window.getSelection()!.anchorOffset).toBe(0)
  })

  test('places no caret in text that is not being edited, or in an editor that is not under the point', async () => {
    const text = document.body.appendChild(document.createElement('div'))
    text.textContent = 'Hello there'
    const other = document.body.appendChild(document.createElement('div'))
    other.setAttribute('contenteditable', 'true')
    other.textContent = 'Elsewhere'
    other.focus()
    window.getSelection()!.collapse(other.firstChild!, 2)
    const caretFromPoint = vi.fn(() => ({ node: text.firstChild!, offset: 5 }))

    await replayEditClick(stack(), { start: { x: 40, y: 12 } }, { elementFromPoint: () => text, caretFromPoint, frame: () => Promise.resolve() })

    expect(caretFromPoint).not.toHaveBeenCalled()
    expect([window.getSelection()!.anchorNode, window.getSelection()!.anchorOffset]).toEqual([other.firstChild, 2])
  })

  test('when the page moves between the tap and the replay, as a phone\'s top bar sliding away moves text near the top, the click and the caret follow the text to where it is now', async () => {
    const tapped = document.body.appendChild(document.createElement('h1'))
    tapped.textContent = 'Contact'
    let top = 200
    const rectOf = (element: Element) => ({ left: 0, top: element === tapped ? top : 0, width: 10, height: 10 })
    const edit = { start: { x: 40, y: 212 }, end: { x: 90, y: 214 }, anchors: [{ element: tapped, left: 0, top: 200 }] }
    top = 144
    const browser = dom(() => tapped, () => undefined, rectOf)

    await replayEditClick(stack(), edit, browser)

    expect(browser.elementFromPoint).toHaveBeenNthCalledWith(1, 40, 156)
    expect(browser.caretFromPoint).not.toHaveBeenCalledWith(40, 212)
    expect(vi.mocked(browser.elementFromPoint).mock.calls.every(([x, y]) => x === 40 && y === 156)).toBe(true)
    tapped.remove()
  })

  test('when the tapped element has been replaced, as by an editor taking the text\'s place, it follows the nearest element around it still on the page', async () => {
    const component = document.body.appendChild(document.createElement('section'))
    const gone = document.createElement('span')
    const rectOf = (element: Element) => ({ left: element === component ? 4 : 0, top: element === component ? 100 : 0, width: 10, height: 10 })
    const edit = { start: { x: 40, y: 212 }, anchors: [{ element: gone, left: 0, top: 200 }, { element: component, left: 0, top: 156 }] }
    const browser = dom(() => component, () => undefined, rectOf)

    await replayEditClick(stack(), edit, browser)

    expect(browser.elementFromPoint).toHaveBeenNthCalledWith(1, 44, 156)
    component.remove()
  })

  test('a tapped element still in the page but hidden, as the text an editor hides beside it, has no box to follow, so the nearest element around it that is shown is followed, never the top left of the screen', async () => {
    const component = document.body.appendChild(document.createElement('section'))
    const hidden = component.appendChild(document.createElement('span'))
    const rectOf = (element: Element) => element === component ? { left: 0, top: 100, width: 300, height: 60 } : { left: 0, top: 0, width: 0, height: 0 }
    const edit = { start: { x: 180, y: 680 }, anchors: [{ element: hidden, left: 51, top: 665 }, { element: component, left: 0, top: 154 }] }
    const browser = dom(() => component, () => undefined, rectOf)

    await replayEditClick(stack(), edit, browser)

    expect(browser.elementFromPoint).toHaveBeenNthCalledWith(1, 180, 626)
    component.remove()
  })

  test('replays nothing when nothing is under the point any more', async () => {
    const stackManager = stack()

    await replayEditClick(stackManager, { start: { x: 40, y: 12 } }, dom(() => null, () => undefined))
    await nextTick()

    expect(stackManager.replayClick).not.toHaveBeenCalled()
  })
})

describe('replayEditClick with the keyboard held open by the tap', () => {
  const held = () => ({ handTo: vi.fn((editor: HTMLElement) => editor.focus()), moveTo: vi.fn(), typeInto: vi.fn(), release: vi.fn() })

  function editor(editable = 'true') {
    const element = document.body.appendChild(document.createElement('div'))
    element.setAttribute('contenteditable', editable)
    element.tabIndex = 0
    element.innerHTML = '<p>Body text</p>'
    return element
  }

  test('gives the focus to the editor under the point, which has not taken it itself, then places the caret', async () => {
    const element = editor()
    const text = element.querySelector('p')!
    const keyboard = held()
    await replayEditClick(stack(), { start: { x: 40, y: 12 } }, dom(() => text, () => ({ node: textOf(text)!, offset: 4 })), keyboard)
    expect(keyboard.handTo).toHaveBeenCalledExactlyOnceWith(element)
    expect(window.getSelection()!.anchorOffset).toBe(4)
    expect(keyboard.release).toHaveBeenCalledOnce()
  })

  test('keeps the unseen field on the tapped text while the page moves', async () => {
    const element = editor()
    const text = element.querySelector('p')!
    const keyboard = held()
    await replayEditClick(stack(), { start: { x: 40, y: 112 }, anchors: [{ element: text, left: 0, top: 100 }] }, { ...dom(() => text, () => ({ node: textOf(text)!, offset: 4 })), rectOf: () => ({ left: 0, top: 46, width: 100, height: 20 }) }, keyboard)
    expect(keyboard.moveTo).toHaveBeenCalledWith({ x: 40, y: 58 })
  })

  test('waits for an editor that is still read-only', async () => {
    const element = editor('false')
    const text = element.querySelector('p')!
    const keyboard = held()
    let frames = 0
    await replayEditClick(stack(), { start: { x: 40, y: 12 } }, {
      ...dom(() => text, () => ({ node: textOf(text)!, offset: 4 })),
      frame: async () => {
        expect(keyboard.handTo).not.toHaveBeenCalled()
        ++frames === 5 && element.setAttribute('contenteditable', 'true')
      },
    }, keyboard)
    expect(frames).toBe(5)
    expect(keyboard.handTo).toHaveBeenCalledExactlyOnceWith(element)
  })

  test('a key typed before the editor is ready does not stop the edit, and what was typed goes in where the caret has been put', async () => {
    const element = editor('false')
    const text = element.querySelector('p')!
    const keyboard = held()
    let caretWhenTyping: number | undefined
    keyboard.typeInto.mockImplementation(() => {
      caretWhenTyping = window.getSelection()!.anchorOffset
    })
    let frames = 0
    await replayEditClick(stack(), { start: { x: 40, y: 12 } }, {
      ...dom(() => text, () => ({ node: textOf(text)!, offset: 4 })),
      frame: async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'H' }))
        ++frames === 5 && element.setAttribute('contenteditable', 'true')
      },
    }, keyboard)
    expect(keyboard.typeInto).toHaveBeenCalledExactlyOnceWith(element)
    expect(caretWhenTyping).toBe(4)
  })

  test('lets the keyboard go when nothing is under the point, or another press comes first', async () => {
    const gone = held()
    await replayEditClick(stack(), { start: { x: 40, y: 12 } }, dom(() => null, () => undefined), gone)
    expect(gone.release).toHaveBeenCalledOnce()

    const text = document.body.appendChild(document.createElement('p'))
    const interrupted = held()
    const replay = replayEditClick(stack(), { start: { x: 40, y: 12 } }, dom(() => text, () => undefined), interrupted)
    document.dispatchEvent(new Event('pointerdown'))
    await replay
    expect(interrupted.handTo).not.toHaveBeenCalled()
    expect(interrupted.release).toHaveBeenCalledOnce()
  })
})

describe('replayEditClick in the browser (#648)', () => {
  const stubbed: (keyof Document)[] = []

  function stubDocument<K extends keyof Document>(name: K, value: unknown) {
    Object.defineProperty(document, name, { value, configurable: true, writable: true })
    stubbed.push(name)
  }

  afterEach(() => {
    for (const name of stubbed.splice(0)) {
      delete (document as unknown as Record<string, unknown>)[name]
    }
  })

  function inlineTitle() {
    const wrapper = mount(InlineEdit, { props: { model: fieldModel('How we build a kitchen'), label: 'Title' }, attachTo: document.body })
    const under = () => wrapper.find('[data-testid="inline-edit-editor"]').exists() ? wrapper.get('[data-testid="inline-edit-editor"]').element : wrapper.get('[data-testid="inline-edit-value"]').element
    stubDocument('elementFromPoint', vi.fn(() => under()))
    return { wrapper, under }
  }

  test('reads the caret with caretPositionFromPoint, where the browser has it', async () => {
    const { wrapper, under } = inlineTitle()
    const caretPositionFromPoint = vi.fn(() => ({ offsetNode: textOf(under())!, offset: 7 }))
    stubDocument('caretPositionFromPoint', caretPositionFromPoint)
    stubDocument('caretRangeFromPoint', vi.fn(() => null))

    await replayEditClick(stack(), { start: { x: 40, y: 12 } })

    const editor = wrapper.get<HTMLElement>('[data-testid="inline-edit-editor"]').element
    expect(caretPositionFromPoint).toHaveBeenCalledWith(40, 12)
    expect([window.getSelection()!.anchorNode, window.getSelection()!.anchorOffset]).toEqual([editor.firstChild, 7])
  })

  test('reads the caret with caretRangeFromPoint in a browser without caretPositionFromPoint', async () => {
    const { wrapper, under } = inlineTitle()
    stubDocument('caretPositionFromPoint', undefined)
    const caretRangeFromPoint = vi.fn(() => {
      const range = document.createRange()
      range.setStart(textOf(under())!, 4)
      return range
    })
    stubDocument('caretRangeFromPoint', caretRangeFromPoint)

    await replayEditClick(stack(), { start: { x: 40, y: 12 } })

    const editor = wrapper.get<HTMLElement>('[data-testid="inline-edit-editor"]').element
    expect(caretRangeFromPoint).toHaveBeenCalledWith(40, 12)
    expect([window.getSelection()!.anchorNode, window.getSelection()!.anchorOffset]).toEqual([editor.firstChild, 4])
  })

  test('leaves the caret where the editor put it when the browser can read no caret at the point', async () => {
    const { wrapper } = inlineTitle()
    stubDocument('caretPositionFromPoint', vi.fn(() => null))
    stubDocument('caretRangeFromPoint', vi.fn(() => null))
    const frames = vi.spyOn(window, 'requestAnimationFrame')

    await replayEditClick(stack(), { start: { x: 40, y: 12 } })

    expect(document.activeElement).toBe(wrapper.get('[data-testid="inline-edit-editor"]').element)
    expect(frames).toHaveBeenCalled()
    frames.mockRestore()
  })
})
