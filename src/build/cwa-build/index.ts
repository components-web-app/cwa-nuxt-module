// The build model: what the module works out from an app's cwa folders, layers and extensions, made once per template cycle.
import path from 'node:path'
import { scanComponentGroupDeclarations } from '../component-group-declarations'
import { cwaFileKind, layerOf, resolveLayerAlias } from '../cwa-layers'
import type { CwaLayer } from '../cwa-layers'
import { adminShellRoles, checkExtensions, extensionAdminRoles, extensionCountFiles, extensionOverrides } from '../extensions'
import type { CwaExtension, ExtensionNames } from '../extensions'
import { loadPageDataConfig, pageDataClassNames } from '../page-data-config'
import { createSfcReader } from '../sfc-source'
import { adminResourcesTemplate, lucideIconSvg } from '../admin-resources'
import { extensionAreasWithIcons, readComponentFile, readFromFolders, resolveAdminResources, topBarDefault } from './admin'
import { indexComponents, isTemplateKind, resolveCwaConfig } from './resources'
import type { CwaResolvedConfig, RegisteredComponent } from './resources'
import type { CwaBuildReaders } from './readers'

export type { CwaBuildDirEntry, CwaBuildReaders } from './readers'
export { builtInRenderers, componentNames, styleClasses } from './resources'
export type { ComponentNames, CwaResolvedConfig, RegisteredComponent } from './resources'
export * from './templates'

export interface CwaBuildInput {
  readers: CwaBuildReaders
  appCwaDir: string
  srcDir: string
  rootDir: string
  layers: CwaLayer[]
  themeRoots: string[]
  extensions: CwaExtension[]
  componentGroupFile: string
  pageDataImports: string
  warn: (message: string) => void
  warnOnce: (message: string) => void
}

function layerAlias(app: string, root: string) {
  return { '~': app, '@': app, '~~': root, '@@': root }
}

export function createCwaBuild(input: CwaBuildInput) {
  const { readers, layers, extensions, warn, warnOnce } = input
  const siteRoots = [input.appCwaDir, ...layers.map(({ cwa }) => cwa)]
  const readSfc = createSfcReader(readers.readFile)
  const extensionRoots = () => extensions.flatMap(extension => extension.dir ? [extension.dir] : [])
  const cwaRoots = () => [...siteRoots, ...extensionRoots()]
  const index = <T extends RegisteredComponent>(components: T[]) => indexComponents(components, {
    layerFiles: readers.layerFiles().filter(({ filePath }) => readers.isFile(filePath)),
    siteRoots,
    extensionRoots: extensionRoots(),
  })

  let resolved: { components: RegisteredComponent[], config: CwaResolvedConfig<RegisteredComponent> } | undefined
  function config(components: RegisteredComponent[]) {
    if (resolved?.components !== components) {
      resolved = { components, config: resolveCwaConfig(components, { index: index(components), siteRoots, readSfc, warnOnce }) }
    }
    return resolved.config
  }

  function resolveImport(source: string, importer: string) {
    const aliased = readers.resolveAlias(resolveLayerAlias(source, layerOf(importer, layers)))
    if (path.isAbsolute(aliased)) {
      return aliased
    }
    if (aliased.startsWith('.')) {
      return path.resolve(path.dirname(importer), aliased)
    }
    if (aliased.endsWith('.vue')) {
      return readers.resolvePackage(aliased, importer)
    }
  }

  function cwaNames(root: string): ExtensionNames {
    const entries = (dir: string) => readers.readDirectory(path.join(root, dir))
    const vueFiles = (dir: string) => entries(dir).filter(entry => entry.isFile() && entry.name.endsWith('.vue')).map(entry => entry.name.slice(0, -4))
    return {
      'components': entries('components').filter(entry => entry.isDirectory() && readComponentFile(path.join(root, 'components', entry.name, `${entry.name}.vue`), readers) !== undefined).map(entry => entry.name),
      'layouts': vueFiles('layouts'),
      'pages': vueFiles('pages'),
      'page-data': pageDataClassNames(root),
    }
  }

  function extensionNames({ dir }: CwaExtension): ExtensionNames {
    return dir ? cwaNames(dir) : { 'components': [], 'layouts': [], 'pages': [], 'page-data': [] }
  }

  return {
    siteRoots,
    cwaRoots,
    extensionRoots,
    config,
    adminResourcesTemplate(resolvedConfig: CwaResolvedConfig<RegisteredComponent>) {
      const { resources, previews, folders } = resolveAdminResources(resolvedConfig, { siteRoots, layers, readers })
      return adminResourcesTemplate({
        resources,
        previews,
        componentDirs: Object.fromEntries(Object.entries(folders).map(([name, [highest]]) => [name, highest!])),
        readFile: file => readFromFolders(file, Object.values(folders), readers),
        lucide: readers.lucideIcons(),
        warn: warnOnce,
      })
    },
    componentGroupDeclarations: (components: RegisteredComponent[]) => {
      const fileIndex = index(components)
      return scanComponentGroupDeclarations({
        templates: components.filter(component => isTemplateKind(fileIndex.kindOf(component))),
        components,
        componentGroupFile: input.componentGroupFile,
        readSfc,
        resolveImport,
        onUncheckable: (filePath, reason) => {
          warnOnce(`stranded component group warnings are off for the whole site, because ${filePath} ${reason}, so it could declare any group. Pass a literal reference, or a location the module recognises (the template's iri or publishedIri, the layout IRI, or a literal location-reference).`)
        },
      })
    },
    pageDataConfig: () => loadPageDataConfig({
      layers: [
        { root: input.appCwaDir, alias: layerAlias(input.srcDir, input.rootDir) },
        ...layers.map(({ cwa, app, root }) => ({ root: cwa, alias: layerAlias(app, root) })),
      ],
      extensionRoots: extensionRoots(),
      extensionTabs: extensions.flatMap(({ pageDataTabs }) => pageDataTabs?.map(({ key }) => key) ?? []),
      imports: input.pageDataImports,
      iconSvg: icon => lucideIconSvg(readers.lucideIcons(), icon),
      warn: warnOnce,
    }),
    themeFiles: () => input.themeRoots.map(root => path.join(root, 'theme.css')).filter(readers.isFile).reverse(),
    checkExtensions: (builtInAdminPaths: string[]) => checkExtensions({ extensions, namesOf: extensionNames, builtInAdminPaths }),
    extensionOverrides: (components: RegisteredComponent[]) => extensionOverrides({ extensions, namesOf: extensionNames, components, rootDir: input.rootDir }),
    adminShellRoles: () => adminShellRoles(extensions),
    extensionAreas: () => ({ areas: extensionAreasWithIcons(extensions, readers.lucideIcons, warn), adminRoles: extensionAdminRoles(extensions), countFiles: extensionCountFiles(extensions) }),
    topBarDefault: (topBar: unknown) => topBarDefault(topBar, extensions, readers.lucideIcons, warn),
    configCallSiteWarning(filePath: string) {
      if (isTemplateKind(cwaFileKind(filePath, cwaRoots()))) {
        return undefined
      }
      const root = extensionRoots().find(dir => filePath.startsWith(`${dir}/`)) ?? layerOf(filePath, layers)?.cwa
      const cwa = root ? path.relative(input.rootDir, root) : 'app/cwa'
      return `the defineCwaConfig in ${filePath} has no effect, because the module only reads it in ${cwa}/components/<Type>/<Type>.vue, ${cwa}/components/<Type>/ui/*.vue, ${cwa}/layouts/*.vue and ${cwa}/pages/*.vue.`
    },
  }
}

export type CwaBuild = ReturnType<typeof createCwaBuild>
