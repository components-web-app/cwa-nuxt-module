// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { useCwaSiteConfig } from '#cwa/composables/public/useCwaSiteConfig'
import { defaultSiteConfig } from '#cwa/build-shared/site-config'

describe('useCwaSiteConfig', () => {
  test('gives an app the shared site config utils under their public names', () => {
    const { defaultSiteConfig: defaults, mergeConfig, responseToConfig, processApiConfigValue, resolvedConfigToSiteConfig } = useCwaSiteConfig()
    expect(defaults).toBe(defaultSiteConfig)
    expect(mergeConfig({ siteName: 'Kitchens' })).toEqual({ ...defaultSiteConfig, siteName: 'Kitchens' })
    expect(responseToConfig({ '@id': '/c', '@type': 'C', 'member': [{ key: 'indexable', value: '0' }] }, true)).toEqual({ indexable: false })
    expect(processApiConfigValue('true')).toBe(true)
    expect(resolvedConfigToSiteConfig({ ...defaultSiteConfig, siteName: 'Kitchens' })).toEqual({ name: 'Kitchens', indexable: true, url: '' })
  })
})
