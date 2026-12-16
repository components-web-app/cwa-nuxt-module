// Finds the cwa folders of the app, its layers and extensions, and merges their files and config by priority.
import type { CwaConfigDeclarations } from './cwa-config-declarations'

export type CwaFolder = 'components' | 'layouts' | 'pages'
export type CwaFileKind = 'component' | 'ui' | 'tab' | 'layout' | 'page'

export interface CwaFile {
  pascalName: string
  filePath: string
}

export interface CwaLayer {
  cwa: string
  app: string
  root: string
}

interface LayerDirectories {
  app: string
  root: string
}

const FOLDERS: CwaFolder[] = ['components', 'layouts', 'pages']

const withoutTrailingSlash = (dir: string) => dir.replace(/\/$/, '')

export function resolveCwaLayers(directories: LayerDirectories[], moduleLayerDir: string): CwaLayer[] {
  return directories.slice(1)
    .map(({ app, root }) => ({ cwa: `${withoutTrailingSlash(app)}/cwa`, app: withoutTrailingSlash(app), root: withoutTrailingSlash(root) }))
    .filter(({ root }) => root !== withoutTrailingSlash(moduleLayerDir))
}

export function layerPriority(index: number, layerCount: number) {
  return 1 - (index + 1) / (layerCount + 1)
}

export function resolveLayerAlias(source: string, layer: CwaLayer | undefined) {
  const [, alias, rest] = source.match(/^(~~|@@|~|@)(\/.*)$/) ?? []
  if (!layer || !alias) {
    return source
  }
  return `${alias.length === 2 ? layer.root : layer.app}${rest}`
}

export function layerOf(filePath: string, layers: CwaLayer[]) {
  return layers
    .filter(({ app }) => filePath.startsWith(`${app}/`))
    .sort((a, b) => b.app.length - a.app.length)[0]
}

export function locateCwaFile(filePath: string, roots: string[]) {
  for (const root of roots) {
    const folder = FOLDERS.find(folder => filePath.startsWith(`${root}/${folder}/`))
    if (folder) {
      return { root, folder, path: filePath.slice(`${root}/${folder}/`.length).split('/') }
    }
  }
}

export function cwaFileKind(filePath: string, roots: string[]): CwaFileKind | undefined {
  const located = locateCwaFile(filePath, roots)
  if (!located) {
    return
  }
  const { folder, path: [name, ...rest] } = located
  if (folder === 'layouts') {
    return 'layout'
  }
  if (folder === 'pages') {
    return located.path.slice(0, -1).includes('admin') ? undefined : 'page'
  }
  if (rest.length === 1 && rest[0] === `${name}.vue`) {
    return 'component'
  }
  if (rest.length === 2 && rest[0] === 'ui') {
    return 'ui'
  }
  if (rest.length > 1 && rest[0] === 'admin') {
    return 'tab'
  }
}

export function normaliseFolderName(name: string) {
  return name.replace(/[-_.]/g, '').toLowerCase()
}

export function mergeCwaConfigDeclarations(highestFirst: CwaConfigDeclarations[]): CwaConfigDeclarations {
  const merged: CwaConfigDeclarations = { components: {}, ui: {}, layouts: {}, pages: {} }
  for (const declarations of highestFirst.toReversed()) {
    for (const kind of Object.keys(merged) as (keyof CwaConfigDeclarations)[]) {
      for (const [name, config] of Object.entries(declarations[kind])) {
        const lower = merged[kind][name]
        merged[kind][name] = { ...lower, ...config }
        if (lower?.styles && config.styles) {
          merged[kind][name].styles = { ...lower.styles, ...config.styles }
        }
      }
    }
  }
  return merged
}

export interface CwaFileIndex<T extends CwaFile> {
  components: T[]
  kindOf: (file: CwaFile) => CwaFileKind | undefined
  filesOf: (pascalName: string) => CwaFile[]
  partsOf: (resourceType: string, kind: 'ui' | 'tab') => T[]
}

