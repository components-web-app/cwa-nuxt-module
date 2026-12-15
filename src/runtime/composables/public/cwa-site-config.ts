// useCwaSiteConfig: the default site config and helpers to read and merge it.
import { defaultSiteConfig, mergeSiteConfig, processApiConfigValue, resolvedConfigToSiteConfig, responseToSiteConfig } from '#cwa/build-shared/site-config'

export function useCwaSiteConfig() {
  return {
    defaultSiteConfig,
    responseToConfig: responseToSiteConfig,
    mergeConfig: mergeSiteConfig,
    processApiConfigValue,
    resolvedConfigToSiteConfig,
  }
}
