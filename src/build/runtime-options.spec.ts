import { describe, expect, test } from 'vitest'
import { cwaRuntimeOptions } from './runtime-options'
import type { CwaModuleOptions } from '../runtime/types'

const everyOption: CwaModuleOptions & Record<string, unknown> = {
  storeName: 'cwa',
  siteConfig: { siteName: 'Kitchens' },
  pagesDepth: 2,
  routeCacheLimit: 50,
  staticRender: true,
  auth: { clearCachesOnSessionEnd: ['configured'], loginPath: '/sign-in' },
  realtime: { enabled: false },
  admin: { topBar: ['pages'], startInEditMode: true },
  upload: { image: { maxDimension: 1200 } as never },
  pageCache: { enabled: true, sharedMaxAge: 60, staleWhileRevalidate: 30 },
  sitemapCache: { sharedMaxAge: 120, staleWhileRevalidate: 10 },
  csp: { scriptSrc: ['https://cdn.example'] },
  layoutName: 'site-layout',
  pageData: { Old: {} },
  unknownKey: 'from an app',
}

const resolved = { staticRender: false, pageCacheEnabled: true, clearCachesOnSessionEnd: [] }

describe('cwaRuntimeOptions', () => {
  test('carries only the options the app reads at runtime, whatever else the app configured', () => {
    expect(cwaRuntimeOptions(everyOption, resolved)).toEqual({
      storeName: 'cwa',
      siteConfig: { siteName: 'Kitchens' },
      routeCacheLimit: 50,
      realtime: { enabled: false },
      upload: { image: { maxDimension: 1200 } },
      layoutName: 'site-layout',
      staticRender: false,
      pageCacheEnabled: true,
    })
  })

  test('takes static render, page cache and the session end caches as resolved by the build', () => {
    expect(cwaRuntimeOptions(everyOption, { staticRender: true, pageCacheEnabled: false, clearCachesOnSessionEnd: ['cwa-api'] })).toMatchObject({
      staticRender: true,
      pageCacheEnabled: false,
      auth: { clearCachesOnSessionEnd: ['cwa-api'] },
    })
  })

  test('sends no auth options when there are no caches to clear, so the login path never reaches the browser', () => {
    expect(cwaRuntimeOptions(everyOption, resolved)).not.toHaveProperty('auth')
  })
})
