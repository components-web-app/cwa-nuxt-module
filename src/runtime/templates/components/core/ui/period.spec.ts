// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { parseDate } from '@internationalized/date'
import { changeUnit, customPeriod, periodAround, periodName, periodPresets, stepPeriod } from './period'

const GB = 'en-GB'
const now = parseDate('2026-12-18')
const days = ({ from, to }: { from: string, to: string }) => [from, to]

describe('a report\'s period', () => {
  test.each([
    ['day', '2026-12-18', '2026-12-18', '18 Dec 2026'],
    ['week', '2026-12-14', '2026-12-20', '14–20 Dec 2026'],
    ['month', '2026-12-01', '2026-12-31', 'December 2026'],
    ['quarter', '2026-10-01', '2026-12-31', 'Q4 2026'],
    ['year', '2026-01-01', '2026-12-31', '2026'],
  ] as const)('the %s around a day covers %s to %s and reads %s', (unit, from, to, name) => {
    const period = periodAround(unit, now, GB)
    expect(period).toEqual({ unit, from, to })
    expect(periodName(period, GB).replaceAll(/\s*–\s*/g, '–')).toBe(name)
  })

  test.each([
    ['day', '2026-03-01', ['2026-02-28', '2026-02-28'], ['2026-03-02', '2026-03-02']],
    ['week', '2027-01-01', ['2026-12-21', '2026-12-27'], ['2027-01-04', '2027-01-10']],
    ['month', '2026-03-31', ['2026-02-01', '2026-02-28'], ['2026-04-01', '2026-04-30']],
    ['quarter', '2026-01-31', ['2025-10-01', '2025-12-31'], ['2026-04-01', '2026-06-30']],
    ['year', '2028-02-29', ['2027-01-01', '2027-12-31'], ['2029-01-01', '2029-12-31']],
  ] as const)('stepping a %s from %s never skips or overlaps days, over month ends, new year and leap years', (unit, day, before, after) => {
    const period = periodAround(unit, parseDate(day), GB)
    expect(days(stepPeriod(period, -1, GB))).toEqual(before)
    expect(days(stepPeriod(period, 1, GB))).toEqual(after)
  })

  test('a range of its own moves by its own length', () => {
    const period = customPeriod(parseDate('2026-12-12'), now)
    expect(days(stepPeriod(period, -1, GB))).toEqual(['2026-12-05', '2026-12-11'])
    expect(stepPeriod(stepPeriod(period, -1, GB), 1, GB)).toEqual(period)
  })

  test.each([['2026-03-31', 'Q1 2026'], ['2026-04-01', 'Q2 2026'], ['2026-08-31', 'Q3 2026'], ['2026-11-30', 'Q4 2026']])('%s is in %s', (day, name) => {
    expect(periodName(periodAround('quarter', parseDate(day), GB), GB)).toBe(name)
  })

  test('changing the unit stays on today when today is in view, else on the last day shown', () => {
    const june = parseDate('2026-06-10')
    expect(changeUnit(periodAround('year', june, GB), 'month', june, GB)).toEqual(periodAround('month', june, GB))
    expect(days(changeUnit(periodAround('month', parseDate('2026-02-10'), GB), 'day', now, GB))).toEqual(['2026-02-28', '2026-02-28'])
  })

  test('the quick choices count from today', () => {
    expect(periodPresets(now, GB).map(({ label, period }) => [label, ...days(period)])).toEqual([
      ['Today', '2026-12-18', '2026-12-18'],
      ['Last 7 days', '2026-12-12', '2026-12-18'],
      ['This month', '2026-12-01', '2026-12-31'],
      ['Last month', '2026-11-01', '2026-11-30'],
      ['This year', '2026-01-01', '2026-12-31'],
    ])
    expect(days(periodPresets(parseDate('2027-01-31'), GB)[3]!.period)).toEqual(['2026-12-01', '2026-12-31'])
  })
})
