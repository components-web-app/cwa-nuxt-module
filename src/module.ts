import { join } from 'path'
import { readFileSync } from 'node:fs'
import { defu } from 'defu'
import {
  addPlugin,
  addServerHandler,
  addServerTemplate,
  addTemplate,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  useLogger,
  addServerPlugin,
  hasNuxtModule,
  tryResolveModule,
} from '@nuxt/kit'
import type { ModuleDependencies, Nuxt } from '@nuxt/schema'
import { READINESS_DEFAULTS } from './runtime/build-shared/readiness-defaults'
import { defaultSiteConfig } from './runtime/build-shared/site-config'
import type { CwaExtension } from './build/extensions'
import { resolveLoginPath } from './build/login-path'
import { renderOptionsTemplate, serverOptionsTemplate } from './build/cwa-build'
import { SITEMAP_CACHE_DEFAULTS } from './runtime/build-shared/sitemap-cache-defaults'
import type { CwaModuleOptions } from './runtime/types'
import { filterAdminPrefetches, optimizeCwaDeps } from './build/bundle'
import { addCwaImports, registerCwaComponents } from './build/cwa-components'
import { addCwaPages, addCwaRouteRules, addFrameAncestorRules, collectExtensions } from './build/cwa-routes'
import { addCwaTemplates, watchCwaTemplates } from './build/cwa-templates'
import { createModuleBuild } from './build/module-build'
import { NAME } from './build/module-context'
import type { CwaModuleContext } from './build/module-context'

export { NAME } from './build/module-context'

export type { CwaExtension, CwaExtensionAdminPage, CwaExtensionPageDataList, CwaExtensionPageDataTab } from './build/extensions'
export type { CwaFieldDescriptor } from './runtime/templates/components/core/ui/field-descriptors'

declare module 'nuxt/schema' {
  interface NuxtHooks {
    'cwa:extend': (register: (extension: CwaExtension) => void) => void | Promise<void>
  }
  interface PublicRuntimeConfig {
    cwa: {
      apiUrl: string
      apiUrlBrowser: string
    }
  }
  interface RuntimeConfig {
    cwa: {
      apiUrl: string
      pageCacheWarm: {
        concurrency: number
        timeout: number
        origin: string
      }
      readiness: {
        path: string
        timeout: number
      }
      sitemapCache: {
        sharedMaxAge: number
        staleWhileRevalidate: number
      }
      csp?: {
        scriptSrc: string[]
        edgeNonce: boolean
        reportOnly: boolean
      }
    }
  }
}

const OG_IMAGE_RENDERER_PACKAGES = ['satori', '@resvg/resvg-js'] as const

const ogImageModuleDependency: ModuleDependencies = {
  'nuxt-og-image': {
    version: '^7.0',
  },
}

const baseModuleDependencies: ModuleDependencies = {
  '@pinia/nuxt': {
    version: '^1.0.2',
    optional: false,
  },
  '@nuxtjs/robots': {
    version: '^7.0',
  },
  '@nuxtjs/sitemap': {
    version: '^9.0.1',
    optional: false,
    defaults: {
      cacheMaxAgeSeconds: 0,
      sitemaps: {
        cwa: {
          sources: ['/__sitemap__/cwa-urls'],
          chunks: true,
        },
      },
    },
  },
  'nuxt-link-checker': {
    version: '^6.0',
  },
  'nuxt-schema-org': {
    version: '^7.0',
  },
  'nuxt-seo-utils': {
    version: '^9.0',
  },
  'nuxt-site-config': {
    version: '^5.0.1',
  },
}

async function hasOgImageRenderer(nuxt: Nuxt): Promise<boolean> {
  const resolved = await Promise.all(
    OG_IMAGE_RENDERER_PACKAGES.map(id => tryResolveModule(id, nuxt.options.modulesDir)),
  )
  return resolved.every(Boolean)
}

