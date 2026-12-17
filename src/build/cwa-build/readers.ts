// The file readers and resolvers the build model is given, so it never reaches for Nuxt or the file system itself.
import type { LucideIconSet } from '../admin-resources'
import type { CwaFile } from '../cwa-layers'

export interface CwaBuildDirEntry {
  name: string
  isFile: () => boolean
  isDirectory: () => boolean
}

export interface CwaBuildReaders {
  readFile: (filePath: string) => string | undefined
  isFile: (filePath: string) => boolean
  readDirectory: (dirPath: string) => CwaBuildDirEntry[]
  lucideIcons: () => LucideIconSet
  layerFiles: () => CwaFile[]
  resolveAlias: (source: string) => string
  resolvePackage: (source: string, importer: string) => string | undefined
}
