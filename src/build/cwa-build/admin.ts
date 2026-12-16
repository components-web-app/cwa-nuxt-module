// Works out the admin-only resources, previews and component folders, and the admin top bar default.
import path from 'node:path'
import { locateCwaFile, normaliseFolderName, resolveLayerAlias } from '../cwa-layers'
import type { CwaFileIndex, CwaLayer } from '../cwa-layers'
import { extensionAreas } from '../extensions'
import type { CwaExtension } from '../extensions'
import { lucideIconSvg } from '../admin-resources'
import type { LucideIconSet } from '../admin-resources'
import { unknownTopBarIds } from '../../runtime/build-shared/admin-areas'
import type { CwaComponentAdminConfig } from '../../runtime/types'
import { adminResourceKeys, primaryComponents, toResourceType } from './resources'
import type { CwaResolvedConfig, RegisteredComponent } from './resources'
import type { CwaBuildReaders } from './readers'

export interface AdminResources {
  resources: Record<string, CwaComponentAdminConfig>
  previews: Record<string, string>
  folders: Record<string, string[]>
}

function componentFolders(component: RegisteredComponent, index: CwaFileIndex<RegisteredComponent>, siteRoots: string[], readers: CwaBuildReaders): (string | undefined)[] {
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
    const dir = path.join(root, 'components')
    const name = readers.readDirectory(dir).find(entry => entry.isDirectory() && names.has(normaliseFolderName(entry.name)))?.name
    return name && path.join(dir, name)
  })
}

export function resolveAdminResources({ index, declarationsByLayer, resourcesConfig }: CwaResolvedConfig<RegisteredComponent>, { siteRoots, layers, readers }: { siteRoots: string[], layers: CwaLayer[], readers: CwaBuildReaders }): AdminResources {
  const resources = Object.fromEntries(Object.entries(resourcesConfig).map(([name, meta]): [string, CwaComponentAdminConfig] => [name, adminResourceKeys(meta)]))
  const previews: Record<string, string> = {}
  const folders: Record<string, string[]> = {}
  for (const component of primaryComponents(index)) {
    const name = toResourceType(component)
    const byLayer = componentFolders(component, index, siteRoots, readers)
    const highest = (key: 'icon' | 'image', fileName: string) => byLayer
      .map((dir, level) => ({ level, declared: declarationsByLayer[level]!.components[name]?.[key], file: dir && readers.isFile(path.join(dir, fileName)) ? path.join(dir, fileName) : undefined }))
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

export function readFromFolders(file: string, folders: string[][], readers: CwaBuildReaders) {
  const candidates = folders.find(([highest]) => !path.relative(highest!, file).startsWith('..'))
  return candidates?.map(dir => readComponentFile(path.join(dir, path.relative(candidates[0]!, file)), readers)).find(source => source !== undefined)
}

export function readComponentFile(file: string, readers: CwaBuildReaders): string | undefined {
  return readers.isFile(file) ? readers.readFile(file) : undefined
}

export function topBarDefault(topBar: unknown, extensions: CwaExtension[], lucide: () => LucideIconSet, warn: (message: string) => void) {
  if (topBar === undefined) {
    return undefined
  }
  if (!Array.isArray(topBar) || !topBar.every(id => typeof id === 'string')) {
    warn('cwa.admin.topBar must be a list of top bar ids, so it is ignored and the built-in default applies.')
    return undefined
  }
  const unknown = unknownTopBarIds(topBar, extensionAreas(extensions, icon => lucideIconSvg(lucide(), icon)))
  if (unknown.length) {
    warn(`cwa.admin.topBar names ${unknown.map(id => JSON.stringify(id)).join(', ')}, which ${unknown.length === 1 ? 'is not a quick link' : 'are not quick links'}: quick links are the built-in areas and extensions with an icon and admin pages.`)
  }
  return topBar as string[]
}

export function extensionAreasWithIcons(extensions: CwaExtension[], lucide: () => LucideIconSet, warn: (message: string) => void) {
  return extensionAreas(extensions, (icon) => {
    const svg = lucideIconSvg(lucide(), icon)
    if (!svg) {
      warn(`the extension icon "${icon}" is not a lucide icon, so it is left out`)
    }
    return svg
  })
}
