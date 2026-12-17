// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { pageOffset, setPageScroller } from './page-offset'
import { boundsOf } from './manageable-instances'

function box(top: number, left = 0) {
  return { top, bottom: top + 40, left, right: left + 300, width: 300, height: 40, x: left, y: top, toJSON: () => ({}) }
}

describe('the page\'s offset for outlines drawn over it', () => {
  afterEach(() => {
    setPageScroller(undefined)
    document.documentElement.scrollTop = 0
    vi.restoreAllMocks()
  })

  test('is the document\'s scroll while the window scrolls the page', () => {
    document.documentElement.scrollTop = 1200
    expect(pageOffset()).toEqual({ x: 0, y: 1200 })
  })

  test('is the scroller\'s own scroll, less where it sits on screen, while another element scrolls the page', () => {
    const scroller = document.body.appendChild(document.createElement('div'))
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(box(30))
    scroller.scrollTop = 1200
    setPageScroller(scroller)

    expect(pageOffset()).toEqual({ x: 0, y: 1170 })
    scroller.remove()
  })

  test('a component measured while the keyboard\'s scroller holds the page is at the same place as one measured before, so an outline drawn either way lands on it', () => {
    const scroller = document.body.appendChild(document.createElement('div'))
    const component = scroller.appendChild(document.createElement('section'))
    vi.spyOn(component, 'getBoundingClientRect').mockReturnValue(box(300))
    document.documentElement.scrollTop = 1200
    const before = boundsOf([component])

    document.documentElement.scrollTop = 0
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(box(0))
    scroller.scrollTop = 1200
    setPageScroller(scroller)

    expect(boundsOf([component])).toEqual(before)
    expect(before?.top).toBe('1500px')
    scroller.remove()
  })
})
