import { join } from 'path'
import path from 'node:path'
import { statSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { defu } from 'defu'
import {
  addComponent,
  addImports,
  addImportsDir,
  addPlugin,
  addRouteMiddleware,
  addServerHandler,
  addServerTemplate,
  addTemplate,
  addTypeTemplate,
  addVitePlugin,
  createResolver,
  defineNuxtModule,
  extendPages,
  getLayerDirectories,
  resolveAlias,
  resolveModule,
  updateTemplates,
  useLogger,
  extendRouteRules,
  addServerPlugin,
  hasNuxtModule,
  tryResolveModule,
} from '@nuxt/kit'
import type { Component, ComponentsDir, ModuleDependencies, Nuxt, NuxtPage, ViteConfig } from '@nuxt/schema'
import { READINESS_DEFAULTS } from './runtime/build-shared/readiness-defaults'
import { defaultSiteConfig } from './runtime/build-shared/site-config'
import { resolveCwaLayers, layerPriority } from './build/cwa-layers'
import type { CwaFile } from './build/cwa-layers'
import { lucideNamesTypeTemplate } from './build/admin-resources'
import type { LucideIconSet } from './build/admin-resources'
import { isPageDataFile } from './build/page-data-config'
import { addExtensionAdminPages, extensionPageDataTemplate, extensionRouteRules } from './build/extensions'
import type { CwaExtension } from './build/extensions'
import { moveLoginPage, resolveLoginPath } from './build/login-path'
import { frameAncestorRouteRules, framedPaths } from './build/frame-ancestors'
import { cwaRuntimeOptions } from './build/runtime-options'
import { adminOptionsTemplate, builtInRenderers, componentGroupDeclarationsTemplate, componentNames, componentNamesTemplate, createCwaBuild, cwaConfigTemplate, extensionAreasTemplate, extensionMenuTemplate, loginPathTemplate, optionsTemplate, pageDataTemplate, renderOptionsTemplate, serverOptionsTemplate, styleClasses, stylesTemplate, themeTemplate } from './build/cwa-build'
import type { CwaBuild, CwaBuildReaders } from './build/cwa-build'
import { SITEMAP_CACHE_DEFAULTS } from './runtime/build-shared/sitemap-cache-defaults'
import type { CwaModuleOptions, CwaPageDataMeta } from './runtime/types'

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

const CWA_PAGE_ROUTE_KEY = 'cwa-page'

function createDefaultCwaPages(
  pages: NuxtPage[],
  pageComponentFilePath: string,
  maxDepth: number,
  layout: string,
) {
  const segments: string[] = []
  for (let depth = 0; depth <= maxDepth; depth++) {
    if (depth > 0) {
      segments.push(`:cwaPage${depth}`)
    }
    pages.push({
      name: `cwaPage${depth}`,
      path: `/${segments.join('/')}`,
      file: pageComponentFilePath,
      meta: {
        cwa: {
          fetch: true,
        },
        layout,
        key: CWA_PAGE_ROUTE_KEY,
      },
    })
  }
}

export const NAME = '@cwa/nuxt' as const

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

    const loginPath = resolveLoginPath(options.auth?.loginPath)

    extendRouteRules('/_cwa/**', { ssr: false, robots: false })
    const rootLayoutName = options.layoutName || 'cwa-root-layout'
    extendRouteRules('/**', { appLayout: rootLayoutName })
    extendRouteRules(loginPath, { appMiddleware: { 'cwa-login': true } })

    const runtimeDir = resolve('./runtime')
    nuxt.options.build.transpile.push(runtimeDir)

    logger.info(`Configuring auto-imports for CWA composables...`)
    addImportsDir(resolve('./runtime/composables/public'))
    addImports({ name: 'useCwaAdminItem', from: resolve('./layer/_composables/useCwaAdminItem') })
    for (const [name, file] of [['CwaAdminListRow', 'ListRow'], ['CwaAdminListCell', 'ListCell'], ['CwaAdminResourceId', 'ResourceIdDetail']]) {
      addComponent({ name: name!, filePath: resolve(`./runtime/templates/components/core/admin/${file}.vue`) })
    }

    logger.info(`Configuring CWA default pages and components...`)
    const vueTemplatesDir = resolve('./runtime/templates')

    extendPages((pages: NuxtPage[]) => {
      moveLoginPage(pages, loginPath, resolve('./layer/pages/login.vue'))
      const pageComponent = resolve(vueTemplatesDir, 'cwa-page.vue')
      createDefaultCwaPages(pages, pageComponent, options.pagesDepth || 4, rootLayoutName)
    })

    const extensions: CwaExtension[] = []
    addRouteMiddleware({ name: 'cwa-extension-area', path: resolve('./runtime/middleware/extension-area-middleware') })
    extendPages((pages: NuxtPage[]) => {
      addExtensionAdminPages(pages, extensions, resolve(vueTemplatesDir, 'extension-area.vue'), { types: resolve(vueTemplatesDir, 'extension-page-data-types.vue'), list: resolve(vueTemplatesDir, 'extension-page-data-list.vue'), item: resolve(vueTemplatesDir, 'extension-page-data-item.vue') })
    })

    nuxt.hook('pages:routerOptions', ({ files }) => {
      files.splice(1, 0, { path: resolve('./runtime/router/router.options') })
    })

    const cwaVueComponentsDir = join(vueTemplatesDir, 'components')

    const adminSourceDirs = [
      join(cwaVueComponentsDir, 'main', 'admin'),
      join(cwaVueComponentsDir, 'core', 'admin'),
    ].map(dir => `${path.relative(nuxt.options.srcDir, dir)}/`)
    const isAdminSource = (id: string) => adminSourceDirs.some(dir => id.startsWith(dir))
    nuxt.hook('build:manifest', (manifest) => {
      for (const chunk of Object.values(manifest)) {
        if (chunk.src && isAdminSource(chunk.src)) {
          continue
        }
        chunk.dynamicImports = chunk.dynamicImports?.filter(id => !isAdminSource(id))
      }
    })

    logger.info(`Registering user components for CWA...`)
    const cwaAppDir = join(appDir, 'cwa')
    const userComponentsPath = join(cwaAppDir, 'components')
    nuxt.options.alias['#cwaComponents'] = userComponentsPath

    const layers = resolveCwaLayers(getLayerDirectories(nuxt), resolve('./layer'))
    const layerFiles = new Map<string, CwaFile>()

    function isFile(filePath: string) {
      try {
        return statSync(filePath).isFile()
      }
      catch {
        return false
      }
    }

    function isDirectory(dirPath: string) {
      try {
        return statSync(dirPath).isDirectory()
      }
      catch {
        return false
      }
    }

    const warn = (message: string) => logger.warn(`${NAME}: ${message}`)
    const reportedWarnings = new Set<string>()
    const warnOnce = (message: string) => {
      if (!reportedWarnings.has(message)) {
        reportedWarnings.add(message)
        warn(message)
      }
    }

    let lucideIcons: LucideIconSet | undefined
    const readers: CwaBuildReaders = {
      readFile: (filePath) => {
        try {
          return readFileSync(filePath, 'utf8')
        }
        catch {
          return undefined
        }
      },
      isFile,
      readDirectory: (dirPath) => {
        try {
          return readdirSync(dirPath, { withFileTypes: true })
        }
        catch {
          return []
        }
      },
      lucideIcons: () => lucideIcons ??= JSON.parse(readFileSync(createRequire(import.meta.url).resolve('@iconify-json/lucide/icons.json'), 'utf8')) as LucideIconSet,
      layerFiles: () => [...layerFiles.values()],
      resolveAlias: source => resolveAlias(source, nuxt.options.alias),
      resolvePackage: (source, importer) => {
        try {
          return resolveModule(source, { url: pathToFileURL(importer) })
        }
        catch {
          return undefined
        }
      },
    }

    let templateCycle: CwaBuild | undefined
    const cwaBuild = () => templateCycle ??= createCwaBuild({
      readers,
      appCwaDir: cwaAppDir,
      srcDir: nuxt.options.srcDir,
      rootDir: nuxt.options.rootDir,
      layers,
      themeRoots: getLayerDirectories(nuxt).map(({ root }) => root),
      extensions,
      componentGroupFile: resolve('./runtime/templates/components/main/ComponentGroup.vue'),
      pageDataImports: resolve('./runtime/composables/public/define-cwa-page-data'),
      warn,
      warnOnce,
    })
    nuxt.hook('app:templates', () => {
      templateCycle = undefined
    })

    const layerTemplatePaths = new Set<string>()
    function resolvedConfig(components: Component[]) {
      const config = cwaBuild().config(components)
      config.layerTemplatePaths.forEach(filePath => layerTemplatePaths.add(filePath))
      return config
    }

    function builtInAdminPaths() {
      return ['connect', ...new Set(readdirSync(resolve('./layer/pages/_cwa/index')).filter(name => !name.includes('.spec.')).map(name => name.replace(/\.vue$/, '')))]
    }

    async function collectExtensions() {
      await nuxt.callHook('cwa:extend', (extension) => {
        extensions.push(extension)
      })
      cwaBuild().checkExtensions(builtInAdminPaths())
      extensionRouteRules((nuxt.options.routeRules ??= {}) as Record<string, Record<string, unknown>>, extensions)
    }

    const reportedConfigCallSites = new Set<string>()
    addVitePlugin({
      name: 'cwa:define-cwa-config-call-sites',
      enforce: 'pre',
      transform(code: string, id: string) {
        const filePath = id.split('?')[0]!
        if (id.startsWith('\0') || filePath.includes('/node_modules/') || !/\bdefineCwaConfig\s*\(/.test(code)) {
          return
        }
        if (layerTemplatePaths.has(filePath) || reportedConfigCallSites.has(filePath)) {
          return
        }
        const message = cwaBuild().configCallSiteWarning(filePath)
        if (message) {
          reportedConfigCallSites.add(filePath)
          warn(message)
        }
      },
    })

    function resolveSessionEndCaches(): string[] {
      if (!hasNuxtModule('@vite-pwa/nuxt', nuxt)) {
        return []
      }
      if ((nuxt.options as { pwa?: { disable?: boolean } }).pwa?.disable) {
        return []
      }
      return options.auth?.clearCachesOnSessionEnd ?? ['cwa-api']
    }

    let pageDataConfig: Record<string, CwaPageDataMeta> = {}
    async function readPageDataConfig() {
      try {
        pageDataConfig = await cwaBuild().pageDataConfig()
      }
      catch (error) {
        if (!nuxt.options.dev) {
          throw error
        }
        logger.error(`${NAME}: ${error instanceof Error ? error.message : error}`)
      }
      return pageDataConfig
    }

    function hasStaticRouteRules(): boolean {
      const routeRules = { ...nuxt.options.routeRules, ...nuxt.options.nitro?.routeRules }
      return Object.values(routeRules).some(rule => !!(rule?.isr || rule?.swr || rule?.prerender))
    }

    nuxt.hook('modules:done', async () => {
      await collectExtensions()
      const appRouteRules = defu({}, nuxt.options.nitro?.routeRules, nuxt.options.routeRules) as Record<string, Record<string, unknown>>
      for (const routeRules of [nuxt.options.routeRules ??= {}, (nuxt.options.nitro ??= {}).routeRules ??= {}]) {
        frameAncestorRouteRules(routeRules as Record<string, Record<string, unknown>>, appRouteRules, framedPaths(loginPath))
      }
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

      addTemplate({
        filename: 'cwa-theme.css',
        write: true,
        getContents: () => themeTemplate(cwaBuild().themeFiles()),
      })

      addTemplate({
        filename: 'cwa-component-names.ts',
        write: true,
        getContents: ({ app }) => componentNamesTemplate(componentNames(resolvedConfig(app.components))),
      })
      addTemplate({
        filename: 'cwa-login-path.ts',
        write: true,
        getContents: () => loginPathTemplate(loginPath),
      })
      addTemplate({
        filename: 'cwa-extension-menu.ts',
        write: true,
        getContents: () => extensionMenuTemplate(cwaBuild().adminShellRoles()),
      })
      addTemplate({
        filename: 'cwa-admin-options.ts',
        write: true,
        getContents: () => adminOptionsTemplate({ topBarDefault, startInEditMode }),
      })
      addTemplate({
        filename: 'cwa-extension-areas.ts',
        write: true,
        getContents: () => extensionAreasTemplate(cwaBuild().extensionAreas()),
      })
      addTemplate({
        filename: 'cwa-extension-page-data.ts',
        write: true,
        getContents: () => extensionPageDataTemplate(extensions),
      })

      addImports([
        { name: 'CwaComponentNames', from: '#build/cwa-component-names' },
        { name: 'CwaComponentName', from: '#build/cwa-component-names', type: true },
        { name: 'CwaComponentUis', from: '#build/cwa-component-names' },
        { name: 'CwaComponentStyles', from: '#build/cwa-component-names' },
      ])

      addTemplate({
        filename: 'cwa-component-group-declarations.ts',
        write: true,
        getContents: ({ app }) => componentGroupDeclarationsTemplate(cwaBuild().componentGroupDeclarations(app.components)),
      })

      addTemplate({
        filename: 'cwa-admin-resources.ts',
        write: true,
        getContents: ({ app }) => cwaBuild().adminResourcesTemplate(resolvedConfig(app.components)),
      })

      addTypeTemplate({
        filename: 'types/cwa-lucide-icons.d.ts',
        write: true,
        getContents: () => lucideNamesTypeTemplate(readers.lucideIcons()),
      }, { nuxt: true, node: true })

      addTemplate({
        filename: 'cwa-config.ts',
        write: true,
        getContents: ({ app }) => cwaConfigTemplate(resolvedConfig(app.components)),
      })

      addTemplate({
        filename: 'cwa-page-data.ts',
        write: true,
        getContents: async () => pageDataTemplate(await readPageDataConfig()),
      })

      addTemplate({
        filename: 'cwa-styles.ts',
        write: true,
        getContents: ({ app }) => stylesTemplate(styleClasses(resolvedConfig(app.components))),
      })

      addTemplate({
        filename: 'cwa-options.ts',
        getContents: () => optionsTemplate(cwaRuntimeOptions(options, { staticRender, pageCacheEnabled, clearCachesOnSessionEnd: sessionEndCaches }), { version, name }),
      })

      const ogImageInstalled = hasNuxtModule('nuxt-og-image', nuxt)
      nuxt.options.alias['#cwa-page-og-image'] = resolve(ogImageInstalled ? './runtime/composables/page-og-image' : './runtime/stubs/page-og-image')
      if (ogImageInstalled) {
        addTypeTemplate({
          filename: 'types/cwa-og-image.d.ts',
          write: true,
          getContents: () => /* ts */`import type CwaDefaultSatori from '${resolve('./layer/components/og-image/CwaDefault.satori.vue')}'
declare module '#og-image/components' {
  interface OgImageComponents {
    CwaDefault: typeof CwaDefaultSatori
    'CwaDefault.satori': typeof CwaDefaultSatori
    CwaDefaultSatori: typeof CwaDefaultSatori
  }
}`,
        })
      }

      addTypeTemplate({
        filename: 'types/cwa.d.ts',
        write: true,
        getContents: () => /* ts */`interface CwaRouteMeta {
  admin?: boolean
  layout?: string
  fetch?: true | {
    iri: string
    manifestPath?: string
  }
}
export * from 'vue-router'
declare module 'vue-router' {
  interface RouteMeta {
    cwa?: CwaRouteMeta
    cwaAdminRole?: string | string[]
  }
}
declare module '#app' {
  interface RuntimeNuxtHooks {
    'cwa:auth:signed-in': (payload: { user: import('#cwa/storage/stores/auth/state').CwaUser, method: import('#cwa/api/auth/auth').CwaSignInMethod }) => void | Promise<void>
    'cwa:auth:signed-out': () => void | Promise<void>
  }
}`,
      })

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

    const reportedOverrides = new Set<string>()
    nuxt.hook('components:extend', (components) => {
      for (const override of cwaBuild().extensionOverrides(components)) {
        if (!reportedOverrides.has(override)) {
          reportedOverrides.add(override)
          logger.info(`${NAME}: ${override}`)
        }
      }
      components.push(...builtInRenderers(components, filePath => resolve(filePath)))
    })

    nuxt.hook('components:dirs', (dirs) => {
      logger.info(`Configuring component directories for ${NAME} module...`)
      dirs.unshift({
        path: join(cwaVueComponentsDir, 'main'),
        prefix: 'Cwa',
        extensions: ['vue'],
        ignore: ['**/_*/*', '**/*.spec.{cts,mts,ts}'],
      })
      dirs.unshift({
        path: join(cwaVueComponentsDir, 'ui'),
        prefix: 'CwaUi',
        extensions: ['vue'],
        ignore: ['**/*.spec.{cts,mts,ts}'],
      })

      // todo: https://github.com/nuxt/nuxt/issues/14036#issuecomment-2110180751
      // todo: components do not need to be global and can be imported using import.meta.glob("~/components/modal/*.vue"); to reduce bundle size
      const cwaDirs = (root: string, options: Partial<ComponentsDir> = {}): ComponentsDir[] => [
        { path: join(root, 'components'), prefix: 'CwaComponent', global: true, ...options, ignore: ['**/*.spec.{cts,mts,ts}'] },
        { path: join(root, 'pages'), prefix: 'CwaPage', global: true, ...options, ignore: ['**/admin/*', '**/*.spec.{cts,mts,ts}'] },
        { path: join(root, 'layouts'), prefix: 'CwaLayout', global: true, ...options, ignore: ['**/*.spec.{cts,mts,ts}'] },
      ].filter(({ path }) => isDirectory(path))

      dirs.unshift(...cwaDirs(cwaAppDir))
      dirs.push(...layers.flatMap(({ cwa }, index) => cwaDirs(cwa, {
        priority: layerPriority(index, layers.length),
        extendComponent: ({ pascalName, filePath }) => {
          layerFiles.set(filePath, { pascalName, filePath })
        },
      })))
      dirs.push(...extensions.flatMap(({ dir }) => dir ? cwaDirs(dir, { priority: 0 }) : []))
    })

    const ANY_FILE_EVENT = ['add', 'change', 'unlink']
    const isUnder = (dir: string, file: string) => file.startsWith(dir + '/')
    const inCwaComponents = (file: string) => cwaBuild().cwaRoots().some(root => isUnder(join(root, 'components'), file))
    const templatesWatching: { events: string[], matches: (file: string) => boolean, filenames: string[] }[] = [
      { events: ['add', 'unlink'], matches: file => inCwaComponents(file) || cwaBuild().cwaRoots().some(root => join(root, 'components') === file), filenames: ['cwa-component-names.ts', 'cwa-admin-resources.ts'] },
      { events: ['change'], matches: file => file.endsWith('.svg') && inCwaComponents(file), filenames: ['cwa-admin-resources.ts'] },
      { events: ANY_FILE_EVENT, matches: file => isPageDataFile(file, cwaBuild().cwaRoots()), filenames: ['cwa-page-data.ts'] },
      { events: ANY_FILE_EVENT, matches: file => file.endsWith('.vue'), filenames: ['cwa-component-group-declarations.ts'] },
      { events: ANY_FILE_EVENT, matches: file => file.endsWith('.vue') && cwaBuild().cwaRoots().some(root => isUnder(root, file)), filenames: ['cwa-config.ts', 'cwa-styles.ts', 'cwa-admin-resources.ts', 'cwa-component-names.ts'] },
    ]
    nuxt.hook('builder:watch', async (event, relativePath) => {
      const file = resolve(appDir, relativePath)
      const filenames = new Set(templatesWatching
        .filter(({ events, matches }) => events.includes(event) && matches(file))
        .flatMap(({ filenames }) => filenames))
      if (filenames.size) {
        if (event !== 'change') {
          logger.info(`Updating ${[...filenames].join(', ')} for ${NAME} module...`)
        }
        await updateTemplates({
          filter: template => filenames.has(template.filename),
        })
      }
    })

    nuxt.hook('vite:extendConfig', (config: Readonly<ViteConfig>) => {
      logger.info(`Extending Vite optimizeDeps config for ${NAME} module dependencies...`)
      // @ts-expect-error optimizeDeps is readonly but it can also be undefined. The config reading in is Readonly which is why... not sure how else to extend
      config.optimizeDeps = config.optimizeDeps || {}
      config.optimizeDeps.include = config.optimizeDeps.include || []
      config.optimizeDeps.exclude = config.optimizeDeps.exclude || []

      const optimizeDepPackages = ['slugify', 'dayjs', 'cookie', 'set-cookie-parser']

      for (const opPkg of optimizeDepPackages) {
        const pkgIndex = config.optimizeDeps.exclude.indexOf(opPkg)
        if (pkgIndex > -1) {
          config.optimizeDeps.exclude.splice(pkgIndex, 1)
        }

        if (!config.optimizeDeps.include.includes(opPkg)) {
          config.optimizeDeps.include.push(opPkg)
        }
      }
    })

    logger.success(`Added ${NAME} module successfully.`)
  },
})
