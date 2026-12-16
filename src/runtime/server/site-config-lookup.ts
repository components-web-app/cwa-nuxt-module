// The server's API fetcher and the per-request site config lookup.
import { $fetch } from 'ofetch'
import { consola } from 'consola'
import { useRuntimeConfig } from 'nitropack/runtime'
import { options } from '#cwa-server-options'
import { mergeSiteConfig, responseToSiteConfig } from '#cwa/build-shared/site-config'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type { ApiUrlRuntimeConfig } from '#cwa/api/api-url'
import { resolveApiUrl } from '#cwa/api/api-url'

const SITE_CONFIG_TIMEOUT = 5000

export const useFetcher = () => {
  const { url } = resolveApiUrl(useRuntimeConfig() as ApiUrlRuntimeConfig, true)
  const fetcher = $fetch.create({
    baseURL: url,
    headers: {
      accept: 'application/ld+json,application/json',
    },
    credentials: 'include',
  })
  return {
    fetcher,
    options,
  }
}

export const fallbackSiteConfig = () => mergeSiteConfig(options.siteConfig)

export const resolveConfigEventHandler = async (e?: { context: Record<string, any> }) => {
  if (e?.context.cwaSiteConfig) {
    return e.context.cwaSiteConfig
  }
  const { fetcher, options } = useFetcher()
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

export default useFetcher
