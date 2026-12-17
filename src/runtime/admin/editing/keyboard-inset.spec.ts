// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { pageHeight } from './keyboard-inset'
import { stubVisualViewport } from '../../../../test/utils/sheet-media'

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
