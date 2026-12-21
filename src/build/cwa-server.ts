// Adds the module's app plugins, server plugins, handlers and imports and their runtime config: session caches, the script CSP, the page cache, site config, the sitemap and the health checks.
import { defu } from 'defu'
import { addPlugin, addServerHandler, addServerImports, addServerPlugin, addServerTemplate, addTemplate, addTypeTemplate, hasNuxtModule } from '@nuxt/kit'
import { READINESS_DEFAULTS } from '../runtime/build-shared/readiness-defaults'
import { SITEMAP_CACHE_DEFAULTS } from '../runtime/build-shared/sitemap-cache-defaults'
import { renderOptionsTemplate, serverOptionsTemplate } from './cwa-build'
import { NAME } from './module-context'
import type { CwaModuleContext } from './module-context'

type RouteRule = { isr?: unknown, swr?: unknown, prerender?: unknown } | undefined

export function hasStaticRouteRules(routeRules: Record<string, RouteRule> | undefined, nitroRouteRules: Record<string, RouteRule> | undefined): boolean {
  return Object.values({ ...routeRules, ...nitroRouteRules }).some(rule => !!(rule?.isr || rule?.swr || rule?.prerender))
}

function sessionEndCaches({ nuxt, options }: CwaModuleContext): string[] {
  if (!hasNuxtModule('@vite-pwa/nuxt', nuxt)) {
    return []
  }
  if ((nuxt.options as { pwa?: { disable?: boolean } }).pwa?.disable) {
    return []
  }
  return options.auth?.clearCachesOnSessionEnd ?? ['cwa-api']
}

export function addSessionCaches(context: CwaModuleContext): string[] {
  const caches = sessionEndCaches(context)
  if (caches.length) {
    addPlugin({
      src: context.resolve('./runtime/plugins/session-caches.client'),
      mode: 'client',
    })
  }
  return caches
}

export function addAppPlugins({ nuxt, options, resolve }: CwaModuleContext) {
  addPlugin({
    src: resolve('./runtime/plugins/cwa'),
  })

  addPlugin({
    src: resolve('./runtime/plugins/page-loading.client'),
    mode: 'client',
  })

  addPlugin({
    src: resolve('./runtime/plugins/route-layout.client'),
    mode: 'client',
  })

  nuxt.options.runtimeConfig.cwa = defu(nuxt.options.runtimeConfig.cwa, {
    apiUrl: '',
    readiness: { ...READINESS_DEFAULTS },
    sitemapCache: {
      sharedMaxAge: options.sitemapCache?.sharedMaxAge ?? SITEMAP_CACHE_DEFAULTS.sharedMaxAge,
      staleWhileRevalidate: options.sitemapCache?.staleWhileRevalidate ?? SITEMAP_CACHE_DEFAULTS.staleWhileRevalidate,
    },
  })

  const csp = options.csp
  if (!nuxt.options.dev && csp !== false) {
    addServerPlugin(resolve('./runtime/server/script-csp-plugin'))
    nuxt.options.runtimeConfig.cwa = defu(nuxt.options.runtimeConfig.cwa, {
      csp: { scriptSrc: csp?.scriptSrc ?? [], edgeNonce: csp?.edgeNonce ?? true, reportOnly: csp?.reportOnly ?? false },
    })
  }
}

export function addPageCache({ nuxt, options, logger, resolve }: CwaModuleContext, staticRender: boolean) {
  if (staticRender) {
    logger.warn(`${NAME}: pageCache is enabled alongside isr/swr/prerender route rules. Nitro's own cache is not purged by the API, so edits will not appear until the route rule window lapses.`)
  }
  addTemplate({
    filename: 'cwa-render-options.ts',
    getContents: () => renderOptionsTemplate(options.pageCache),
  })
  addPlugin({
    src: resolve('./runtime/plugins/page-cache.server'),
    mode: 'server',
  })
  addServerPlugin(resolve('./runtime/server/page-cache-plugin'))
  nuxt.options.runtimeConfig.cwa = defu(nuxt.options.runtimeConfig.cwa, {
    pageCacheWarm: { concurrency: 3, timeout: 30000, origin: '' },
  })
  addServerHandler({
    route: '/_cwa/page-cache/warm',
    method: 'post',
    handler: resolve('./runtime/server/cwa-page-cache-warm.post'),
  })
}

export function addServerRoutes({ nuxt, options, resolve, loginPath }: CwaModuleContext) {
  addServerTemplate({
    filename: '#cwa-server-options',
    getContents: () => serverOptionsTemplate({ siteConfig: options.siteConfig, loginPath }),
  })
  addTypeTemplate({
    filename: 'types/cwa-server-options.d.ts',
    write: true,
    getContents: () => `declare module '#cwa-server-options' {
  export const options: {
    siteConfig: Partial<import('#cwa/types').SiteConfigParams>
    loginPath: string
  }
}
`,
  }, { nitro: true, nuxt: true })
  nuxt.options.serverHandlers.unshift({
    middleware: true,
    handler: resolve('./runtime/server/site-config-middleware'),
  })
  addServerPlugin(resolve('./runtime/server/site-config-plugin'))
  addServerImports([{ name: 'createCwaServerFetch', from: resolve('./runtime/server/cwa-server-fetch') }])
  addServerPlugin(resolve('./runtime/server/assistant-connect-plugin'))
  addServerHandler({
    route: '/__sitemap__/cwa-urls',
    handler: resolve('./runtime/server/cwa-urls.get'),
  })
  addServerHandler({
    route: '/__sitemap__/cwa-custom.xml',
    handler: resolve('./runtime/server/cwa-custom-sitemap.get'),
  })
  addServerPlugin(resolve('./runtime/server/sitemap-cache-plugin'))
  addServerHandler({
    route: '/_cwa/healthcheck',
    handler: resolve('./runtime/server/cwa-healthcheck.get'),
  })
  addServerHandler({
    route: '/_cwa/readiness',
    handler: resolve('./runtime/server/cwa-readiness.get'),
  })
}
