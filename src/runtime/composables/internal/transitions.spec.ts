// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest'
import { useTransitions } from '#cwa/composables/internal/transitions'

describe('useTransitions', () => {
  test('names exactly the transitions the admin uses', () => {
    expect(Object.keys(useTransitions()).sort()).toEqual(['menu', 'overlay', 'progressBar', 'slideUp'])
  })

  test('returns a new object on each call', () => {
    const a = useTransitions()
    const b = useTransitions()
    expect(a).not.toBe(b)
    expect(a).toEqual(b)
  })

  const requiredProps = ['enterActiveClass', 'enterFromClass', 'enterToClass', 'leaveActiveClass', 'leaveFromClass', 'leaveToClass']

  test.each(['overlay', 'slideUp', 'menu', 'progressBar'] as const)('%s has every transition class, each a non-empty string', (key) => {
    const transition = useTransitions()[key]
    expect(Object.keys(transition).sort()).toEqual([...requiredProps].sort())
    for (const value of Object.values(transition)) {
      expect(typeof value).toBe('string')
      expect(value.length).toBeGreaterThan(0)
    }
  })
})
