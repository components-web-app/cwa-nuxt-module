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
import { unknownTopBarIds } from './runtime/build-shared/admin-areas'
import { scanComponentGroupDeclarations } from './build/component-group-declarations'
import { scanCwaConfigDeclarations } from './build/cwa-config-declarations'
import type { CwaConfigDeclarations } from './build/cwa-config-declarations'
import { createSfcReader } from './build/sfc-source'
import type { ReadSfc } from './build/sfc-source'
import { cwaFileKind, indexCwaFiles, layerOf, layerPriority, locateCwaFile, mergeCwaConfigDeclarations, normaliseFolderName, resolveCwaLayers, resolveLayerAlias } from './build/cwa-layers'
import type { CwaFile, CwaFileIndex } from './build/cwa-layers'
import { adminResourcesTemplate, lucideIconSvg, lucideNamesTypeTemplate } from './build/admin-resources'
import type { LucideIconSet } from './build/admin-resources'
import { isPageDataFile, loadPageDataConfig, pageDataClassNames } from './build/page-data-config'
import { addExtensionAdminPages, adminShellRoles, checkExtensions, extensionAdminRoles, extensionAreas, extensionOverrides, extensionPageDataTemplate, extensionRouteRules } from './build/extensions'
import type { CwaExtension, ExtensionNames } from './build/extensions'
import { moveLoginPage, resolveLoginPath } from './build/login-path'
import { frameAncestorRouteRules, framedPaths } from './build/frame-ancestors'
import { cwaRuntimeOptions } from './build/runtime-options'
import { SITEMAP_CACHE_DEFAULTS } from './runtime/build-shared/sitemap-cache-defaults'
import type { CwaComponentAdminConfig, CwaModuleOptions, CwaPageDataMeta, CwaResourcesConfig, CwaResourcesMeta, CwaStyleClasses, CwaStyles, CwaUiVariantConfig, GlobalComponentNames } from './runtime/types'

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

const BUILT_IN_RESOURCES_CONFIG: CwaResourcesConfig = {
  ComponentPosition: {
    name: 'Position',
    description: 'Dynamic components can be used on dynamic pages to specify what component should be displayed from a data page in any given location.\n\nYou must select the reference from the data page to load into this position below.',
    instantAdd: true,
  },
  ComponentGroup: {
    name: 'Group',
  },
  Form: {
    name: 'Form',
    description: 'A form from the API, shown as a list of its text fields unless a UI variant lays it out.',
  },
}

