// The ofetch wrapper for every API request, with cookies, write headers, held writes and 401 handling.
import type { $Fetch } from 'ofetch'
import type { RequestHeaders } from 'h3'
import { useProcess } from '../../utils/process'
import type { ApiCacheDirectives } from '../site/http-cache'
import { mergeCacheDirectives, readResponseCacheDirectives } from '../site/http-cache'
import { apiRequestBaseUrl, requestAddress, sentToOrigin } from '../api-request-base'
import { createFetchKeepingHooks } from '../fetch-hooks'
import { useRequestHeaders } from '#imports'

declare module 'ofetch' {
  interface FetchOptions {
    background?: boolean
    withoutWriteHeaders?: boolean
    withoutSessionHandlers?: boolean
  }
}

export const BACKGROUND_HEADER = 'x-cwa-background'

interface RequestOptions {
  headers: Partial<RequestHeaders>
  method: 'POST' | 'PATCH' | 'DELETE'
}

function isSignInPath(request: string, base: URL) {
  const prefix = base.pathname.replace(/\/$/, '')
  const path = new URL(request, base.origin).pathname
  return /^\/(?:login|logout|2fa|sso)(?:\/|$)/.test(prefix && path.startsWith(`${prefix}/`) ? path.slice(prefix.length) : path)
}

// todo: this is just a utils export of 'fetch' we shouldn't be using a class for this.
export default class CwaFetch {
  public readonly fetch: $Fetch

  private readonly cacheState: ApiCacheDirectives = { storable: true, sharedMaxAge: undefined }

  private readonly unauthorised = new Set<() => void>()

  private readonly enrolmentRequired = new Set<() => void>()

  private readonly writes: { held?: Promise<void> } = {}

  private readonly writeHeaders: Record<string, string> = {}

  private readonly activity = { at: 0 }

  constructor(baseURL: string) {
    const { isServer } = useProcess()
    const requestCookie = isServer ? useRequestHeaders(['cookie']).cookie : undefined
    const cacheState = this.cacheState
    const unauthorised = this.unauthorised
    const enrolmentRequired = this.enrolmentRequired
    const writeHeaders = this.writeHeaders
    const writes = this.writes
    const activity = this.activity

    this.fetch = createFetchKeepingHooks({
      baseURL,
      retryDelay: 200,
      headers: {
        accept: 'application/ld+json,application/json',
      },
      credentials: 'include',
      onRequest(ctx) {
        const baseUrlObj = new URL(baseURL)
        const request = requestAddress(ctx.request)
        ctx.options.baseURL = apiRequestBaseUrl(baseURL, request)

        requestCookie && sentToOrigin(request, ctx.options.baseURL, baseUrlObj.origin) && ctx.options.headers.append('cookie', requestCookie)
        if (ctx.options.background) {
          ctx.options.headers.set(BACKGROUND_HEADER, '1')
        }
        else {
          activity.at = Date.now()
        }
        if (ctx.options.method && ctx.options.method !== 'GET') {
          for (const name in ctx.options.withoutWriteHeaders ? {} : writeHeaders) {
            ctx.options.headers.set(name, writeHeaders[name]!)
          }
          if (writes.held && !isSignInPath(typeof ctx.request === 'string' ? ctx.request : ctx.request.url, baseUrlObj)) {
            return writes.held
          }
        }
      },
      onResponse(ctx) {
        if (!isServer) {
          if (ctx.options.withoutSessionHandlers) {
            return
          }
          if (ctx.response.status === 401) {
            unauthorised.forEach(handler => handler())
          }
          else if (ctx.response.status === 403 && ctx.response._data?.reason === 'two_factor_enrolment_required' && !isSignInPath(typeof ctx.request === 'string' ? ctx.request : ctx.request.url, new URL(baseURL))) {
            enrolmentRequired.forEach(handler => handler())
          }
          return
        }
        if (ctx.response.status >= 400 && ctx.response.status < 500) {
          return
        }
        const merged = mergeCacheDirectives(cacheState, readResponseCacheDirectives(ctx.response.headers))
        cacheState.storable = merged.storable
        cacheState.sharedMaxAge = merged.sharedMaxAge
      },
    })
  }

  public onUnauthorised(handler: () => void) {
    this.unauthorised.add(handler)
    return () => {
      this.unauthorised.delete(handler)
    }
  }

  /** @internal */
  public onEnrolmentRequired(handler: () => void) {
    this.enrolmentRequired.add(handler)
    return () => {
      this.enrolmentRequired.delete(handler)
    }
  }

  /** @internal */
  public setWriteHeader(name: string, value: string) {
    this.writeHeaders[name] = value
    return () => {
      this.writeHeaders[name] === value && delete this.writeHeaders[name]
    }
  }

  /** @internal */
  public get lastUserRequestAt() {
    return this.activity.at
  }

  /** @internal */
  public holdWrites(until?: Promise<void>) {
    this.writes.held = until
  }

  /** @internal */
  public get writesHeld() {
    return !!this.writes.held
  }

  public markUnstorable() {
    this.cacheState.storable = false
  }

  public get httpCacheState(): ApiCacheDirectives {
    return { ...this.cacheState }
  }

  public getRequestOptions(method: 'POST' | 'PATCH' | 'DELETE'): RequestOptions {
    const headers: {
      'accept': string
      'path'?: string
      'content-type'?: string
    } = {
      accept: 'application/ld+json,application/json',
    }
    headers['content-type'] = method === 'PATCH' ? 'application/merge-patch+json' : 'application/ld+json'
    return {
      method,
      headers,
    }
  }
}