export default defineNuxtModule<CwaModuleOptions>({
  moduleDependencies: async (nuxt: Nuxt): Promise<ModuleDependencies> => (
    await hasOgImageRenderer(nuxt)
      ? { ...baseModuleDependencies, ...ogImageModuleDependency }
      : baseModuleDependencies
  ),
  meta: {
    name: NAME,
    configKey: 'cwa',
    compatibility: {
      nuxt: '>=4.6.0',
    },
  },
  defaults: {
    storeName: 'cwa',
    siteConfig: defaultSiteConfig,
  },
  async setup(options, nuxt) {
    const logger = useLogger(NAME)
    const { resolve } = createResolver(import.meta.url)

    const { version, name } = JSON.parse(
      readFileSync(resolve('../package.json'), 'utf8'),
    )
    logger.info(`Adding ${NAME} module (${name}@${version})...`)

    if (!await hasOgImageRenderer(nuxt)) {
      logger.warn(`${NAME}: open graph image generation is disabled. Install ${OG_IMAGE_RENDERER_PACKAGES.join(' and ')} to enable it.`)
    }

    nuxt.options.runtimeConfig.public.cwa = defu(nuxt.options.runtimeConfig.public.cwa, {
      apiUrl: '',
      apiUrlBrowser: '',
    })

    nuxt.options.alias['#cwa'] = resolve('./runtime')
    nuxt.options.alias['#cwa-layer'] = resolve('./layer')
    const appDir = resolve(`${nuxt.options.dir.app}`)
    const cwaAppDir = join(appDir, 'cwa')

    const context: CwaModuleContext = {
      nuxt,
      options,
      logger,
      resolve,
      loginPath: resolveLoginPath(options.auth?.loginPath),
      rootLayoutName: options.layoutName || 'cwa-root-layout',
      appDir,
      cwaAppDir,
      vueTemplatesDir: resolve('./runtime/templates'),
      extensions: [],
    }
    const { loginPath } = context

    addCwaRouteRules(context)

    const runtimeDir = resolve('./runtime')
    nuxt.options.build.transpile.push(runtimeDir)

    logger.info(`Configuring auto-imports for CWA composables...`)
    addCwaImports(context)

    logger.info(`Configuring CWA default pages and components...`)
    addCwaPages(context)
    filterAdminPrefetches(context)

    logger.info(`Registering user components for CWA...`)
    const userComponentsPath = join(cwaAppDir, 'components')
    nuxt.options.alias['#cwaComponents'] = userComponentsPath

    const build = createModuleBuild(context)
    const { cwaBuild } = build

    function resolveSessionEndCaches(): string[] {
      if (!hasNuxtModule('@vite-pwa/nuxt', nuxt)) {
        return []
      }
      if ((nuxt.options as { pwa?: { disable?: boolean } }).pwa?.disable) {
        return []
      }
      return options.auth?.clearCachesOnSessionEnd ?? ['cwa-api']
    }

    function hasStaticRouteRules(): boolean {
      const routeRules = { ...nuxt.options.routeRules, ...nuxt.options.nitro?.routeRules }
      return Object.values(routeRules).some(rule => !!(rule?.isr || rule?.swr || rule?.prerender))
    }

    nuxt.hook('modules:done', async () => {
      await collectExtensions(context, build)
      addFrameAncestorRules(context)
      logger.info(`Configuring template to propagate module options and adding plugin for ${NAME} module...`)
      const topBarDefault = cwaBuild().topBarDefault(options.admin?.topBar)
      const startInEditMode = options.admin?.startInEditMode === true
      const csp = options.csp
      if ('pageData' in options) {
        logger.warn(`${NAME}: cwa.pageData in nuxt.config.ts is no longer read. Move each class to its own file, app/cwa/page-data/<Class>/<Class>.ts, with export default defineCwaPageData({ … }): https://github.com/components-web-app/cwa-nuxt-module#upgrading`)
      }

      const staticRender = options.staticRender ?? hasStaticRouteRules()
      const pageCacheEnabled = options.pageCache?.enabled ?? true
      const sessionEndCaches = resolveSessionEndCaches()
      if (sessionEndCaches.length) {
        addPlugin({
          src: resolve('./runtime/plugins/session-caches.client'),
          mode: 'client',
        })
      }

      addCwaTemplates(context, build, { topBarDefault, startInEditMode, runtime: { staticRender, pageCacheEnabled, clearCachesOnSessionEnd: sessionEndCaches }, version, name })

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

      if (!nuxt.options.dev && csp !== false) {
        addServerPlugin(resolve('./runtime/server/script-csp-plugin'))
        nuxt.options.runtimeConfig.cwa = defu(nuxt.options.runtimeConfig.cwa, {
          csp: { scriptSrc: csp?.scriptSrc ?? [], edgeNonce: csp?.edgeNonce ?? true, reportOnly: csp?.reportOnly ?? false },
        })
      }

      if (pageCacheEnabled) {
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
    })

    registerCwaComponents(context, build)

    watchCwaTemplates(context, build)
    optimizeCwaDeps(context)

    logger.success(`Added ${NAME} module successfully.`)
  },
})
