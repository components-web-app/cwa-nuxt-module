// Sitemap source listing the CWA page URLs.
import { defineSitemapEventHandler } from '#sitemap/server'
import { resolveConfigEventHandler } from './site-config-lookup'
import { fetchCwaPagePaths } from './page-paths'
import type { EventHandler } from 'nuxt/server'
import type { SitemapUrlInput } from '#sitemap/types'

const handler: EventHandler<SitemapUrlInput[] | Promise<SitemapUrlInput[]>> = defineSitemapEventHandler(async (e): Promise<SitemapUrlInput[]> => {
  const resolvedConfig = await resolveConfigEventHandler(e)
  if (!resolvedConfig || !resolvedConfig.sitemapEnabled) {
    return []
  }

  const paths = await fetchCwaPagePaths()
  return paths.map(loc => ({ loc }) as SitemapUrlInput)
})

export default handler
