// createCwaServerFetch: an API fetch for server code, sent with the given cookie to the server's API address.
import type { $Fetch } from 'ofetch'
import { useRuntimeConfig } from 'nitropack/runtime'
import type { ApiUrlRuntimeConfig } from '../api/api-url'
import { resolveApiUrl } from '../api/api-url'
import { apiRequestBaseUrl, requestAddress, sentToOrigin } from '../api/api-request-base'
import { createFetchKeepingHooks } from '../api/fetch-hooks'

export function createCwaServerFetch(options: { cookie?: string }): $Fetch {
  const { url } = resolveApiUrl(useRuntimeConfig() as ApiUrlRuntimeConfig, true)
  const origin = new URL(url).origin
  return createFetchKeepingHooks({
    baseURL: url,
    headers: {
      accept: 'application/ld+json,application/json',
    },
    onRequest(ctx) {
      const request = requestAddress(ctx.request)
      ctx.options.baseURL = apiRequestBaseUrl(url, request)
      if (!sentToOrigin(request, ctx.options.baseURL, origin)) {
        ctx.options.headers.delete('cookie')
      }
      else if (options.cookie) {
        ctx.options.headers.set('cookie', options.cookie)
      }
    },
  })
}
