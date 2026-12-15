// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { defaultSiteConfig, mergeSiteConfig, processApiConfigValue, resolvedConfigToSiteConfig, responseToSiteConfig } from '#cwa/build-shared/site-config'
import type { SiteConfigParams } from '#cwa/types'

describe('site config', () => {
  describe('processApiConfigValue', () => {
    test.each([
      { input: '0', expected: false },
      { input: '1', expected: true },
      { input: 'false', expected: false },
      { input: 'true', expected: true },
    ])('converts string "$input" to boolean $expected', ({ input, expected }) => {
      expect(processApiConfigValue(input)).toBe(expected)
    })

    test('passes through non-boolean strings', () => {
      expect(processApiConfigValue('hello')).toBe('hello')
    })

    test('passes through numbers', () => {
      expect(processApiConfigValue(42)).toBe(42)
    })

    test('passes through undefined', () => {
      expect(processApiConfigValue(undefined)).toBeUndefined()
    })

    test('passes through null', () => {
      expect(processApiConfigValue(null)).toBeNull()
    })
  })

  describe('mergeSiteConfig', () => {
    test('returns defaultSiteConfig when called with no args', () => {
      expect(mergeSiteConfig()).toEqual(defaultSiteConfig)
    })

    test('overrides default values with provided config', () => {
      const result = mergeSiteConfig({ siteName: 'My Site', indexable: false })
      expect(result.siteName).toBe('My Site')
      expect(result.indexable).toBe(false)
      expect(result.sitemapEnabled).toBe(defaultSiteConfig.sitemapEnabled)
    })

    test('filters out empty string values', () => {
      const result = mergeSiteConfig({ siteName: '' })
      expect(result.siteName).toBe(defaultSiteConfig.siteName)
    })

    test('filters out undefined values', () => {
      const result = mergeSiteConfig({ siteName: undefined })
      expect(result.siteName).toBe(defaultSiteConfig.siteName)
    })

    test('merges multiple configs left to right', () => {
      const result = mergeSiteConfig({ siteName: 'First' }, { siteName: 'Second' })
      expect(result.siteName).toBe('Second')
    })

    test('later configs take precedence', () => {
      const result = mergeSiteConfig({ indexable: false }, { indexable: true })
      expect(result.indexable).toBe(true)
    })
  })

  describe('responseToSiteConfig', () => {
    test('returns empty object when data has no member array', () => {
      expect(responseToSiteConfig({ '@id': '/config', '@type': 'SiteConfig' })).toEqual({})
    })

    test('returns empty object when member is not an array', () => {
      expect(responseToSiteConfig({ '@id': '/config', '@type': 'SiteConfig', 'member': 'bad' })).toEqual({})
    })

    test('converts member rows to config merged with defaults', () => {
      const data = {
        '@id': '/config',
        '@type': 'SiteConfig',
        'member': [
          { '@id': '/config/1', '@type': 'SiteConfigParam', 'key': 'siteName', 'value': 'Test Site' },
          { '@id': '/config/2', '@type': 'SiteConfigParam', 'key': 'indexable', 'value': '0' },
        ],
      }
      const result = responseToSiteConfig(data)
      expect(result.siteName).toBe('Test Site')
      expect(result.indexable).toBe(false)
    })

    test('with noMerge=true returns raw parsed values without defaults', () => {
      const data = {
        '@id': '/config',
        '@type': 'SiteConfig',
        'member': [
          { '@id': '/config/1', '@type': 'SiteConfigParam', 'key': 'siteName', 'value': 'Test Site' },
        ],
      }
      const result = responseToSiteConfig(data, true)
      expect(result).toEqual({ siteName: 'Test Site' })
      expect(result).not.toHaveProperty('indexable')
    })
  })

  describe('resolvedConfigToSiteConfig', () => {
    test('maps config fields to site config shape', () => {
      const config = { ...defaultSiteConfig, siteName: 'My App', canonicalUrl: 'https://example.com' }
      const result = resolvedConfigToSiteConfig(config)
      expect(result).toEqual({
        name: 'My App',
        indexable: true,
        url: 'https://example.com',
      })
    })

    test('blocks search engines only when the setting is off, never because it is missing', () => {
      const { indexable, ...withoutIndexable } = defaultSiteConfig
      expect(indexable).toBe(true)
      expect(resolvedConfigToSiteConfig({ ...defaultSiteConfig, indexable: false }).indexable).toBe(false)
      expect(resolvedConfigToSiteConfig(withoutIndexable as SiteConfigParams).indexable).toBe(true)
      expect(resolvedConfigToSiteConfig({ ...defaultSiteConfig, indexable: null } as unknown as SiteConfigParams).indexable).toBe(true)
    })
  })

  describe('defaultSiteConfig', () => {
    test('has expected default values', () => {
      expect(defaultSiteConfig).toMatchObject({
        indexable: true,
        sitemapEnabled: true,
        maintenanceModeEnabled: false,
        fallbackTitle: true,
        concatTitle: true,
        robotsAllowNonSeoCrawlers: true,
        robotsAllowAiBots: true,
        robotsRemoveSitemap: false,
        siteName: 'CWA Web App',
      })
    })
  })
})
