// Builds the sitemaps' Surrogate-Key and Cache-Control headers.
import { normaliseApiPathPrefix } from '#cwa/resources/resource-utils'
import { RENDERED_HTML_SURROGATE_KEY, SURROGATE_KEY_SEPARATOR } from '../api/site/http-cache'
import { SITEMAP_CACHE_DEFAULTS } from '#cwa/build-shared/sitemap-cache-defaults'

const ROUTE_COLLECTION_IRI = '/_/routes'

export interface SitemapCacheOptions {
  sharedMaxAge: number
  staleWhileRevalidate: number
}

export interface SitemapCacheDecision {
  surrogateKey: string
  cacheControl: string
}

export function resolveSitemapCacheOptions(options?: Partial<SitemapCacheOptions>): SitemapCacheOptions {
  return {
    sharedMaxAge: options?.sharedMaxAge ?? SITEMAP_CACHE_DEFAULTS.sharedMaxAge,
    staleWhileRevalidate: options?.staleWhileRevalidate ?? SITEMAP_CACHE_DEFAULTS.staleWhileRevalidate,
  }
}

function buildCacheControl(options: SitemapCacheOptions): string {
  const directives = ['public', 'max-age=0', `s-maxage=${options.sharedMaxAge}`]
  if (options.staleWhileRevalidate > 0) {
    directives.push(`stale-while-revalidate=${options.staleWhileRevalidate}`)
  }
  return directives.join(', ')
}

function routeCollectionIri(apiUrl?: string): string {
  const prefix = apiUrl ? normaliseApiPathPrefix(new URL(apiUrl, 'http://cwa.invalid').pathname) : undefined
  return `${prefix || ''}${ROUTE_COLLECTION_IRI}`
}

export function buildSitemapCacheHeaders({ apiUrl, options }: { apiUrl?: string, options: SitemapCacheOptions }): SitemapCacheDecision {
  return {
    surrogateKey: [RENDERED_HTML_SURROGATE_KEY, routeCollectionIri(apiUrl)].join(SURROGATE_KEY_SEPARATOR),
    cacheControl: buildCacheControl(options),
  }
}

export function buildCustomSitemapCacheHeaders({ options }: { options: SitemapCacheOptions }): SitemapCacheDecision {
  return {
    surrogateKey: RENDERED_HTML_SURROGATE_KEY,
    cacheControl: buildCacheControl(options),
  }
}
