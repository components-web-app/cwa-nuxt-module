import { defaultSiteConfig, mergeSiteConfig, processApiConfigValue, resolvedConfigToSiteConfig, responseToSiteConfig } from '#cwa/shared/site-config'

export function useCwaSiteConfig() {
  return {
    defaultSiteConfig,
    responseToConfig: responseToSiteConfig,
    mergeConfig: mergeSiteConfig,
    processApiConfigValue,
    resolvedConfigToSiteConfig,
  }
}

export default useCwaSiteConfig
