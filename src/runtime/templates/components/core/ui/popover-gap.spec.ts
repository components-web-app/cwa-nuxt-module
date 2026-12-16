// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { POPOVER_GAP } from './popover-gap'

describe('the gap between a popover and its trigger', () => {
  test('is 5px', () => {
    expect(POPOVER_GAP).toBe(5)
  })
})
