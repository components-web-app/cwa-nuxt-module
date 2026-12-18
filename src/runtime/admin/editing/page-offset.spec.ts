// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { pageOffset, pageSize } from './page-offset'

describe('the page\'s offset for outlines drawn over it', () => {
  afterEach(() => {
    document.documentElement.scrollTop = 0
    vi.restoreAllMocks()
  })

  test('is the document\'s scroll', () => {
    document.documentElement.scrollTop = 1200
    expect(pageOffset()).toEqual({ x: 0, y: 1200 })
  })

  test('the page\'s size is the window\'s or the body\'s, whichever is larger', () => {
    vi.spyOn(document.body, 'clientHeight', 'get').mockReturnValue(2568)
    vi.spyOn(document.body, 'clientWidth', 'get').mockReturnValue(390)

    expect(pageSize()).toEqual({ width: Math.max(390, window.innerWidth), height: 2568 })
  })
})
