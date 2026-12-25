// The @cwa/nuxt module: reads the options, registers the runtime, layer, components and server handlers, and writes the generated templates.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defu } from 'defu'
import {
  createResolver,
  defineNuxtModule,
  useLogger,
  tryResolveModule,
} from '@nuxt/kit'
import type { ModuleDependencies, Nuxt } from '@nuxt/schema'
import { defaultSiteConfig } from './runtime/build-shared/site-config'
import { resolveLoginPath } from './build/login-path'
import { filterAdminPrefetches, optimizeCwaDeps } from './build/bundle'
import { addCwaImports, registerCwaComponents } from './build/cwa-components'
import { addCwaPages, addCwaRouteRules, addFrameAncestorRules, collectExtensions } from './build/cwa-routes'
import { addAppPlugins, addPageCache, addServerRoutes, addSessionCaches, hasStaticRouteRules } from './build/cwa-server'
import { addCwaTemplates, watchCwaTemplates } from './build/cwa-templates'
import type { CwaExtension } from './build/extensions'
import { createModuleBuild } from './build/module-build'
import { NAME } from './build/module-context'
import type { CwaModuleContext } from './build/module-context'
import type { CwaModuleOptions } from './runtime/types'

export { NAME } from './build/module-context'

export type { CwaExtension, CwaExtensionAdminPage, CwaExtensionPageDataList, CwaExtensionPageDataTab } from './build/extensions'
export type { CwaExtensionCounts } from './runtime/build-shared/extension-areas'
export type { CwaFieldDescriptor } from './runtime/templates/components/core/ui/field-descriptors'

export interface CwaRuntimeConfig {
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

declare module 'nuxt/schema' {
  interface NuxtHooks {
    'cwa:build:extend': (register: (extension: CwaExtension) => void) => void | Promise<void>
    /** @deprecated use 'cwa:build:extend' */
    'cwa:extend': (register: (extension: CwaExtension) => void) => void | Promise<void>
  }
  interface PublicRuntimeConfig {
    cwa: {
      apiUrl: string
      apiUrlBrowser: string
    }
  }
  interface RuntimeConfig {
    cwa: { [K in keyof CwaRuntimeConfig]: CwaRuntimeConfig[K] }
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

    addCwaRouteRules(context)

    nuxt.options.build.transpile.push(resolve('./runtime'))

    logger.info(`Configuring auto-imports for CWA composables...`)
    addCwaImports(context)

    logger.info(`Configuring CWA default pages and components...`)
    addCwaPages(context)
    filterAdminPrefetches(context)

    logger.info(`Registering user components for CWA...`)
    nuxt.options.alias['#cwaComponents'] = join(cwaAppDir, 'components')
    const build = createModuleBuild(context)

    nuxt.hook('modules:done', async () => {
      await collectExtensions(context, build)
      addFrameAncestorRules(context)
      logger.info(`Configuring template to propagate module options and adding plugin for ${NAME} module...`)
      const topBarDefault = build.cwaBuild().topBarDefault(options.admin?.topBar)
      const startInEditMode = options.admin?.startInEditMode === true
      if ('pageData' in options) {
        logger.warn(`${NAME}: cwa.pageData in nuxt.config.ts is no longer read. Move each class to its own file, app/cwa/page-data/<Class>/<Class>.ts, with export default defineCwaPageData({ … }): https://github.com/components-web-app/cwa-nuxt-module#upgrading`)
      }

      const runtime = {
        staticRender: options.staticRender ?? hasStaticRouteRules(nuxt.options.routeRules, nuxt.options.nitro?.routeRules),
        pageCacheEnabled: options.pageCache?.enabled ?? true,
        clearCachesOnSessionEnd: addSessionCaches(context),
      }
      addCwaTemplates(context, build, { topBarDefault, startInEditMode, runtime, version, name })
      addAppPlugins(context)
      if (runtime.pageCacheEnabled) {
        addPageCache(context, runtime.staticRender)
      }
      addServerRoutes(context)
    })

    registerCwaComponents(context, build)
    watchCwaTemplates(context, build)
    optimizeCwaDeps(context)

    logger.success(`Added ${NAME} module successfully.`)
  },
})
