// Groups a log's entries, already in order, under the reader's own days.
import { formatLongDay } from '#cwa/resources/date-time-input'

export interface LogDay<T> {
  label: string
  entries: T[]
}

export function groupByDay<T>(entries: T[], at: (entry: T) => string): LogDay<T>[] {
  const days: LogDay<T>[] = []
  for (const entry of entries) {
    const label = formatLongDay(at(entry))
    if (days.at(-1)?.label !== label) {
      days.push({ label, entries: [] })
    }
    days.at(-1)!.entries.push(entry)
  }
  return days
}
