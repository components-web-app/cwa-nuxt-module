// The period picker's own sums, for an app's report: the period around a day, the one before or after, and its name.
import { parseDate } from '@internationalized/date'
import { currentDay, periodAround, periodName, stepPeriod } from '#cwa/templates/components/core/ui/period'
import type { Period, PeriodUnit } from '#cwa/templates/components/core/ui/period'

export type CwaPeriod = Period
export type CwaPeriodUnit = PeriodUnit

export function useCwaPeriods(locale = 'en-GB') {
  return {
    around: (unit: CwaPeriodUnit, day?: string): CwaPeriod => periodAround(unit, day ? parseDate(day) : currentDay(), locale),
    previous: (period: CwaPeriod): CwaPeriod => stepPeriod(period, -1, locale),
    next: (period: CwaPeriod): CwaPeriod => stepPeriod(period, 1, locale),
    name: (period: CwaPeriod): string => periodName(period, locale),
  }
}
