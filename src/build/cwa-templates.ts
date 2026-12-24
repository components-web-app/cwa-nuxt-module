// Adds the templates written from the build model and the module options, and regenerates them when a file they read changes.
import { join } from 'node:path'
import { addImports, addTemplate, addTypeTemplate, hasNuxtModule, updateTemplates } from '@nuxt/kit'
import { lucideNamesTypeTemplate } from './admin-resources'
import { extensionPageDataTemplate } from './extensions'
import { isPageDataFile } from './page-data-config'
import { cwaRuntimeOptions } from './runtime-options'
import type { ResolvedRuntimeOptions } from './runtime-options'
import { adminOptionsTemplate, componentGroupDeclarationsTemplate, componentNames, componentNamesTemplate, cwaConfigTemplate, extensionAreasTemplate, extensionMenuTemplate, loginPathTemplate, optionsTemplate, pageDataTemplate, styleClasses, stylesTemplate, themeTemplate } from './cwa-build'
import { NAME } from './module-context'
import type { CwaModuleContext } from './module-context'
import type { CwaModuleBuild } from './module-build'
import type { CwaPageDataMeta } from '../runtime/types'

export interface CwaTemplateValues {
  topBarDefault: string[] | undefined
  startInEditMode: boolean
  runtime: ResolvedRuntimeOptions
  version: string
  name: string
}

const ANY_FILE_EVENT = ['add', 'change', 'unlink']
const isUnder = (dir: string, file: string) => file.startsWith(dir + '/')

const templatesWatching: { events: string[], matches: (file: string, cwaRoots: () => string[]) => boolean, filenames: string[] }[] = [
  { events: ['add', 'unlink'], matches: (file, cwaRoots) => inCwaComponents(file, cwaRoots) || cwaRoots().some(root => join(root, 'components') === file), filenames: ['cwa-component-names.ts', 'cwa-admin-resources.ts'] },
  { events: ['change'], matches: (file, cwaRoots) => file.endsWith('.svg') && inCwaComponents(file, cwaRoots), filenames: ['cwa-admin-resources.ts'] },
  { events: ANY_FILE_EVENT, matches: (file, cwaRoots) => isPageDataFile(file, cwaRoots()), filenames: ['cwa-page-data.ts'] },
  { events: ANY_FILE_EVENT, matches: file => file.endsWith('.vue'), filenames: ['cwa-component-group-declarations.ts'] },
  { events: ANY_FILE_EVENT, matches: (file, cwaRoots) => file.endsWith('.vue') && cwaRoots().some(root => isUnder(root, file)), filenames: ['cwa-config.ts', 'cwa-styles.ts', 'cwa-admin-resources.ts', 'cwa-component-names.ts'] },
]

function inCwaComponents(file: string, cwaRoots: () => string[]) {
  return cwaRoots().some(root => isUnder(join(root, 'components'), file))
}

export function templatesToUpdate(event: string, file: string, cwaRoots: () => string[]): Set<string> {
  return new Set(templatesWatching
    .filter(({ events, matches }) => events.includes(event) && matches(file, cwaRoots))
    .flatMap(({ filenames }) => filenames))
}

export function addCwaTemplates({ nuxt, options, logger, resolve, loginPath, extensions }: CwaModuleContext, { readers, cwaBuild, resolvedConfig }: CwaModuleBuild, values: CwaTemplateValues) {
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
    getContents: () => adminOptionsTemplate({ topBarDefault: values.topBarDefault, startInEditMode: values.startInEditMode }),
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
    getContents: () => optionsTemplate(cwaRuntimeOptions(options, values.runtime), { version: values.version, name: values.name }),
  })

  const ogImageInstalled = hasNuxtModule('nuxt-og-image', nuxt)
  nuxt.options.alias['#cwa-page-og-image'] = resolve(ogImageInstalled ? './runtime/composables/internal/page-og-image' : './runtime/stubs/page-og-image')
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
    'cwa:auth:signed-in': (payload: { user: import('#cwa/storage/stores/auth/state').CwaUser, method: import('#cwa/events/event-map').CwaSignInMethod }) => void | Promise<void>
    'cwa:auth:signed-out': () => void | Promise<void>
  }
}`,
  })
}

export function watchCwaTemplates({ nuxt, logger, resolve, appDir }: CwaModuleContext, { cwaBuild }: CwaModuleBuild) {
  nuxt.hook('builder:watch', async (event, relativePath) => {
    const filenames = templatesToUpdate(event, resolve(appDir, relativePath), () => cwaBuild().cwaRoots())
    if (filenames.size) {
      if (event !== 'change') {
        logger.info(`Updating ${[...filenames].join(', ')} for ${NAME} module...`)
      }
      await updateTemplates({
        filter: template => filenames.has(template.filename),
      })
    }
  })
}
