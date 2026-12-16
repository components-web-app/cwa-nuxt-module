import { describe, expect, test } from 'vitest'
import { typedCanStillMatch, typedMatches } from './confirm-typed'

describe('typed confirm matching (#461)', () => {
  test.each([
    ['Shaker kitchens', true],
    ['  shaker KITCHENS ', true],
    ['Shaker kitchen', false],
    ['Shakerkitchens', false],
  ])('“%s” matches: %s', (text, expected) => {
    expect(typedMatches(text, 'Shaker kitchens')).toBe(expected)
  })

  test.each([
    ['', true],
    ['  sha', true],
    ['Shaker kitchens', true],
    ['Kitx', false],
    ['Shaker  ', false],
  ])('“%s” can still become the name: %s', (text, expected) => {
    expect(typedCanStillMatch(text, 'Shaker kitchens')).toBe(expected)
  })
})
