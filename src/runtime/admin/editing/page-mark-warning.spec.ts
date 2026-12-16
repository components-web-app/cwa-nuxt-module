import { afterEach, describe, expect, test, vi } from 'vitest'
import { consola } from 'consola'
import { warnUnknownPageMark } from './page-mark-warning'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('warnUnknownPageMark', () => {
  test('names the mark that matched nothing', () => {
    const warn = vi.spyOn(consola, 'warn').mockImplementation(() => undefined)

    warnUnknownPageMark('data-cwa-page-field', 'subtitel')

    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0]![0]).toContain('data-cwa-page-field="subtitel" matches nothing in this page\'s settings')
  })

  test('warns once per mark, and again for another value or attribute', () => {
    const warn = vi.spyOn(consola, 'warn').mockImplementation(() => undefined)

    warnUnknownPageMark('data-cwa-page-tab', 'sea')
    warnUnknownPageMark('data-cwa-page-tab', 'sea')
    warnUnknownPageMark('data-cwa-page-tab', 'seoo')
    warnUnknownPageMark('data-cwa-page-field', 'sea')

    expect(warn.mock.calls.map(([message]) => String(message).match(/data-cwa-page-\w+="\w+"/)![0])).toEqual([
      'data-cwa-page-tab="sea"',
      'data-cwa-page-tab="seoo"',
      'data-cwa-page-field="sea"',
    ])
  })
})
