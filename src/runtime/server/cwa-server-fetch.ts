// createCwaServerFetch: an API fetch for server code, sent with the given cookie to the server's API address.
import { $fetch } from 'ofetch'
import type { $Fetch } from 'ofetch'
import { useRuntimeConfig } from 'nitropack/runtime'
import type { ApiUrlRuntimeConfig } from '../api/api-url'
import { resolveApiUrl } from '../api/api-url'
import { apiRequestBaseUrl } from '../api/api-request-base'

export function createCwaServerFetch(options: { cookie?: string }): $Fetch {
  const { url } = resolveApiUrl(useRuntimeConfig() as ApiUrlRuntimeConfig, true)
  return $fetch.create({
    baseURL: url,
    headers: {
      accept: 'application/ld+json,application/json',
      ...(options.cookie && { cookie: options.cookie }),
    },
    onRequest(ctx) {
      ctx.options.baseURL = apiRequestBaseUrl(url, typeof ctx.request === 'string' ? ctx.request : ctx.request.url)
    },
  })
}
