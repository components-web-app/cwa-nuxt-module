// Reads the sitemap cache settings and API URL from runtime config.
import { useRuntimeConfig } from 'nitropack/runtime'
import { resolveSitemapCacheOptions } from '#cwa/api/site/sitemap-cache'
import type { SitemapCacheOptions } from '#cwa/api/site/sitemap-cache'
import type { ApiUrlRuntimeConfig } from '#cwa/api/api-url'
import { resolveApiUrl } from '#cwa/api/api-url'

export function useSitemapCacheSettings(): { apiUrl: string, options: SitemapCacheOptions } {
  const runtimeConfig = useRuntimeConfig()
  const { url } = resolveApiUrl(runtimeConfig as ApiUrlRuntimeConfig, true)
  const sitemapCache = (runtimeConfig.cwa as { sitemapCache?: Partial<SitemapCacheOptions> } | undefined)?.sitemapCache
  return {
    apiUrl: url,
    options: resolveSitemapCacheOptions(sitemapCache),
  }
}
