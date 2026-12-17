// Gives module.ts the build model: the layers, the file readers, one CwaBuild per template cycle, and the warning for a defineCwaConfig the model does not read.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { addVitePlugin, getLayerDirectories, resolveAlias, resolveModule } from '@nuxt/kit'
import type { Component } from '@nuxt/schema'
import type { LucideIconSet } from './admin-resources'
import { createCwaBuild } from './cwa-build'
import type { CwaBuild, CwaBuildReaders } from './cwa-build'
import { resolveCwaLayers } from './cwa-layers'
import type { CwaFile, CwaLayer } from './cwa-layers'
import { NAME } from './module-context'
import type { CwaModuleContext } from './module-context'

export interface CwaModuleBuild {
  layers: CwaLayer[]
  layerFiles: Map<string, CwaFile>
  readers: CwaBuildReaders
  cwaBuild: () => CwaBuild
  resolvedConfig: (components: Component[]) => ReturnType<CwaBuild['config']>
}

function isFile(filePath: string) {
  try {
    return statSync(filePath).isFile()
  }
  catch {
    return false
  }
}

export function createModuleBuild({ nuxt, logger, resolve, cwaAppDir, extensions }: CwaModuleContext): CwaModuleBuild {
  const layers = resolveCwaLayers(getLayerDirectories(nuxt), resolve('./layer'))
  const layerFiles = new Map<string, CwaFile>()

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

  return { layers, layerFiles, readers, cwaBuild, resolvedConfig }
}
