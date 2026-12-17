// Reads the sitemap cache settings and API URL from runtime config.
import { useRuntimeConfig } from 'nitropack/runtime'
import { resolveSitemapCacheOptions } from '#cwa/server/sitemap-cache-headers'
import type { SitemapCacheOptions } from '#cwa/server/sitemap-cache-headers'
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
