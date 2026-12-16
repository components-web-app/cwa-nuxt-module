import { describe, expect, test } from 'vitest'
import { withFieldState } from './field-state-map'

const saving = { status: 'saving', waiting: false, slow: false } as const
const saved = { status: 'saved', waiting: false, slow: false } as const

describe('withFieldState (#458)', () => {
  test('a state gives a new map holding it beside the other fields', () => {
    const states = { title: saving }

    const next = withFieldState(states, 'subtitle', saved)

    expect(next).not.toBe(states)
    expect(next).toStrictEqual({ title: saving, subtitle: saved })
    expect(states).toStrictEqual({ title: saving })
  })

  test('no state gives a new map without the field, or the same map when it never held it', () => {
    const states = { title: saving, subtitle: saved }

    expect(withFieldState(states, 'title', undefined)).toStrictEqual({ subtitle: saved })
    expect(withFieldState(states, 'other', undefined)).toBe(states)
    expect(withFieldState(undefined, 'title', undefined)).toBeUndefined()
  })
})
