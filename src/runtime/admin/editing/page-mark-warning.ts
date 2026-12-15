// Warns once about a data-cwa-page-field or data-cwa-page-tab value that matches nothing in page settings.
import { consola } from 'consola'

const warned = new Set<string>()

export function warnUnknownPageMark(attribute: 'data-cwa-page-field' | 'data-cwa-page-tab', value: string) {
  const mark = `${attribute}="${value}"`
  if (warned.has(mark)) {
    return
  }
  warned.add(mark)
  consola.warn(`[CWA] ${mark} matches nothing in this page's settings. Check its spelling, and that this type of page and this user have it.`)
}
