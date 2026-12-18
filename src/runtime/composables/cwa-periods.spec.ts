// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetLocalTimeZone } from '@internationalized/date'
import { useCwaPeriods } from './cwa-periods'

const originalTz = process.env.TZ

describe('useCwaPeriods', () => {
  beforeEach(() => {
    process.env.TZ = 'Pacific/Auckland'
    resetLocalTimeZone()
    vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z'), toFake: ['Date'] })
  })

  afterEach(() => {
    process.env.TZ = originalTz
    resetLocalTimeZone()
    vi.useRealTimers()
  })

  test('a report compares a period with the one before it, by name, with no date sums of its own', () => {
    const { around, previous, next, name } = useCwaPeriods()
    const quarter = around('quarter', '2026-02-14')
    expect(quarter).toEqual({ unit: 'quarter', from: '2026-01-01', to: '2026-03-31' })
    expect(previous(quarter)).toEqual({ unit: 'quarter', from: '2025-10-01', to: '2025-12-31' })
    expect(name(previous(quarter))).toBe('Q4 2025')
    expect(next(previous(quarter))).toEqual(quarter)
  })

  test('a range has one of the same length before it', () => {
    expect(useCwaPeriods().previous({ unit: 'custom', from: '2026-12-12', to: '2026-12-18' })).toEqual({ unit: 'custom', from: '2026-12-05', to: '2026-12-11' })
  })

  test('with no day it is the period around today on the visitor\'s own calendar', () => {
    expect(useCwaPeriods().around('day')).toEqual({ unit: 'day', from: '2027-01-01', to: '2027-01-01' })
  })

  test('names and weeks follow the locale', () => {
    expect(useCwaPeriods('fr-FR').name({ unit: 'month', from: '2026-12-01', to: '2026-12-31' })).toBe('décembre 2026')
    expect(useCwaPeriods('en-US').around('week', '2026-12-18').from).toBe('2026-12-13')
    expect(useCwaPeriods('en-GB').around('week', '2026-12-18').from).toBe('2026-12-14')
  })
})
