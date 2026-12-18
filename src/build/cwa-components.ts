// Registers the module's own components and auto-imports, and the cwa folders of the app, its layers and extensions as global components.
import { join } from 'node:path'
import { statSync } from 'node:fs'
import { addComponent, addImports, addImportsDir } from '@nuxt/kit'
import type { ComponentsDir } from '@nuxt/schema'
import { builtInRenderers } from './cwa-build'
import { layerPriority } from './cwa-layers'
import { NAME } from './module-context'
import type { CwaModuleContext } from './module-context'
import type { CwaModuleBuild } from './module-build'

function isDirectory(dirPath: string) {
  try {
    return statSync(dirPath).isDirectory()
  }
  catch {
    return false
  }
}

export function cwaComponentDirs(root: string, exists: (dirPath: string) => boolean, options: Partial<ComponentsDir> = {}): ComponentsDir[] {
  return [
    { path: join(root, 'components'), prefix: 'CwaComponent', global: true, ...options, ignore: ['**/*.spec.{cts,mts,ts}'] },
    { path: join(root, 'pages'), prefix: 'CwaPage', global: true, ...options, ignore: ['**/admin/*', '**/*.spec.{cts,mts,ts}'] },
    { path: join(root, 'layouts'), prefix: 'CwaLayout', global: true, ...options, ignore: ['**/*.spec.{cts,mts,ts}'] },
  ].filter(({ path }) => exists(path))
}

export function addCwaImports({ resolve }: CwaModuleContext) {
  addImportsDir(resolve('./runtime/composables'))
  addImports({ name: 'useCwaAdminItem', from: resolve('./layer/_composables/useCwaAdminItem') })
  addImports({ name: 'CwaResourceTypes', from: resolve('./runtime/resources/resource-utils') })
  for (const [name, file] of [['CwaAdminListRow', 'ListRow'], ['CwaAdminListCell', 'ListCell'], ['CwaAdminResourceId', 'ResourceIdDetail']]) {
    addComponent({ name: name!, filePath: resolve(`./runtime/templates/components/core/admin/${file}.vue`) })
  }
}

export function registerCwaComponents({ nuxt, logger, resolve, cwaAppDir, vueTemplatesDir, extensions }: CwaModuleContext, { layers, layerFiles, cwaBuild }: CwaModuleBuild) {
  const cwaVueComponentsDir = join(vueTemplatesDir, 'components')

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
    dirs.unshift(...cwaComponentDirs(cwaAppDir, isDirectory))
    dirs.push(...layers.flatMap(({ cwa }, index) => cwaComponentDirs(cwa, isDirectory, {
      priority: layerPriority(index, layers.length),
      extendComponent: ({ pascalName, filePath }) => {
        layerFiles.set(filePath, { pascalName, filePath })
      },
    })))
    dirs.push(...extensions.flatMap(({ dir }) => dir ? cwaComponentDirs(dir, isDirectory, { priority: 0 }) : []))
  })
}
