import { describe, expect, test } from 'vitest'
import { elementAt } from './element-at'

describe('elementAt', () => {
  test('measures as the box given, with its width and height', () => {
    const element = elementAt({ top: 10, left: 20, right: 120, bottom: 60 })

    expect(element.getBoundingClientRect()).toMatchObject({ top: 10, left: 20, right: 120, bottom: 60, width: 100, height: 50 })
    expect(element.parentElement).toBe(document.body)
  })

  test('goes inside the parent given', () => {
    const parent = document.body.appendChild(document.createElement('section'))
    const element = elementAt({ top: 0, left: 0, right: 1, bottom: 1 }, parent)

    expect(element.parentElement).toBe(parent)
  })
})
