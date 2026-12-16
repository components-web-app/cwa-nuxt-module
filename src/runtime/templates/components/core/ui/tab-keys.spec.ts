import { describe, expect, test } from 'vitest'
import { tabKeyTarget } from './tab-keys'

function key(name: string, modifiers: Partial<Pick<KeyboardEvent, 'altKey' | 'metaKey' | 'ctrlKey'>> = {}) {
  return new KeyboardEvent('keydown', { key: name, cancelable: true, ...modifiers })
}

describe('the arrow keys in a tab strip', () => {
  test('Right and Left move one tab and wrap at either end, and the key is taken from the page', () => {
    const right = key('ArrowRight')
    expect(tabKeyTarget(right, 1, 3)).toBe(2)
    expect(right.defaultPrevented).toBe(true)
    expect(tabKeyTarget(key('ArrowRight'), 2, 3)).toBe(0)
    expect(tabKeyTarget(key('ArrowLeft'), 1, 3)).toBe(0)
    expect(tabKeyTarget(key('ArrowLeft'), 0, 3)).toBe(2)
  })

  test('Home and End go to the first and last tab', () => {
    expect(tabKeyTarget(key('Home'), 2, 4)).toBe(0)
    expect(tabKeyTarget(key('End'), 0, 4)).toBe(3)
  })

  test('a key with Alt, Meta or Ctrl, any other key, or an empty strip is left to the browser', () => {
    for (const event of [key('ArrowRight', { altKey: true }), key('ArrowLeft', { metaKey: true }), key('Home', { ctrlKey: true }), key('ArrowDown'), key('Enter')]) {
      expect(tabKeyTarget(event, 0, 3)).toBeUndefined()
      expect(event.defaultPrevented).toBe(false)
    }
    const empty = key('ArrowRight')
    expect(tabKeyTarget(empty, 0, 0)).toBeUndefined()
    expect(empty.defaultPrevented).toBe(false)
  })
})
