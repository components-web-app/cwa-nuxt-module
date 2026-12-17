import { describe, expect, test } from 'vitest'
import { cwaPageRoutes } from './cwa-routes'

describe('the CWA page routes', () => {
  const meta = { cwa: { fetch: true }, layout: 'cwa-root-layout', key: 'cwa-page' }

  test('are sibling records, one per depth, so a CWA route matches a single record (#337)', () => {
    expect(cwaPageRoutes('/cwa-page.vue', 2, 'cwa-root-layout')).toEqual([
      { name: 'cwaPage0', path: '/', meta, file: '/cwa-page.vue' },
      { name: 'cwaPage1', path: '/:cwaPage1', meta, file: '/cwa-page.vue' },
      { name: 'cwaPage2', path: '/:cwaPage1/:cwaPage2', meta, file: '/cwa-page.vue' },
    ])
  })

  test('share one key, so navigating between them never remounts the page (#337)', () => {
    expect(new Set(cwaPageRoutes('/cwa-page.vue', 4, 'cwa-root-layout').map(page => page.meta?.key))).toEqual(new Set(['cwa-page']))
  })

  test('declare no cwaPage0 param, which the fetcher reads as an IRI', () => {
    expect(cwaPageRoutes('/cwa-page.vue', 4, 'cwa-root-layout').filter(page => page.path.includes(':cwaPage0'))).toEqual([])
  })

  test('take the layout they are given', () => {
    expect(cwaPageRoutes('/cwa-page.vue', 1, 'my-root').map(page => page.meta?.layout)).toEqual(['my-root', 'my-root'])
  })
})
