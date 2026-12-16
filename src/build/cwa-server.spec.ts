import { describe, expect, test } from 'vitest'
import { hasStaticRouteRules } from './cwa-server'

describe('static render detection from route rules', () => {
  test('is false when the app has no route rules', () => {
    expect(hasStaticRouteRules(undefined, undefined)).toBe(false)
  })

  test('is false when the route rules contain no static rules', () => {
    expect(hasStaticRouteRules({ '/**': { ssr: true } as never, '/api/**': { cors: true } as never }, undefined)).toBe(false)
  })

  test.each([
    ['isr', { '/**': { isr: true } }],
    ['swr', { '/**': { swr: 60 } }],
    ['prerender', { '/': { prerender: true } }],
  ])('is true when any route rule is %s', (_name, routeRules) => {
    expect(hasStaticRouteRules(routeRules, undefined)).toBe(true)
  })

  test('reads the rules declared under nitro.routeRules too', () => {
    expect(hasStaticRouteRules({ '/**': { ssr: true } as never }, { '/blog/**': { isr: 60 } })).toBe(true)
  })

  test('takes nitro\'s rule over the app\'s for the same pattern, as Nuxt merges them', () => {
    expect(hasStaticRouteRules({ '/**': { isr: true } }, { '/**': { isr: false } })).toBe(false)
  })
})