const BUILT_IN_RENDERERS = {
  Form: './runtime/templates/components/resources/Form/Form.vue',
} as const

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

    // common alias due to releasing different package names
    nuxt.options.alias['#cwa'] = resolve('./runtime')
    nuxt.options.alias['#cwa-layer'] = resolve('./layer')
    const appDir = resolve(`${nuxt.options.dir.app}`)

    const loginPath = resolveLoginPath(options.auth?.loginPath)

    // do not server-side render internal routes. Use with client-side auth values
    extendRouteRules('/_cwa/**', { ssr: false, robots: false })
    const rootLayoutName = options.layoutName || 'cwa-root-layout'
    extendRouteRules('/**', { appLayout: rootLayoutName })
    extendRouteRules(loginPath, { appMiddleware: { 'cwa-login': true } })

    // transpile runtime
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
    const siteRoots = [cwaAppDir, ...layers.map(({ cwa }) => cwa)]
    const layerFiles = new Map<string, CwaFile>()

    function extensionRoots() {
      return extensions.flatMap(extension => extension.dir ? [extension.dir] : [])
    }

    function cwaRoots() {
      return [...siteRoots, ...extensionRoots()]
    }

    function indexComponents(components: Component[]) {
      return indexCwaFiles({
        registered: components,
        layerFiles: [...layerFiles.values()].filter(({ filePath }) => isFile(filePath)),
        siteRoots,
        extensionRoots: extensionRoots(),
      })
    }

    function isTemplateKind(kind: ReturnType<typeof cwaFileKind>) {
      return !!kind && kind !== 'tab'
    }

    function primaryComponents(index: CwaFileIndex<Component>) {
      return index.components.filter(component => index.kindOf(component) === 'component')
    }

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

    function readDirectory(dirPath: string) {
      try {
        return readdirSync(dirPath, { withFileTypes: true })
      }
      catch {
        return []
      }
    }

    function readCwaNames(root: string): ExtensionNames {
      const entries = (dir: string) => readDirectory(join(root, dir))
      const vueFiles = (dir: string) => entries(dir).filter(entry => entry.isFile() && entry.name.endsWith('.vue')).map(entry => entry.name.slice(0, -4))
      return {
        'components': entries('components').filter(entry => entry.isDirectory() && readComponentFile(join(root, 'components', entry.name, `${entry.name}.vue`)) !== undefined).map(entry => entry.name),
        'layouts': vueFiles('layouts'),
        'pages': vueFiles('pages'),
        'page-data': pageDataClassNames(root),
      }
    }

    function extensionNames({ dir }: CwaExtension): ExtensionNames {
      return dir ? readCwaNames(dir) : { 'components': [], 'layouts': [], 'pages': [], 'page-data': [] }
    }

    function builtInAdminPaths() {
      return ['connect', ...new Set(readdirSync(resolve('./layer/pages/_cwa/index')).filter(name => !name.includes('.spec.')).map(name => name.replace(/\.vue$/, '')))]
    }

    async function collectExtensions() {
      await nuxt.callHook('cwa:extend', (extension) => {
        extensions.push(extension)
      })
      checkExtensions({ extensions, namesOf: extensionNames, builtInAdminPaths: builtInAdminPaths() })
      extensionRouteRules((nuxt.options.routeRules ??= {}) as Record<string, Record<string, unknown>>, extensions)
    }

    function resolveComponentImport(source: string, importer: string) {
      const aliased = resolveAlias(resolveLayerAlias(source, layerOf(importer, layers)), nuxt.options.alias)
      if (path.isAbsolute(aliased)) {
        return aliased
      }
      if (aliased.startsWith('.')) {
        return path.resolve(path.dirname(importer), aliased)
      }
      if (aliased.endsWith('.vue')) {
        try {
          return resolveModule(aliased, { url: pathToFileURL(importer) })
        }
        catch {
          return undefined
        }
      }
    }

    function readSource(filePath: string) {
      try {
        return readFileSync(filePath, 'utf8')
      }
      catch {
        return undefined
      }
    }

    let templateCycle: { readSfc: ReadSfc, cwaConfig?: { components: Component[], resolved: ReturnType<typeof resolveCwaConfig> } }
    function startTemplateCycle() {
      templateCycle = { readSfc: createSfcReader(readSource) }
    }
    startTemplateCycle()
    nuxt.hook('app:templates', startTemplateCycle)

    function toResourceType(component: Component) {
      return component.pascalName.replace(/^CwaComponent/, '')
    }

    function uiShortName(resourceType: string, ui: string) {
      const prefix = `CwaComponent${resourceType}Ui`
      return ui.startsWith(prefix) ? ui.slice(prefix.length) : ui
    }

    const reportedConfigUncheckable = new Set<string>()
    function warnConfigOnce(key: string, message: string) {
      if (reportedConfigUncheckable.has(key)) {
        return
      }
      reportedConfigUncheckable.add(key)
      logger.warn(message)
    }

    const layerTemplatePaths = new Set<string>()
    function scanCwaConfigByLayer(components: Component[], index: CwaFileIndex<Component>): CwaConfigDeclarations[] {
      const templates = components.filter(component => isTemplateKind(index.kindOf(component)))
      const siteFiles = [...new Set(templates.map(({ pascalName }) => pascalName))].flatMap(index.filesOf)
      return siteRoots.map((root, level) => {
        const inLayer = ({ filePath }: CwaFile) => locateCwaFile(filePath, siteRoots)?.root === root
        const files = level ? siteFiles.filter(inLayer) : templates.filter(template => inLayer(template) || !locateCwaFile(template.filePath, siteRoots))
        level && files.forEach(({ filePath }) => layerTemplatePaths.add(filePath))
        return scanCwaConfigDeclarations({
          templates: files,
          isUi: file => index.kindOf(file) === 'ui',
          readSfc: templateCycle.readSfc,
          onUncheckable: (filePath, reason) => {
            warnConfigOnce(`${filePath}\0${reason}`, `${NAME}: the defineCwaConfig in ${filePath} is ignored, because it ${reason}. Pass a single object literal.`)
          },
          onIgnoredKeys: (filePath, keys) => {
            warnConfigOnce(`${filePath}\0keys\0${keys.join(',')}`, `${NAME}: ${keys.join(', ')} in the defineCwaConfig in ${filePath} ${keys.length > 1 ? 'are' : 'is'} ignored, because this kind of file cannot declare ${keys.length > 1 ? 'them' : 'it'}. A component may declare name, description, instantAdd, defaultData, styles, allowMultiple, icon, group and image; a UI variant name, styles and allowMultiple; a layout or page name and styles.`)
          },
        })
      })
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
        if (isTemplateKind(cwaFileKind(filePath, cwaRoots())) || layerTemplatePaths.has(filePath) || reportedConfigCallSites.has(filePath)) {
          return
        }
        reportedConfigCallSites.add(filePath)
        const root = extensionRoots().find(dir => filePath.startsWith(`${dir}/`)) ?? layerOf(filePath, layers)?.cwa
        const cwa = root ? path.relative(nuxt.options.rootDir, root) : 'app/cwa'
        logger.warn(`${NAME}: the defineCwaConfig in ${filePath} has no effect, because the module only reads it in ${cwa}/components/<Type>/<Type>.vue, ${cwa}/components/<Type>/ui/*.vue, ${cwa}/layouts/*.vue and ${cwa}/pages/*.vue.`)
      },
    })

    function cwaConfig(components: Component[]) {
      if (templateCycle.cwaConfig?.components !== components) {
        templateCycle.cwaConfig = { components, resolved: resolveCwaConfig(components) }
      }
      return templateCycle.cwaConfig.resolved
    }

    function resolveCwaConfig(components: Component[]) {
      const index = indexComponents(components)
      const declarationsByLayer = scanCwaConfigByLayer(components, index)
      const declarations = mergeCwaConfigDeclarations(declarationsByLayer)
      const resourcesConfig: CwaResourcesConfig = { ...BUILT_IN_RESOURCES_CONFIG }
      const uiConfig: Record<string, CwaUiVariantConfig> = {}

      const resourceTypes = primaryComponents(index).map(component => ({ resourceType: toResourceType(component), declared: true }))
      for (const resourceType of Object.keys(BUILT_IN_RENDERERS)) {
        if (!resourceTypes.some(type => type.resourceType === resourceType)) {
          resourceTypes.push({ resourceType, declared: false })
        }
      }
      for (const { resourceType, declared } of resourceTypes) {
        const managerTabs = index.partsOf(resourceType, 'tab')
          .filter(({ global }) => global)
          .map(({ pascalName }) => pascalName as GlobalComponentNames)

        const ui = index.partsOf(resourceType, 'ui')
          .filter(({ global }) => global)
          .filter(({ filePath, pascalName }) => {
            if (uiShortName(resourceType, pascalName).toLowerCase() !== 'default') {
              return true
            }
            warnConfigOnce(`${filePath}\0default`, `${NAME}: ${filePath} is not one of ${resourceType}'s UIs, because default is the name of the component itself (${resourceType}/${resourceType}.vue) in allowedComponents. Rename the file.`)
            return false
          })
          .map(({ pascalName }) => pascalName as GlobalComponentNames)

        const primary = declared ? declarations.components[resourceType] ?? {} : {}
        resourcesConfig[resourceType] = declared
          ? { name: resourceType.replace(/(?!^)([A-Z])/g, ' $1'), managerTabs, ui, ...primary }
          : { ...BUILT_IN_RESOURCES_CONFIG[resourceType], managerTabs, ui }
        for (const name of ui) {
          const own = declarations.ui[name] ?? {}
          uiConfig[name] = own.styles
            ? own
            : { ...own, allowMultiple: own.allowMultiple ?? primary.allowMultiple, styles: primary.styles }
        }
      }
      return {
        index,
        declarationsByLayer,
        resourcesConfig,
        uiConfig,
        layoutsConfig: declarations.layouts,
        pagesConfig: declarations.pages,
      }
    }

    function resolveStyleClasses(components: Component[]): CwaStyleClasses {
      const { resourcesConfig, uiConfig, layoutsConfig, pagesConfig } = cwaConfig(components)
      const byComponent: [string, CwaStyles | undefined][] = [
        ...Object.entries(resourcesConfig).map(([type, config]): [string, CwaStyles | undefined] => [`CwaComponent${type}`, config.styles]),
        ...Object.entries(uiConfig).map(([name, config]): [string, CwaStyles | undefined] => [name, config.styles]),
        ...Object.entries(layoutsConfig).map(([name, config]): [string, CwaStyles | undefined] => [`CwaLayout${name}`, config.styles]),
        ...Object.entries(pagesConfig).map(([name, config]): [string, CwaStyles | undefined] => [`CwaPage${name}`, config.styles]),
      ]
      return Object.fromEntries(byComponent
        .filter(([, styles]) => styles && Object.keys(styles).length)
        .map(([name, styles]) => [name, Object.fromEntries(Object.entries(styles!).map(([key, style]) => [key, style.classes]))]))
    }

    const ADMIN_RESOURCE_KEYS = ['description', 'icon', 'group', 'image'] as const

    function withoutAdminResourceKeys(resources: CwaResourcesConfig): CwaResourcesMeta {
      return Object.fromEntries(Object.entries(resources).map(([name, meta]) => {
        const { description: _description, icon: _icon, group: _group, image: _image, ...rest } = meta
        return [name, rest]
      }))
    }

    function readComponentFile(file: string): string | undefined {
      try {
        return statSync(file).isFile() ? readFileSync(file, 'utf8') : undefined
      }
      catch {
        return undefined
      }
    }

    function componentFolders(component: Component, index: CwaFileIndex<Component>): (string | undefined)[] {
      const files = index.filesOf(component.pascalName)
      if (!locateCwaFile(component.filePath, siteRoots)) {
        return [path.dirname(component.filePath)]
      }
      const names = new Set(files.map(({ filePath }) => normaliseFolderName(path.basename(path.dirname(filePath)))))
      return siteRoots.map((root) => {
        const file = files.find(({ filePath }) => locateCwaFile(filePath, siteRoots)?.root === root)
        if (file) {
          return path.dirname(file.filePath)
        }
        const dir = join(root, 'components')
        const name = readDirectory(dir).find(entry => entry.isDirectory() && names.has(normaliseFolderName(entry.name)))?.name
        return name && join(dir, name)
      })
    }

    function resolveAdminResources(components: Component[]) {
      const { index, declarationsByLayer, resourcesConfig } = cwaConfig(components)
      const resources = Object.fromEntries(Object.entries(resourcesConfig).map(([name, meta]): [string, CwaComponentAdminConfig] => [name, Object.fromEntries(ADMIN_RESOURCE_KEYS.filter(key => meta[key]).map(key => [key, meta[key]]))]))
      const previews: Record<string, string> = {}
      const folders: Record<string, string[]> = {}
      for (const component of primaryComponents(index)) {
        const name = toResourceType(component)
        const byLayer = componentFolders(component, index)
        const highest = (key: 'icon' | 'image', fileName: string) => byLayer
          .map((dir, level) => ({ level, declared: declarationsByLayer[level]!.components[name]?.[key], file: dir && isFile(join(dir, fileName)) ? join(dir, fileName) : undefined }))
          .find(({ declared, file }) => declared || file)
        const icon = highest('icon', 'icon.svg')
        const image = highest('image', 'preview.webp')
        folders[name] = byLayer.filter(dir => dir !== undefined)
        const declaredImage = image?.declared as string | undefined
        const layerImage = declaredImage && resolveLayerAlias(declaredImage, layers[image!.level - 1])
        const isLayerFile = layerImage !== declaredImage
        resources[name] = {
          ...resources[name],
          icon: icon?.declared as CwaComponentAdminConfig['icon'],
          image: isLayerFile ? undefined : declaredImage,
        }
        const preview = isLayerFile ? layerImage : image?.file
        if (preview) {
          previews[name] = preview
        }
      }
      return { resources, previews, folders }
    }

    function readFromFolders(file: string, folders: string[][]) {
      const candidates = folders.find(([highest]) => !path.relative(highest!, file).startsWith('..'))
      return candidates?.map(dir => readComponentFile(join(dir, path.relative(candidates[0]!, file)))).find(source => source !== undefined)
    }

    let lucideIcons: LucideIconSet | undefined
    function readLucideIcons(): LucideIconSet {
      lucideIcons ??= JSON.parse(readFileSync(createRequire(import.meta.url).resolve('@iconify-json/lucide/icons.json'), 'utf8')) as LucideIconSet
      return lucideIcons
    }

    function resolveSessionEndCaches(): string[] {
      if (!hasNuxtModule('@vite-pwa/nuxt', nuxt)) {
        return []
      }
      if ((nuxt.options as { pwa?: { disable?: boolean } }).pwa?.disable) {
        return []
      }
      return options.auth?.clearCachesOnSessionEnd ?? ['cwa-api']
    }

    function resolveTopBarDefault(topBar: unknown) {
      if (topBar === undefined) {
        return undefined
      }
      if (!Array.isArray(topBar) || !topBar.every(id => typeof id === 'string')) {
        logger.warn(`${NAME}: cwa.admin.topBar must be a list of top bar ids, so it is ignored and the built-in default applies.`)
        return undefined
      }
      const unknown = unknownTopBarIds(topBar, extensionAreas(extensions, icon => lucideIconSvg(readLucideIcons(), icon)))
      if (unknown.length) {
        logger.warn(`${NAME}: cwa.admin.topBar names ${unknown.map(id => JSON.stringify(id)).join(', ')}, which ${unknown.length === 1 ? 'is not a quick link' : 'are not quick links'}: quick links are the built-in areas and extensions with an icon and admin pages.`)
      }
      return topBar as string[]
    }

    function layerAlias(app: string, root: string) {
      return { '~': app, '@': app, '~~': root, '@@': root }
    }

    let pageDataConfig: Record<string, CwaPageDataMeta> = {}
    async function readPageDataConfig() {
      try {
        pageDataConfig = await loadPageDataConfig({
          layers: [
            { root: cwaAppDir, alias: layerAlias(nuxt.options.srcDir, nuxt.options.rootDir) },
            ...layers.map(({ cwa, app, root }) => ({ root: cwa, alias: layerAlias(app, root) })),
          ],
          extensionRoots: extensionRoots(),
          extensionTabs: extensions.flatMap(({ pageDataTabs }) => pageDataTabs?.map(({ key }) => key) ?? []),
          imports: resolve('./runtime/composables/public/define-cwa-page-data'),
          iconSvg: icon => lucideIconSvg(readLucideIcons(), icon),
          warn: message => warnConfigOnce(message, `${NAME}: ${message}`),
        })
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
      const topBarDefault = resolveTopBarDefault(options.admin?.topBar)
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
        getContents: () => getLayerDirectories(nuxt)
          .map(({ root }) => join(root, 'theme.css'))
          .filter(isFile)
          .reverse()
          .map(file => `@import ${JSON.stringify(file)};\n`)
          .join(''),
      })

      addTemplate({
        filename: 'cwa-component-names.ts',
        write: true,
        getContents: ({ app }) => {
          const { index, resourcesConfig, uiConfig } = cwaConfig(app.components)
          const names = [...primaryComponents(index).map(toResourceType), ...Object.keys(BUILT_IN_RENDERERS)]
          const constant = JSON.stringify(Object.fromEntries(names.map(name => [name, name])), undefined, 2)
          const uiOf = (name: string) => (resourcesConfig[name]?.ui ?? []) as string[]
          const constants = (valuesOf: (name: string) => string[]) => JSON.stringify(Object.fromEntries(names.map(name => [name, Object.fromEntries(valuesOf(name).map(value => [value, value]))])), undefined, 2)
          const uis = constants(name => ['default', ...uiOf(name).map(ui => uiShortName(name, ui))])
          const styles = constants(name => [resourcesConfig[name]?.styles, ...uiOf(name).map(ui => uiConfig[ui]?.styles)].flatMap(styles => Object.keys(styles ?? {})))
          return `export const CwaComponentNames = ${constant} as const
export type CwaComponentName = typeof CwaComponentNames[keyof typeof CwaComponentNames]
export const CwaComponentUis = ${uis} as const
export type CwaComponentUis = { [Name in CwaComponentName]: typeof CwaComponentUis[Name][keyof typeof CwaComponentUis[Name]] }
export const CwaComponentStyles = ${styles} as const
export type CwaComponentStyles = { [Name in CwaComponentName]: typeof CwaComponentStyles[Name][keyof typeof CwaComponentStyles[Name]] }
`
        },
      })
      addTemplate({
        filename: 'cwa-login-path.ts',
        write: true,
        getContents: () => `export const loginPath: string = ${JSON.stringify(loginPath)}\n`,
      })
      addTemplate({
        filename: 'cwa-extension-menu.ts',
        write: true,
        getContents: () => `export const adminShellRoles: string[] = ${JSON.stringify(adminShellRoles(extensions))}
`,
      })
      addTemplate({
        filename: 'cwa-admin-options.ts',
        write: true,
        getContents: () => `export const topBarDefault: string[] | undefined = ${topBarDefault ? JSON.stringify(topBarDefault) : 'undefined'}
export const startInEditMode: boolean = ${startInEditMode}
`,
      })
      addTemplate({
        filename: 'cwa-extension-areas.ts',
        write: true,
        getContents: () => `import type { CwaExtensionArea } from '#cwa/build-shared/extension-areas'
export const extensionAreas: CwaExtensionArea[] = ${JSON.stringify(extensionAreas(extensions, (icon) => {
  const svg = lucideIconSvg(readLucideIcons(), icon)
  if (!svg) {
    logger.warn(`${NAME}: the extension icon "${icon}" is not a lucide icon, so it is left out`)
  }
  return svg
}), undefined, 2)}
export const extensionAdminRoles: { role: string, label: string }[] = ${JSON.stringify(extensionAdminRoles(extensions), undefined, 2)}
`,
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

      const reportedUncheckable = new Set<string>()
      addTemplate({
        filename: 'cwa-component-group-declarations.ts',
        write: true,
        getContents: ({ app }) => {
          const index = indexComponents(app.components)
          const declarations = scanComponentGroupDeclarations({
            templates: app.components.filter(component => isTemplateKind(index.kindOf(component))),
            components: app.components,
            componentGroupFile: resolve('./runtime/templates/components/main/ComponentGroup.vue'),
            readSfc: templateCycle.readSfc,
            resolveImport: resolveComponentImport,
            onUncheckable: (filePath, reason) => {
              const key = `${filePath}\0${reason}`
              if (reportedUncheckable.has(key)) {
                return
              }
              reportedUncheckable.add(key)
              logger.warn(`${NAME}: stranded component group warnings are off for the whole site, because ${filePath} ${reason}, so it could declare any group. Pass a literal reference, or a location the module recognises (the template's iri or publishedIri, the layout IRI, or a literal location-reference).`)
            },
          })
          return `import type { ComponentGroupDeclarations } from '#cwa/admin/components/stranded-component-groups'
export const componentGroupDeclarations: ComponentGroupDeclarations = ${JSON.stringify(declarations, undefined, 2)}
`
        },
      })

      const reportedIcons = new Set<string>()
      addTemplate({
        filename: 'cwa-admin-resources.ts',
        write: true,
        getContents: ({ app }) => {
          const { resources, previews, folders } = resolveAdminResources(app.components)
          return adminResourcesTemplate({
            resources,
            previews,
            componentDirs: Object.fromEntries(Object.entries(folders).map(([name, [highest]]) => [name, highest!])),
            readFile: file => readFromFolders(file, Object.values(folders)),
            lucide: readLucideIcons(),
            warn: (message) => {
              if (!reportedIcons.has(message)) {
                reportedIcons.add(message)
                logger.warn(`${NAME}: ${message}`)
              }
            },
          })
        },
      })

      addTypeTemplate({
        filename: 'types/cwa-lucide-icons.d.ts',
        write: true,
        getContents: () => lucideNamesTypeTemplate(readLucideIcons()),
      }, { nuxt: true, node: true })

      addTemplate({
        filename: 'cwa-config.ts',
        write: true,
        getContents: ({ app }) => {
          const { resourcesConfig, uiConfig, layoutsConfig, pagesConfig } = cwaConfig(app.components)
          return `import type { CwaResourcesMeta, CwaTemplateConfig, CwaUiVariantConfig } from '#cwa/types'
export const resourcesConfig: CwaResourcesMeta = ${JSON.stringify(withoutAdminResourceKeys(resourcesConfig), undefined, 2)}
export const uiConfig: Record<string, CwaUiVariantConfig> = ${JSON.stringify(uiConfig, undefined, 2)}
export const layoutsConfig: Record<string, CwaTemplateConfig> = ${JSON.stringify(layoutsConfig, undefined, 2)}
export const pagesConfig: Record<string, CwaTemplateConfig> = ${JSON.stringify(pagesConfig, undefined, 2)}
`
        },
      })

      addTemplate({
        filename: 'cwa-page-data.ts',
        write: true,
        getContents: async () => `import type { CwaPageDataMeta } from '#cwa/types'
export const pageDataConfig: Record<string, CwaPageDataMeta> = ${JSON.stringify(await readPageDataConfig(), undefined, 2)}
`,
      })

      addTemplate({
        filename: 'cwa-styles.ts',
        write: true,
        getContents: ({ app }) => {
          return `import type { CwaStyleClasses } from '#cwa/types'
export const styleClasses: CwaStyleClasses = ${JSON.stringify(resolveStyleClasses(app.components), undefined, 2)}
`
        },
      })

      addTemplate({
        filename: 'cwa-options.ts',
        getContents: () => {
          return `import type { CwaRuntimeOptions } from '#cwa/types';
export const options:CwaRuntimeOptions = ${JSON.stringify(cwaRuntimeOptions(options, { staticRender, pageCacheEnabled, clearCachesOnSessionEnd: sessionEndCaches }), undefined, 2)}
export const currentModulePackageInfo:{ version: string, name: string } = ${JSON.stringify({ version, name }, undefined, 2)}
`
        },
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
          getContents: () => `import type { CwaModuleOptions } from '#cwa/types'
export const pageCache: CwaModuleOptions['pageCache'] = ${JSON.stringify(options.pageCache ?? {}, undefined, 2)}
`,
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
        getContents: () => `export const options = ${JSON.stringify({ siteConfig: options.siteConfig, loginPath }, undefined, 2)}
`,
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
      for (const override of extensionOverrides({ extensions, namesOf: extensionNames, components, rootDir: nuxt.options.rootDir })) {
        if (!reportedOverrides.has(override)) {
          reportedOverrides.add(override)
          logger.info(`${NAME}: ${override}`)
        }
      }
      for (const [resourceType, filePath] of Object.entries(BUILT_IN_RENDERERS)) {
        const pascalName = `CwaComponent${resourceType}`
        if (components.some(component => component.pascalName === pascalName)) {
          continue
        }
        const kebabName = `cwa-component-${resourceType.replace(/(?!^)([A-Z])/g, '-$1').toLowerCase()}`
        const resolved = resolve(filePath)
        components.push({
          pascalName,
          kebabName,
          export: 'default',
          filePath: resolved,
          shortPath: resolved,
          chunkName: `components/${kebabName}`,
          prefetch: false,
          preload: false,
          global: true,
          mode: 'all',
          priority: 0,
          meta: {},
        })
      }
    })

    nuxt.hook('components:dirs', (dirs) => {
      logger.info(`Configuring component directories for ${NAME} module...`)
      // component dirs from module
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
      // component dirs to be configured by application - global, so they are split and can be loaded dynamically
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
    const inCwaComponents = (file: string) => cwaRoots().some(root => isUnder(join(root, 'components'), file))
    const templatesWatching: { events: string[], matches: (file: string) => boolean, filenames: string[] }[] = [
      { events: ['add', 'unlink'], matches: file => inCwaComponents(file) || cwaRoots().some(root => join(root, 'components') === file), filenames: ['cwa-component-names.ts', 'cwa-admin-resources.ts'] },
      { events: ['change'], matches: file => file.endsWith('.svg') && inCwaComponents(file), filenames: ['cwa-admin-resources.ts'] },
      { events: ANY_FILE_EVENT, matches: file => isPageDataFile(file, cwaRoots()), filenames: ['cwa-page-data.ts'] },
      { events: ANY_FILE_EVENT, matches: file => file.endsWith('.vue'), filenames: ['cwa-component-group-declarations.ts'] },
      { events: ANY_FILE_EVENT, matches: file => file.endsWith('.vue') && cwaRoots().some(root => isUnder(root, file)), filenames: ['cwa-config.ts', 'cwa-styles.ts', 'cwa-admin-resources.ts', 'cwa-component-names.ts'] },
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
        // does it exist in excludes? remove
        const pkgIndex = config.optimizeDeps.exclude.indexOf(opPkg)
        if (pkgIndex > -1) {
          config.optimizeDeps.exclude.splice(pkgIndex, 1)
        }

        // if not already in the includes for optimising, add it
        if (!config.optimizeDeps.include.includes(opPkg)) {
          config.optimizeDeps.include.push(opPkg)
        }
      }
    })

    logger.success(`Added ${NAME} module successfully.`)
  },
})
