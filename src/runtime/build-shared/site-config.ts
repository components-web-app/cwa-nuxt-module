// Default site settings, and reading and merging the settings the API returns.
import type { CwaResource } from '#cwa/resources/resource-utils'
import type { CwaSiteConfigParameter } from '#cwa/storage/stores/site-config/state'
import type { SiteConfigParams } from '#cwa/types'

export const defaultSiteConfig: SiteConfigParams = {
  indexable: true,
  robotsAllowNonSeoCrawlers: true,
  robotsAllowAiBots: true,
  robotsText: '',
  robotsRemoveSitemap: false,
  sitemapEnabled: true,
  siteName: 'CWA Web App',
  fallbackTitle: true,
  concatTitle: true,
  maintenanceModeEnabled: false,
  sitemapXml: '',
  canonicalUrl: '',
}

export function processApiConfigValue(configValue: any) {
  let value = configValue
  if (configValue === '0' || configValue === '1' || configValue === 'false' || configValue === 'true') {
    value = Boolean(JSON.parse(configValue))
  }
  return value
}

function getRowsFromResponse(data: CwaResource) {
  const configRows = data['member']
  if (!configRows || !Array.isArray(configRows)) {
    return
  }
  return configRows as CwaSiteConfigParameter[]
}

function siteConfigRowsToConfig(configRows: CwaSiteConfigParameter[]) {
  const configData: Partial<SiteConfigParams> = {}
  for (const configRow of configRows) {
    const configKey = configRow.key as keyof SiteConfigParams
    configData[configKey] = processApiConfigValue(configRow.value)
  }
  return configData
}

export function mergeSiteConfig(...configs: Partial<SiteConfigParams>[]): SiteConfigParams {
  const filteredConfigs = configs
    .filter(c => (c !== undefined))
    .map((c) => {
      return Object.entries(c).reduce((obj: Partial<SiteConfigParams>, [key, value]) => {
        if (value !== undefined && value !== '') {
          // @ts-expect-error key as any?
          obj[key] = value
        }
        return obj
      }, {} as Partial<SiteConfigParams>)
    })
  return Object.assign(
    {},
    defaultSiteConfig,
    ...filteredConfigs,
  )
}

export function responseToSiteConfig(data: CwaResource, noMerge?: boolean) {
  const rows = getRowsFromResponse(data)
  if (!rows) {
    return {}
  }
  if (noMerge) {
    return siteConfigRowsToConfig(rows)
  }
  return mergeSiteConfig(siteConfigRowsToConfig(rows))
}

export function resolvedConfigToSiteConfig(config: SiteConfigParams) {
  return {
    name: config.siteName,
    indexable: config.indexable !== false,
    url: config.canonicalUrl,
  }
}
