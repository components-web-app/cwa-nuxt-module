// Resolves each resource type's config, UI variants, styles and names from the cwa folders' defineCwaConfig declarations.
import { scanCwaConfigDeclarations } from '../cwa-config-declarations'
import type { CwaConfigDeclarations } from '../cwa-config-declarations'
import { indexCwaFiles, locateCwaFile, mergeCwaConfigDeclarations } from '../cwa-layers'
import type { CwaFile, CwaFileIndex, CwaFileKind } from '../cwa-layers'
import type { ReadSfc } from '../sfc-source'
import type { CwaResourcesConfig, CwaResourcesMeta, CwaStyleClasses, CwaStyles, CwaTemplateConfig, CwaUiVariantConfig, GlobalComponentNames } from '../../runtime/types'

export interface RegisteredComponent extends CwaFile {
  global?: boolean | 'sync'
}

export const BUILT_IN_RESOURCES_CONFIG: CwaResourcesConfig = {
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

export const BUILT_IN_RENDERERS = {
  Form: './runtime/templates/components/resources/Form/Form.vue',
} as const

const ADMIN_RESOURCE_KEYS = ['description', 'icon', 'group', 'image'] as const

export interface CwaResolvedConfig<T extends RegisteredComponent> {
  index: CwaFileIndex<T>
  declarationsByLayer: CwaConfigDeclarations[]
  layerTemplatePaths: string[]
  resourcesConfig: CwaResourcesConfig
  uiConfig: Record<string, CwaUiVariantConfig>
  layoutsConfig: Record<string, CwaTemplateConfig>
  pagesConfig: Record<string, CwaTemplateConfig>
}

export interface ComponentNames {
  names: string[]
  uis: Record<string, string[]>
  styles: Record<string, string[]>
}

export function isTemplateKind(kind: CwaFileKind | undefined) {
  return !!kind && kind !== 'tab'
}

export function toResourceType(component: CwaFile) {
  return component.pascalName.replace(/^CwaComponent/, '')
}

export function uiShortName(resourceType: string, ui: string) {
  const prefix = `CwaComponent${resourceType}Ui`
  return ui.startsWith(prefix) ? ui.slice(prefix.length) : ui
}

export function primaryComponents<T extends CwaFile>(index: CwaFileIndex<T>) {
  return index.components.filter(component => index.kindOf(component) === 'component')
}

export function indexComponents<T extends CwaFile>(components: T[], { layerFiles, siteRoots, extensionRoots }: { layerFiles: CwaFile[], siteRoots: string[], extensionRoots: string[] }) {
  return indexCwaFiles({ registered: components, layerFiles, siteRoots, extensionRoots })
}

function scanCwaConfigByLayer<T extends RegisteredComponent>(components: T[], index: CwaFileIndex<T>, siteRoots: string[], readSfc: ReadSfc, warnOnce: (message: string) => void) {
  const layerTemplatePaths: string[] = []
  const templates = components.filter(component => isTemplateKind(index.kindOf(component)))
  const siteFiles = [...new Set(templates.map(({ pascalName }) => pascalName))].flatMap(index.filesOf)
  const declarationsByLayer = siteRoots.map((root, level) => {
    const inLayer = ({ filePath }: CwaFile) => locateCwaFile(filePath, siteRoots)?.root === root
    const files = level ? siteFiles.filter(inLayer) : templates.filter(template => inLayer(template) || !locateCwaFile(template.filePath, siteRoots))
    level && files.forEach(({ filePath }) => layerTemplatePaths.push(filePath))
    return scanCwaConfigDeclarations({
      templates: files,
      isUi: file => index.kindOf(file) === 'ui',
      readSfc,
      onUncheckable: (filePath, reason) => {
        warnOnce(`the defineCwaConfig in ${filePath} is ignored, because it ${reason}. Pass a single object literal.`)
      },
      onIgnoredKeys: (filePath, keys) => {
        warnOnce(`${keys.join(', ')} in the defineCwaConfig in ${filePath} ${keys.length > 1 ? 'are' : 'is'} ignored, because this kind of file cannot declare ${keys.length > 1 ? 'them' : 'it'}. A component may declare name, description, instantAdd, defaultData, styles, allowMultiple, icon, group and image; a UI variant name, styles and allowMultiple; a layout or page name and styles.`)
      },
    })
  })
  return { declarationsByLayer, layerTemplatePaths }
}

export function resolveCwaConfig<T extends RegisteredComponent>(components: T[], { index, siteRoots, readSfc, warnOnce }: { index: CwaFileIndex<T>, siteRoots: string[], readSfc: ReadSfc, warnOnce: (message: string) => void }): CwaResolvedConfig<T> {
  const { declarationsByLayer, layerTemplatePaths } = scanCwaConfigByLayer(components, index, siteRoots, readSfc, warnOnce)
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
        warnOnce(`${filePath} is not one of ${resourceType}'s UIs, because default is the name of the component itself (${resourceType}/${resourceType}.vue) in allowedComponents. Rename the file.`)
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
    layerTemplatePaths,
    resourcesConfig,
    uiConfig,
    layoutsConfig: declarations.layouts,
    pagesConfig: declarations.pages,
  }
}

export function styleClasses({ resourcesConfig, uiConfig, layoutsConfig, pagesConfig }: CwaResolvedConfig<RegisteredComponent>): CwaStyleClasses {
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

export function withoutAdminResourceKeys(resources: CwaResourcesConfig): CwaResourcesMeta {
  return Object.fromEntries(Object.entries(resources).map(([name, meta]) => {
    const { description: _description, icon: _icon, group: _group, image: _image, ...rest } = meta
    return [name, rest]
  }))
}

export function adminResourceKeys(meta: CwaResourcesConfig[string]) {
  return Object.fromEntries(ADMIN_RESOURCE_KEYS.filter(key => meta[key]).map(key => [key, meta[key]]))
}

export function componentNames({ index, resourcesConfig, uiConfig }: CwaResolvedConfig<RegisteredComponent>): ComponentNames {
  const names = [...primaryComponents(index).map(toResourceType), ...Object.keys(BUILT_IN_RENDERERS)]
  const uiOf = (name: string) => (resourcesConfig[name]?.ui ?? []) as string[]
  return {
    names,
    uis: Object.fromEntries(names.map(name => [name, ['default', ...uiOf(name).map(ui => uiShortName(name, ui))]])),
    styles: Object.fromEntries(names.map(name => [name, [resourcesConfig[name]?.styles, ...uiOf(name).map(ui => uiConfig[ui]?.styles)].flatMap(styles => Object.keys(styles ?? {}))])),
  }
}

export function builtInRenderers(components: CwaFile[], resolveFile: (relativePath: string) => string) {
  return Object.entries(BUILT_IN_RENDERERS)
    .filter(([resourceType]) => !components.some(component => component.pascalName === `CwaComponent${resourceType}`))
    .map(([resourceType, filePath]) => {
      const kebabName = `cwa-component-${resourceType.replace(/(?!^)([A-Z])/g, '-$1').toLowerCase()}`
      const resolved = resolveFile(filePath)
      return {
        pascalName: `CwaComponent${resourceType}`,
        kebabName,
        export: 'default',
        filePath: resolved,
        shortPath: resolved,
        chunkName: `components/${kebabName}`,
        prefetch: false,
        preload: false,
        global: true,
        mode: 'all' as const,
        priority: 0,
        meta: {},
      }
    })
}
