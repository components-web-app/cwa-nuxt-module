// Keeps admin code out of the prefetch hints of visitors' chunks, and has Vite pre-bundle the CommonJS packages the runtime imports.
import path from 'node:path'
import type { NuxtHooks, ViteConfig } from '@nuxt/schema'
import { NAME } from './module-context'
import type { CwaModuleContext } from './module-context'

type Manifest = Parameters<NuxtHooks['build:manifest']>[0]

const OPTIMIZE_DEP_PACKAGES = ['slugify', 'dayjs', 'cookie', 'set-cookie-parser']

export function adminSourceDirs(srcDir: string, vueTemplatesDir: string): string[] {
  return [
    path.join(vueTemplatesDir, 'components', 'main', 'admin'),
    path.join(vueTemplatesDir, 'components', 'core', 'admin'),
  ].map(dir => `${path.relative(srcDir, dir)}/`)
}

export function stripAdminDynamicImports(manifest: Manifest, adminDirs: string[]) {
  const isAdminSource = (id: string) => adminDirs.some(dir => id.startsWith(dir))
  for (const chunk of Object.values(manifest)) {
    if (chunk.src && isAdminSource(chunk.src)) {
      continue
    }
    chunk.dynamicImports = chunk.dynamicImports?.filter(id => !isAdminSource(id))
  }
}

export function includeOptimizedDeps(config: ViteConfig) {
  config.optimizeDeps = config.optimizeDeps || {}
  config.optimizeDeps.include = config.optimizeDeps.include || []
  config.optimizeDeps.exclude = config.optimizeDeps.exclude || []

  for (const opPkg of OPTIMIZE_DEP_PACKAGES) {
    const pkgIndex = config.optimizeDeps.exclude.indexOf(opPkg)
    if (pkgIndex > -1) {
      config.optimizeDeps.exclude.splice(pkgIndex, 1)
    }

    if (!config.optimizeDeps.include.includes(opPkg)) {
      config.optimizeDeps.include.push(opPkg)
    }
  }
}

export function filterAdminPrefetches({ nuxt, vueTemplatesDir }: CwaModuleContext) {
  const adminDirs = adminSourceDirs(nuxt.options.srcDir, vueTemplatesDir)
  nuxt.hook('build:manifest', (manifest) => {
    stripAdminDynamicImports(manifest, adminDirs)
  })
}

export function optimizeCwaDeps({ nuxt, logger }: CwaModuleContext) {
  nuxt.hook('vite:extendConfig', (config: Readonly<ViteConfig>) => {
    logger.info(`Extending Vite optimizeDeps config for ${NAME} module dependencies...`)
    includeOptimizedDeps(config as ViteConfig)
  })
}
