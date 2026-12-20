import { describe, expect, test } from 'vitest'
import { activeShortcut, apiFilters, filtersFromQuery, hideValue, onlyValue, SHORTCUTS, showValue, toggleValue } from './audit-log-filters'

describe('reading the address', () => {
  test('takes one value or several of each filter, and leaves out what the API would refuse', () => {
    expect(filtersFromQuery({ event: ['sign_in', 'coffee'], hideClientAddress: '192.0.2.1', outcome: 'maybe', q: 'sam', after: 'then', period: '2d' })).toMatchObject({
      event: ['sign_in'],
      hideClientAddress: ['192.0.2.1'],
      outcome: undefined,
      q: 'sam',
      after: undefined,
      period: undefined,
    })
  })

  test('a named time wins over the period, which the API is never sent', () => {
    const filters = apiFilters({ period: '24h', after: '2026-12-20T16:00:00.000Z' })
    expect(filters.after).toBe('2026-12-20T16:00:00.000Z')
    expect(filters).not.toHaveProperty('period')
    expect(apiFilters({ period: '24h' }).after).toBeDefined()
  })
})

describe('narrowing', () => {
  test('a value is never both kept to and hidden, or nothing could match', () => {
    expect(onlyValue({ actor: ['/users/2'], hideActor: ['/users/1', '/users/3'] }, 'actor', '/users/1')).toEqual({ actor: ['/users/1'], hideActor: ['/users/3'] })
    expect(toggleValue({ actor: ['/users/2'], hideActor: ['/users/1'] }, 'actor', '/users/1')).toEqual({ actor: ['/users/2', '/users/1'], hideActor: [] })
    expect(hideValue({ actor: ['/users/1', '/users/2'], hideActor: ['/users/3'] }, 'actor', '/users/1')).toEqual({ actor: ['/users/2'], hideActor: ['/users/3', '/users/1'] })
  })

  test('taking a value away leaves the others', () => {
    expect(toggleValue({ event: ['sign_in', 'sign_out'] }, 'event', 'sign_in')).toEqual({ event: ['sign_out'] })
    expect(showValue({ hideEvent: ['sign_in', 'sign_out'] }, 'event', 'sign_in')).toEqual({ hideEvent: ['sign_out'] })
  })
})

describe('shortcuts', () => {
  test.each(SHORTCUTS)('$label is on only for exactly its events and result, in any order', ({ label, event, outcome }) => {
    expect(activeShortcut({ event: [...event].reverse(), outcome })?.label).toBe(label)
    expect(activeShortcut({ event: [...event, 'password_changed'], outcome })).toBeUndefined()
    expect(activeShortcut({ event, outcome: ['success'] })).toBeUndefined()
  })
})
