import { describe, expect, test } from 'vitest'
import type { ViteConfig } from '@nuxt/schema'
import { adminSourceDirs, includeOptimizedDeps, stripAdminDynamicImports } from './bundle'

describe('admin prefetch hints (#336)', () => {
  const adminDirs = adminSourceDirs('app', 'runtime/templates')
  const mainAdmin = '../runtime/templates/components/main/admin'
  const coreAdmin = '../runtime/templates/components/core/admin'
  const header = `${mainAdmin}/header/Header.vue`
  const resourceManager = `${mainAdmin}/resource-manager/ResourceManager.vue`
  const componentFocus = `${mainAdmin}/resource-manager/_parts/ComponentFocus.vue`
  const groupTab = `${mainAdmin}/resource-manager/_tabs/group/Group.vue`
  const listContent = `${coreAdmin}/ListContent.vue`
  const layout = '../layer/layouts/CwaRootLayout.vue'
  const defaultLayout = '../runtime/templates/components/main/DefaultLayout.vue'

  test('the admin folders are named relative to the app source, as the manifest names chunks', () => {
    expect(adminDirs).toEqual([`${mainAdmin}/`, `${coreAdmin}/`])
  })

  test('strips admin components from the app entry', () => {
    const manifest: any = {
      'entry.js': { src: 'entry.js', file: 'entry.js', isEntry: true, dynamicImports: [componentFocus, defaultLayout] },
    }

    stripAdminDynamicImports(manifest, adminDirs)

    expect(manifest['entry.js'].dynamicImports).toEqual([defaultLayout])
  })

  test('strips components under the core admin directory', () => {
    const manifest: any = {
      [layout]: { src: layout, file: 'layout.js', dynamicImports: [listContent, defaultLayout] },
    }

    stripAdminDynamicImports(manifest, adminDirs)

    expect(manifest[layout].dynamicImports).toEqual([defaultLayout])
  })

  test('keeps the dynamic imports of a chunk that is itself admin', () => {
    const manifest: any = {
      [resourceManager]: { src: resourceManager, file: 'rm.js', isDynamicEntry: true, dynamicImports: [groupTab, componentFocus] },
    }

    stripAdminDynamicImports(manifest, adminDirs)

    expect(manifest[resourceManager].dynamicImports).toEqual([groupTab, componentFocus])
  })

  test('keeps a component whose path only begins with the admin directory name', () => {
    const administration = '../runtime/templates/components/main/administration/Report.vue'
    const manifest: any = {
      [layout]: { src: layout, file: 'layout.js', dynamicImports: [administration] },
    }

    stripAdminDynamicImports(manifest, adminDirs)

    expect(manifest[layout].dynamicImports).toEqual([administration])
  })

  test('leaves static imports, css and assets untouched', () => {
    const manifest: any = {
      [layout]: { src: layout, file: 'layout.js', imports: [header], css: ['Header.css'], assets: ['logo.svg'], dynamicImports: [header] },
    }

    stripAdminDynamicImports(manifest, adminDirs)

    expect(manifest[layout].imports).toEqual([header])
    expect(manifest[layout].css).toEqual(['Header.css'])
    expect(manifest[layout].assets).toEqual(['logo.svg'])
  })

  test('leaves a chunk with no dynamic imports alone', () => {
    const manifest: any = {
      'Header.css': { file: 'Header.css', resourceType: 'style' },
    }

    expect(() => stripAdminDynamicImports(manifest, adminDirs)).not.toThrow()
    expect(manifest['Header.css']).toEqual({ file: 'Header.css', resourceType: 'style' })
  })

  test('filters a shared chunk that carries no source of its own', () => {
    const manifest: any = {
      '_shared.js': { file: 'shared.js', dynamicImports: [header, defaultLayout] },
    }

    stripAdminDynamicImports(manifest, adminDirs)

    expect(manifest['_shared.js'].dynamicImports).toEqual([defaultLayout])
  })
})

describe('Vite dependency optimisation', () => {
  test('pre-bundles the CommonJS packages the runtime imports, even when the app excluded them', () => {
    const config: ViteConfig = { optimizeDeps: { include: ['lodash', 'dayjs'], exclude: ['cookie', 'other'] } }

    includeOptimizedDeps(config)

    expect(config.optimizeDeps).toEqual({ include: ['lodash', 'dayjs', 'slugify', 'cookie', 'set-cookie-parser'], exclude: ['other'] })
  })

  test('starts the lists when the app has none', () => {
    const config: ViteConfig = {}

    includeOptimizedDeps(config)

    expect(config.optimizeDeps).toEqual({ include: ['slugify', 'dayjs', 'cookie', 'set-cookie-parser'], exclude: [] })
  })
})
