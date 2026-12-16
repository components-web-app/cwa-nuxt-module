// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createPositionDrag, DRAG_THRESHOLD, dropTarget } from './position-drag'
import type { DragBox, PositionDragState } from './position-drag'

const A = '/_/component_positions/a'
const B = '/_/component_positions/b'
const C = '/_/component_positions/c'

const boxes: Record<string, DragBox> = {
  [A]: { top: 0, bottom: 100, left: 0, right: 400 },
  [B]: { top: 100, bottom: 200, left: 0, right: 400 },
  [C]: { top: 200, bottom: 300, left: 0, right: 400 },
}

function pointer(type: string, init: { x?: number, y?: number, pointerId?: number, button?: number } = {}) {
  return new PointerEvent(type, { bubbles: true, cancelable: true, clientX: init.x ?? 10, clientY: init.y ?? 0, pointerId: init.pointerId ?? 1, button: init.button ?? 0 })
}

function ghostOf(iri: string) {
  const element = document.createElement('div')
  const { top, left, right, bottom } = boxes[iri]!
  element.getBoundingClientRect = () => new DOMRect(left, top, right - left, bottom - top)
  return { elements: [element], container: document.body }
}

function setup(positions = () => [A, B, C]) {
  const handle = document.createElement('div')
  handle.setPointerCapture = vi.fn()
  handle.releasePointerCapture = vi.fn()
  document.body.appendChild(handle)
  const onReorder = vi.fn()
  const states: Array<PositionDragState | undefined> = []
  const drag = createPositionDrag({
    positions,
    boxOf: iri => boxes[iri],
    ghostOf,
    viewport: () => ({ top: -1000, bottom: 1000 }),
    onReorder,
    onChange: state => states.push(state),
  })
  const press = (iri: string, y: number) => {
    const down = pointer('pointerdown', { y })
    drag.start(down, iri, handle)
    return down
  }
  const outside = document.body.appendChild(document.createElement('div'))
  const moveTo = (y: number, x = 10) => outside.dispatchEvent(pointer('pointermove', { x, y }))
  const release = (y: number) => outside.dispatchEvent(pointer('pointerup', { y }))
  return { handle, drag, onReorder, states, press, moveTo, release }
}

const pageClick = vi.fn()

afterEach(async () => {
  vi.useRealTimers()
  await new Promise(resolve => setTimeout(resolve, 0))
  document.body.innerHTML = ''
  document.removeEventListener('click', pageClick)
  pageClick.mockClear()
})