export function indexCwaFiles<T extends CwaFile>({ registered, layerFiles, siteRoots, extensionRoots }: {
  registered: T[]
  layerFiles: CwaFile[]
  siteRoots: string[]
  extensionRoots: string[]
}): CwaFileIndex<T> {
  const roots = [...siteRoots, ...extensionRoots]
  const levelOf = (filePath: string) => {
    const located = locateCwaFile(filePath, siteRoots)
    return located ? siteRoots.indexOf(located.root) : -1
  }

  const siteFiles = new Map<string, CwaFile[]>()
  const registeredNames = new Set(registered.map(({ pascalName }) => pascalName))
  const seen = new Set<string>()
  for (const file of [...registered, ...layerFiles]) {
    if (levelOf(file.filePath) === -1 || seen.has(file.filePath) || !registeredNames.has(file.pascalName)) {
      continue
    }
    seen.add(file.filePath)
    siteFiles.set(file.pascalName, [...(siteFiles.get(file.pascalName) ?? []), file])
  }
  for (const files of siteFiles.values()) {
    files.sort((a, b) => levelOf(a.filePath) - levelOf(b.filePath))
  }

  const filesOf = (pascalName: string) => siteFiles.get(pascalName) ?? registered.filter(file => file.pascalName === pascalName)

  function kindOf({ pascalName, filePath }: CwaFile) {
    if (!locateCwaFile(filePath, roots)) {
      return
    }
    const files = levelOf(filePath) === -1 ? [{ filePath }] : filesOf(pascalName)
    return files.map(file => cwaFileKind(file.filePath, roots)).find(kind => kind)
  }

  function position(file: CwaFile) {
    if (levelOf(file.filePath) === -1) {
      return { level: -1, path: '' }
    }
    const lowest = filesOf(file.pascalName).at(-1)!
    const level = levelOf(lowest.filePath)
    return { level, path: level ? lowest.filePath : '' }
  }

  const components = registered
    .filter(({ filePath }) => locateCwaFile(filePath, roots)?.folder === 'components')
    .map(component => ({ component, ...position(component) }))
    .sort((a, b) => b.level - a.level || (a.path < b.path ? -1 : Number(a.path > b.path)))
    .map(({ component }) => component)

  const folderOf = (filePath: string) => {
    const { root, path: [name] } = locateCwaFile(filePath, roots)!
    return { dir: `${root}/components/${name}`, key: `${siteRoots.includes(root) ? '' : root}/${normaliseFolderName(name!)}` }
  }
  const componentsOfKind = (kind: CwaFileKind) => components.filter(component => kindOf(component) === kind)
  const parts = { ui: componentsOfKind('ui'), tab: componentsOfKind('tab') }
  const primaryNames = new Map<string, Set<string>>()
  const folderKeys = new Map<string, Set<string>>()
  for (const { pascalName } of componentsOfKind('component')) {
    const folders = filesOf(pascalName).map(({ filePath }) => folderOf(filePath))
    folderKeys.set(pascalName, new Set(folders.map(({ key }) => key)))
    for (const { dir } of folders) {
      primaryNames.set(dir, new Set([...(primaryNames.get(dir) ?? []), pascalName]))
    }
  }

  function partsOf(resourceType: string, kind: 'ui' | 'tab') {
    const primary = `CwaComponent${resourceType}`
    const keys = folderKeys.get(primary) ?? new Set([`/${normaliseFolderName(resourceType)}`])
    const belongs = ({ filePath }: CwaFile) => {
      const { dir, key } = folderOf(filePath)
      return primaryNames.get(dir)?.has(primary) ?? keys.has(key)
    }
    const own = parts[kind].filter(({ pascalName }) => filesOf(pascalName).some(belongs))
    return own.filter((part, index) => own.findIndex(({ pascalName }) => pascalName === part.pascalName) === index)
  }

  return { components, kindOf, filesOf, partsOf }
}
