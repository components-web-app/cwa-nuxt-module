// Looks up each request's site config from the API, with a fallback.
import { consola } from 'consola'
import { options } from '#cwa-server-options'
import { mergeSiteConfig, responseToSiteConfig } from '#cwa/build-shared/site-config'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { createApiFetcher } from './api-fetcher'

const SITE_CONFIG_TIMEOUT = 5000

export const fallbackSiteConfig = () => mergeSiteConfig(options.siteConfig)

export const resolveConfigEventHandler = async (e?: { context: Record<string, any> }) => {
  if (e?.context.cwaSiteConfig) {
    return e.context.cwaSiteConfig
  }
  const { fetcher, options } = createApiFetcher()
  try {
    const data = await fetcher<CwaResource>('/_/site_config_parameters', {
      credentials: 'omit',
      timeout: SITE_CONFIG_TIMEOUT,
    })

    const config = mergeSiteConfig(options.siteConfig, responseToSiteConfig(data, true))

    if (e) {
      e.context.cwaSiteConfig = config
    }

    return config
  }
  catch (e) {
    consola.error(e)
    return
  }
}
