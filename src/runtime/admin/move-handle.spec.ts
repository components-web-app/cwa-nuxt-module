// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest'
import { HANDLE_PX, placeHandle } from './move-handle'

const viewport = { top: 72, bottom: 800, width: 1280 }
const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height })

describe('where the move handle goes', () => {
  test('inside the right edge near the top of a component, clear of the draft dot on its corner', () => {
    expect(placeHandle(box(100, 200, 600, 300), [box(100, 520, 600, 300)], viewport)).toEqual({ side: 'inside', top: 222, left: 668 })
  })

  test('centred in a short component', () => {
    expect(placeHandle(box(100, 200, 600, 40), [box(100, 520, 600, 300)], viewport)).toMatchObject({ side: 'inside', top: 208 })
  })

  test('inside a line of text much wider than the handle, never over the next line', () => {
    expect(placeHandle(box(32, 200, 1216, 28), [box(32, 228, 1216, 28)], viewport)).toEqual({ side: 'inside', top: 202, left: 1216 })
  })

  test('further in on a full-width component, whose draft dot is inside it too', () => {
    const { left } = placeHandle(box(0, 200, 1280, 40), [], viewport)
    expect(left + HANDLE_PX).toBeLessThanOrEqual(1280 - 14)
  })

  test('below the admin header while a tall component is scrolled under it, and never out of the component', () => {
    expect(placeHandle(box(100, -400, 600, 900), [], viewport).top).toBe(80)
    expect(placeHandle(box(100, -400, 600, 420), [], viewport).top).toBe(-12)
  })

  test.each([
    ['119px wide', box(100, 200, 119, 300)],
    ['39px tall', box(100, 200, 239, 39)],
    ['23px tall', box(100, 200, 600, 23)],
  ])('outside a component %s', (_label, small) => {
    expect(placeHandle(small, [box(100, 600, 119, 39)], viewport).side).toBe('right')
  })

  test('below a small link in a row, centred on it', () => {
    expect(placeHandle(box(100, 100, 40, 24), [box(160, 100, 40, 24)], viewport)).toEqual({ side: 'below', top: 124, left: 108 })
  })

  test('above a small link in a row with no room below, as over the manager bar', () => {
    expect(placeHandle(box(100, 770, 40, 24), [box(160, 770, 40, 24)], viewport)).toEqual({ side: 'above', top: 736, left: 108 })
  })

  test('right of a small link in a column, or below it at the screen\'s edge', () => {
    expect(placeHandle(box(100, 100, 40, 24), [box(100, 130, 40, 24)], viewport)).toEqual({ side: 'right', top: 100, left: 140 })
    expect(placeHandle(box(1230, 100, 40, 24), [box(1230, 130, 40, 24)], viewport).side).toBe('below')
  })
})