describe('dragging a position by its handle', () => {
  test('dragging the first of three past the third\'s middle reorders it to place 3, once, following the pointer even once it leaves the component', () => {
    const { press, moveTo, release, onReorder } = setup()
    press(A, 50)
    moveTo(200)
    moveTo(260)
    release(260)
    expect(onReorder).toHaveBeenCalledTimes(1)
    expect(onReorder).toHaveBeenCalledWith({ positionIri: A, from: 0, to: 2 })
  })

  test('dragging the last up past the first\'s middle reorders it to place 1', () => {
    const { press, moveTo, release, onReorder } = setup()
    press(C, 250)
    moveTo(30)
    release(30)
    expect(onReorder).toHaveBeenCalledWith({ positionIri: C, from: 2, to: 0 })
  })

  test('the pointer is captured only once the press becomes a drag, so a click still selects', () => {
    const { press, moveTo, handle } = setup()
    press(A, 50)
    moveTo(50 + DRAG_THRESHOLD - 1)
    expect(handle.setPointerCapture).not.toHaveBeenCalled()
    moveTo(160)
    expect(handle.setPointerCapture).toHaveBeenCalledWith(1)
  })

  test('while dragging, the one drop line sits between the two it will land between, the component\'s ghost follows the pointer, and both clear on release', () => {
    const { press, moveTo, release, states } = setup()
    press(A, 50)
    moveTo(160)
    expect(states.at(-1)).toEqual({ positionIri: A, targetIndex: 1, line: { top: 198.5, bottom: 201.5, left: 0, right: 400, vertical: false } })
    const ghost = document.querySelector<HTMLElement>('[data-testid="drag-ghost"]')!
    expect([ghost.style.width, ghost.style.height, ghost.style.translate]).toEqual(['400px', '100px', '0px 110px'])
    moveTo(260, 30)
    expect(states.at(-1)).toEqual({ positionIri: A, targetIndex: 2, line: { top: 304.5, bottom: 307.5, left: 0, right: 400, vertical: false } })
    expect(ghost.style.translate).toBe('20px 210px')
    release(260)
    expect(states.at(-1)).toBeUndefined()
    expect(ghost.isConnected).toBe(false)
  })

  test('a press that moves less than the threshold is a click: nothing is reordered and the click still reaches the page', () => {
    document.addEventListener('click', pageClick)
    const { press, moveTo, release, onReorder, states, handle } = setup()
    press(A, 50)
    moveTo(50 + DRAG_THRESHOLD - 1)
    release(50 + DRAG_THRESHOLD - 1)
    handle.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onReorder).not.toHaveBeenCalled()
    expect(states).toEqual([])
    expect(pageClick).toHaveBeenCalledOnce()
  })

  test('the click that ends a drag never reaches the page, so the selection does not change', () => {
    document.addEventListener('click', pageClick)
    const { press, moveTo, release, onReorder } = setup()
    press(A, 50)
    moveTo(260)
    release(260)
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onReorder).toHaveBeenCalledOnce()
    expect(pageClick).not.toHaveBeenCalled()
  })

  test('only the click ending the drag is swallowed: the next click selects as usual', async () => {
    vi.useFakeTimers()
    document.addEventListener('click', pageClick)
    const { press, moveTo, release } = setup()
    press(A, 50)
    moveTo(260)
    release(260)
    await vi.runAllTimersAsync()
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(pageClick).toHaveBeenCalledOnce()
  })

  test('Escape during a drag cancels it: nothing is reordered and the line clears', () => {
    const { press, moveTo, release, onReorder, states, handle } = setup()
    press(A, 50)
    moveTo(260)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(states.at(-1)).toBeUndefined()
    expect(document.querySelector('[data-testid="drag-ghost"]')).toBeNull()
    expect(handle.releasePointerCapture).toHaveBeenCalledWith(1)
    release(260)
    expect(onReorder).not.toHaveBeenCalled()
  })

  test('over its own place there is no drop line, and dropping there reorders nothing', () => {
    const { press, moveTo, release, onReorder, states } = setup()
    press(B, 150)
    moveTo(120)
    expect(states.at(-1)).toMatchObject({ positionIri: B, targetIndex: 1, line: undefined })
    release(120)
    expect(onReorder).not.toHaveBeenCalled()
  })

  test('after Escape with the button still down, the click its release makes never reaches the page', () => {
    document.addEventListener('click', pageClick)
    const { press, moveTo, release } = setup()
    press(A, 50)
    moveTo(260)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    release(260)
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(pageClick).not.toHaveBeenCalled()
  })

  test('a drop is dropped when someone changed the group during the drag', () => {
    let current = [A, B, C]
    const { press, moveTo, release, onReorder } = setup(() => current)
    press(A, 50)
    moveTo(260)
    current = [C, B, A]
    release(260)
    expect(onReorder).not.toHaveBeenCalled()
  })

  test('another pointer\'s moves and release are ignored', () => {
    const { press, moveTo, release, onReorder } = setup()
    press(A, 50)
    moveTo(160)
    window.dispatchEvent(pointer('pointermove', { y: 260, pointerId: 2 }))
    window.dispatchEvent(pointer('pointerup', { y: 260, pointerId: 2 }))
    expect(onReorder).not.toHaveBeenCalled()
    release(160)
    expect(onReorder).toHaveBeenCalledWith({ positionIri: A, from: 0, to: 1 })
  })

  test('stop() mid-drag removes every listener and the line: later moves and releases do nothing', () => {
    const { press, moveTo, release, onReorder, states, drag } = setup()
    press(A, 50)
    moveTo(260)
    drag.stop()
    expect(states.at(-1)).toBeUndefined()
    const count = states.length
    moveTo(10)
    release(10)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(states.length).toBe(count)
    expect(onReorder).not.toHaveBeenCalled()
  })

  test('the press is left to the page, so a click under the threshold focuses and selects the component as usual', () => {
    const { press } = setup()
    expect(press(A, 50).defaultPrevented).toBe(false)
  })

  test('the browser\'s own drag of a link or image in the component is stopped while it is pressed, and allowed again after', () => {
    const { press, release } = setup()
    press(A, 50)
    const during = new Event('dragstart', { bubbles: true, cancelable: true })
    document.body.dispatchEvent(during)
    release(50)
    const after = new Event('dragstart', { bubbles: true, cancelable: true })
    document.body.dispatchEvent(after)
    expect(during.defaultPrevented).toBe(true)
    expect(after.defaultPrevented).toBe(false)
  })

  test('Escape before the press becomes a drag is left to the page', () => {
    const { press, release, onReorder } = setup()
    press(A, 50)
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    window.dispatchEvent(escape)
    release(50)
    expect(escape.defaultPrevented).toBe(false)
    expect(onReorder).not.toHaveBeenCalled()
  })

  test('a press with any button but the main one starts nothing, so a right-click still opens the menu', () => {
    const { drag, handle, moveTo, release, states, onReorder } = setup()
    drag.start(pointer('pointerdown', { y: 50, button: 2 }), A, handle)
    moveTo(260)
    release(260)
    expect(states).toEqual([])
    expect(onReorder).not.toHaveBeenCalled()
  })

  describe('near the edge of the viewport', () => {
    function drag(viewport: { top: number, bottom: number }, y: number) {
      const frames: FrameRequestCallback[] = []
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => frames.push(callback))
      const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
      const handle = document.body.appendChild(document.createElement('div'))
      const onChange = vi.fn()
      const { start, stop } = createPositionDrag({ positions: () => [A, B, C], boxOf: iri => boxes[iri], ghostOf, viewport: () => viewport, onReorder: vi.fn(), onChange })
      start(pointer('pointerdown', { y: 150 }), B, handle)
      handle.dispatchEvent(pointer('pointermove', { y }))
      frames.shift()!(1000)
      frames.shift()!(1010)
      const scrolled = scrollBy.mock.calls.map(([options]) => (options as ScrollToOptions).top!)
      window.dispatchEvent(new Event('scroll'))
      const changes = onChange.mock.calls.length
      stop()
      vi.restoreAllMocks()
      return { scrolled: scrolled.at(-1) ?? 0, changes }
    }

    test.each([
      ['the bottom, down', { top: 0, bottom: 250 }, 245, 1],
      ['the top, up', { top: 50, bottom: 1000 }, 55, -1],
    ])('the page scrolls at %s, and scrolling finds the drop place again', (_label, viewport, y, direction) => {
      const { scrolled, changes } = drag(viewport, y)
      expect(Math.sign(scrolled)).toBe(direction)
      expect(Math.abs(scrolled)).toBeLessThanOrEqual(7.8)
      expect(changes).toBe(2)
    })

    test.each([
      ['in the middle', { top: 0, bottom: 250 }, 120],
      ['once the whole group is in view, as in a fixed header', { top: -5, bottom: 305 }, 300],
    ])('nothing scrolls %s', (_label, viewport, y) => {
      expect(drag(viewport, y).scrolled).toBe(0)
    })
  })
})

