// Saves changed site settings, one request per key, and stores what saved.
import { updateSiteConfig } from '#imports'
import type CwaFetch from '#cwa/api/fetcher/cwa-fetch'
import type { CwaSiteConfigStoreInterface } from '#cwa/storage/stores/site-config/site-config-store'
import { useCwaSiteConfig } from '#cwa/composables/public/useCwaSiteConfig'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type { SiteConfigChanges, SiteConfigParams } from '#cwa/types'

const REMOVED = Symbol('removed')

export interface SiteConfigSaveFailure {
  key: keyof SiteConfigParams
  error: unknown
}

export async function saveSiteConfig(
  cwaFetch: CwaFetch,
  store: CwaSiteConfigStoreInterface,
  userConfig: Partial<SiteConfigParams>,
  newConfig: SiteConfigChanges,
  loadConfig: () => Promise<unknown>,
): Promise<SiteConfigSaveFailure[]> {
  const { mergeConfig, processApiConfigValue, resolvedConfigToSiteConfig } = useCwaSiteConfig()
  const keys = Object.keys(newConfig) as (keyof SiteConfigParams)[]
  if (!store.serverConfig) {
    try {
      await loadConfig()
    }
    catch (error) {
      return keys.map(key => ({ key, error }))
    }
  }
  const stored = store.serverConfig!
  const changedKeys = keys.filter(key => newConfig[key] !== stored[key] && !(newConfig[key] === null && stored[key] === undefined))

  const outcomes = await Promise.allSettled(changedKeys.map((key) => {
    if (newConfig[key] === null) {
      const { method, headers } = cwaFetch.getRequestOptions('DELETE')
      return cwaFetch.fetch(`/_/site_config_parameters/${key}`, { method, headers: headers as Record<string, string> }).then((): typeof REMOVED => REMOVED)
    }
    const creating = stored[key] === undefined
    const method = creating ? 'POST' : 'PATCH'
    const value = typeof newConfig[key] === 'boolean' ? JSON.stringify(newConfig[key]) : newConfig[key]
    // @ts-expect-error Better typing for headers in this response from getRequestOptions
    return cwaFetch.fetch<CwaResource>(creating ? '/_/site_config_parameters' : `/_/site_config_parameters/${key}`, {
      ...cwaFetch.getRequestOptions(method),
      body: { key, value },
    })
  }))

  const failures: SiteConfigSaveFailure[] = []
  const saved: Partial<SiteConfigParams> = {}
  const removed: (keyof SiteConfigParams)[] = []
  outcomes.forEach((outcome, index) => {
    const key = changedKeys[index]!
    const value = outcome.status === 'fulfilled' ? outcome.value : undefined
    if (value === REMOVED) {
      removed.push(key)
      return
    }
    if (value === undefined) {
      failures.push({ key, error: outcome.status === 'rejected' ? outcome.reason : undefined })
      return
    }
    const savedKey = (value.key ?? key) as keyof SiteConfigParams
    saved[savedKey] = processApiConfigValue(value.value)
  })

  if (Object.keys(saved).length || removed.length) {
    const serverConfig: Partial<SiteConfigParams> = { ...store.serverConfig, ...saved }
    removed.forEach(key => delete serverConfig[key])
    const config = mergeConfig(userConfig, serverConfig)
    store.$patch({ serverConfig, config })
    updateSiteConfig(resolvedConfigToSiteConfig(config))
  }
  return failures
}
