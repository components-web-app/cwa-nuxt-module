// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest'
import { toneBehind } from './tone-behind'

describe('toneBehind', () => {
  function chain(...colours: string[]) {
    const elements = colours.map(() => document.createElement('div'))
    elements.reduce((child, parent) => {
      parent.appendChild(child)
      return parent
    })
    const backgrounds = new Map(elements.map((element, index) => [element as Element, colours[index]!]))
    return { first: elements[0]!, read: (element: Element) => backgrounds.get(element) ?? 'rgba(0, 0, 0, 0)' }
  }

  test('reads the first painted background from the selection outwards: a dark site gets the dark set', () => {
    const { first, read } = chain('rgba(0, 0, 0, 0)', 'rgb(27, 46, 39)', 'rgb(255, 255, 255)')
    expect(toneBehind(first, read)).toBe('dark')
  })

  test('a light site gets the light set', () => {
    const { first, read } = chain('rgba(0, 0, 0, 0)', 'rgb(255, 253, 249)')
    expect(toneBehind(first, read)).toBe('light')
  })

  test('with nothing painted, the page is taken as light', () => {
    const { first, read } = chain('rgba(0, 0, 0, 0)')
    expect(toneBehind(first, read)).toBe('light')
  })
})
