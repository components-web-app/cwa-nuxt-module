// Creates the server's fetcher for the API, with the module's options.
import { $fetch } from 'ofetch'
import { useRuntimeConfig } from 'nitropack/runtime'
import { options } from '#cwa-server-options'
import type { ApiUrlRuntimeConfig } from '#cwa/api/api-url'
import { resolveApiUrl } from '#cwa/api/api-url'

export const createApiFetcher = () => {
  const { url } = resolveApiUrl(useRuntimeConfig() as ApiUrlRuntimeConfig, true)
  const fetcher = $fetch.create({
    baseURL: url,
    headers: {
      accept: 'application/ld+json,application/json',
    },
    credentials: 'include',
  })
  return {
    fetcher,
    options,
  }
}