describe('where a drop lands', () => {
  const D = '/_/component_positions/d'
  const order = [A, B, C, D]
  const cell = (left: number, top: number): DragBox => ({ left, right: left + 100, top, bottom: top + 50 })
  const grid: Record<string, DragBox | undefined> = { [A]: cell(0, 0), [B]: cell(120, 0), [C]: cell(240, 0), [D]: cell(0, 80) }

  test('between two side by side the line is vertical, in the middle of their gap and as tall as them', () => {
    expect(dropTarget(order, A, iri => grid[iri], 200, 20)).toEqual({ targetIndex: 1, line: { left: 228.5, right: 231.5, top: 0, bottom: 50, vertical: true } })
  })

  test('before the first one of a wrapped row the line is beside it, never between the rows', () => {
    const wrapped = { ...grid, [C]: cell(240, 80), [D]: cell(360, 80) }
    expect(dropTarget(order, A, iri => wrapped[iri], 245, 100)).toEqual({ targetIndex: 1, line: { left: 232.5, right: 235.5, top: 80, bottom: 130, vertical: true } })
  })

  test('a row laid out from right to left lands on the side it shows', () => {
    const reversed = { ...grid, [A]: cell(240, 0), [C]: cell(0, 0) }
    expect(dropTarget([A, B, C], A, iri => reversed[iri], 10, 20)).toEqual({ targetIndex: 2, line: { left: -7.5, right: -4.5, top: 0, bottom: 50, vertical: true } })
    expect(dropTarget([A, B, C], A, iri => reversed[iri], 90, 20).targetIndex).toBe(1)
  })

  test('a position that shows nothing keeps its place in the count', () => {
    const boxOf = (iri: string) => iri === B ? undefined : boxes[iri]
    expect(dropTarget([A, B, C], A, boxOf, 10, 290).targetIndex).toBe(2)
    expect(dropTarget([A, B, C], A, boxOf, 10, 210).targetIndex).toBe(1)
  })
})
