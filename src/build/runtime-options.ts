// The allow-list of module options that reach the app at runtime.
import type { CwaModuleOptions, CwaRuntimeOptions } from '../runtime/types'

export interface ResolvedRuntimeOptions {
  staticRender: boolean
  pageCacheEnabled: boolean
  clearCachesOnSessionEnd: string[]
}

export function cwaRuntimeOptions(options: CwaModuleOptions, resolved: ResolvedRuntimeOptions): CwaRuntimeOptions {
  const { storeName, siteConfig, routeCacheLimit, realtime, upload, layoutName } = options
  return {
    storeName,
    siteConfig,
    routeCacheLimit,
    realtime,
    upload,
    layoutName,
    staticRender: resolved.staticRender,
    pageCacheEnabled: resolved.pageCacheEnabled,
    ...(resolved.clearCachesOnSessionEnd.length ? { auth: { clearCachesOnSessionEnd: resolved.clearCachesOnSessionEnd } } : {}),
  }
}
