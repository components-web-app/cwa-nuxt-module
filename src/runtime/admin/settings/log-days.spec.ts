import { afterEach, beforeEach, expect, test } from 'vitest'
import { groupByDay } from './log-days'

const zone = process.env.TZ

beforeEach(() => {
  process.env.TZ = 'Europe/London'
})

afterEach(() => {
  process.env.TZ = zone
})

test('entries keep their order under the reader\'s own days, by the time each log asks for', () => {
  const entries = [
    { id: 3, at: '2026-07-02T08:00:00+00:00' },
    { id: 2, at: '2026-07-01T23:01:00+00:00' },
    { id: 1, at: '2026-07-01T22:59:00+00:00' },
  ]
  expect(groupByDay(entries, ({ at }) => at).map(({ label, entries }) => [label, entries.map(({ id }) => id)])).toEqual([['Thursday 2 July 2026', [3, 2]], ['Wednesday 1 July 2026', [1]]])
  expect(groupByDay([], () => '')).toEqual([])
})
