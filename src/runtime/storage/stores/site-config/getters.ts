// Getters of the site config store: the merged config, or only what a page render needs.
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import type { CwaSiteConfigStateInterface } from './state'
import type { CwaRenderSiteConfig, CwaSiteConfig, SiteConfigParams } from '#cwa/types'
import { useCwaSiteConfig } from '#imports'

export interface CwaSiteConfigGettersInterface {
  getConfig: ComputedRef<CwaSiteConfig>
}

export function toRenderConfig({ siteName, fallbackTitle, concatTitle }: SiteConfigParams): CwaRenderSiteConfig {
  return { siteName, fallbackTitle, concatTitle }
}

export default function (siteConfigState: CwaSiteConfigStateInterface): CwaSiteConfigGettersInterface {
  return {
    getConfig: computed<CwaSiteConfig>(() => {
      const { mergeConfig } = useCwaSiteConfig()
      const config = mergeConfig(siteConfigState.config.value)
      return siteConfigState.serverConfig.value ? config : toRenderConfig(config)
    }),
  }
}
