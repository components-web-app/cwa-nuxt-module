// What module.ts's setup works out once and hands to each group of hooks it registers.
import type { useLogger } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import type { CwaModuleOptions } from '../runtime/types'
import type { CwaExtension } from './extensions'

export const NAME = '@cwa/nuxt' as const

export interface CwaModuleContext {
  nuxt: Nuxt
  options: CwaModuleOptions
  logger: ReturnType<typeof useLogger>
  resolve: (...paths: string[]) => string
  loginPath: string
  rootLayoutName: string
  appDir: string
  cwaAppDir: string
  vueTemplatesDir: string
  extensions: CwaExtension[]
}
