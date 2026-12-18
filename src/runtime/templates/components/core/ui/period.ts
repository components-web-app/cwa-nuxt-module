// Works out the days a day, week, month, quarter or year covers, the ones before and after it, and its name.
import { endOfMonth, endOfWeek, endOfYear, getLocalTimeZone, parseDate, startOfMonth, startOfWeek, startOfYear, today } from '@internationalized/date'
import type { CalendarDate } from '@internationalized/date'

export type PeriodUnit = 'day' | 'week' | 'month' | 'quarter' | 'year'

export interface Period {
  unit: PeriodUnit | 'custom'
  from: string
  to: string
}

export const periodUnits: { value: PeriodUnit, label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
]

export function currentDay() {
  return today(getLocalTimeZone())
}

function daysOf(unit: PeriodUnit, day: CalendarDate, locale: string): [CalendarDate, CalendarDate] {
  if (unit === 'week') {
    return [startOfWeek(day, locale), endOfWeek(day, locale)]
  }
  if (unit === 'month') {
    return [startOfMonth(day), endOfMonth(day)]
  }
  if (unit === 'quarter') {
    const start = startOfMonth(day).subtract({ months: (day.month - 1) % 3 })
    return [start, endOfMonth(start.add({ months: 2 }))]
  }
  return unit === 'year' ? [startOfYear(day), endOfYear(day)] : [day, day]
}

export function periodAround(unit: PeriodUnit, day: CalendarDate, locale: string): Period {
  const [from, to] = daysOf(unit, day, locale)
  return { unit, from: from.toString(), to: to.toString() }
}

export function customPeriod(from: CalendarDate, to: CalendarDate): Period {
  return { unit: 'custom', from: from.toString(), to: to.toString() }
}

export function changeUnit(period: Period, unit: PeriodUnit, now: CalendarDate, locale: string): Period {
  const from = parseDate(period.from)
  const to = parseDate(period.to)
  const holdsToday = from.compare(now) <= 0 && to.compare(now) >= 0
  return periodAround(unit, holdsToday ? now : to, locale)
}

export function stepPeriod(period: Period, by: 1 | -1, locale: string): Period {
  const from = parseDate(period.from)
  const to = parseDate(period.to)
  if (period.unit === 'custom') {
    const days = (to.compare(from) + 1) * by
    return customPeriod(from.add({ days }), to.add({ days }))
  }
  return periodAround(period.unit, by > 0 ? to.add({ days: 1 }) : from.subtract({ days: 1 }), locale)
}

export function periodName({ unit, from, to }: Period, locale: string): string {
  const at = (day: string) => new Date(`${day}T00:00:00Z`)
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })
  if (unit === 'year') {
    return format({ year: 'numeric' }).format(at(from))
  }
  if (unit === 'quarter') {
    return `Q${Math.ceil(parseDate(from).month / 3)} ${format({ year: 'numeric' }).format(at(from))}`
  }
  if (unit === 'month') {
    return format({ month: 'long', year: 'numeric' }).format(at(from))
  }
  const days = format({ day: 'numeric', month: 'short', year: 'numeric' })
  return from === to ? days.format(at(from)) : days.formatRange(at(from), at(to))
}

export function periodPresets(now: CalendarDate, locale: string): { label: string, period: Period }[] {
  return [
    { label: 'Today', period: periodAround('day', now, locale) },
    { label: 'Last 7 days', period: customPeriod(now.subtract({ days: 6 }), now) },
    { label: 'This month', period: periodAround('month', now, locale) },
    { label: 'Last month', period: periodAround('month', startOfMonth(now).subtract({ days: 1 }), locale) },
    { label: 'This year', period: periodAround('year', now, locale) },
  ]
}
