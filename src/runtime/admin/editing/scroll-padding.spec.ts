// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { holdScrollPadding } from './scroll-padding'

const style = () => document.documentElement.style

describe('scroll padding held for the admin bars (#657)', () => {
  afterEach(() => {
    style().removeProperty('scroll-padding-top')
    style().removeProperty('scroll-padding-bottom')
  })

  test('pads its own side of the page for what covers it, and removes the padding when released', () => {
    const top = holdScrollPadding('top')
    const bottom = holdScrollPadding('bottom')

    top.set(72)
    bottom.set(100)
    expect(style().scrollPaddingTop).toBe('72px')
    expect(style().scrollPaddingBottom).toBe('100px')

    top.set(24)
    expect(style().scrollPaddingTop).toBe('24px')

    top.release()
    expect(style().scrollPaddingTop).toBe('')
    expect(style().scrollPaddingBottom).toBe('100px')
    bottom.release()
    expect(style().scrollPaddingBottom).toBe('')
  })

  test('gives back the value the app set on <html> itself, priority included', () => {
    style().setProperty('scroll-padding-top', '5rem', 'important')
    const top = holdScrollPadding('top')

    top.set(72)
    top.set(24)
    top.release()

    expect(style().getPropertyValue('scroll-padding-top')).toBe('5rem')
    expect(style().getPropertyPriority('scroll-padding-top')).toBe('important')
  })

  test('an app that changes its own value while the padding is held keeps its change once released', () => {
    const top = holdScrollPadding('top')
    top.set(72)

    style().setProperty('scroll-padding-top', '3rem')
    top.set(72)
    expect(style().scrollPaddingTop).toBe('72px')
    top.release()
    expect(style().scrollPaddingTop).toBe('3rem')

    top.set(72)
    style().setProperty('scroll-padding-top', '2rem')
    top.release()
    expect(style().scrollPaddingTop).toBe('2rem')
  })

  test('releasing what was never set leaves the app\'s value alone', () => {
    style().setProperty('scroll-padding-bottom', '1rem')

    holdScrollPadding('bottom').release()

    expect(style().scrollPaddingBottom).toBe('1rem')
  })
})
