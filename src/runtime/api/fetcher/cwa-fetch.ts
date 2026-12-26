// The ofetch wrapper for every API request, with cookies, write headers, held writes and 401 handling.
import type { $Fetch, FetchOptions, FetchRequest, FetchResponse } from 'ofetch'
import type { RequestHeaders } from 'h3'
import { useProcess } from '../../utils/process'
import type { ApiCacheDirectives } from '../site/http-cache'
import { mergeCacheDirectives, readResponseCacheDirectives } from '../site/http-cache'
import { apiRequestBaseUrl, requestAddress, sentToOrigin } from '../api-request-base'
import { createFetchKeepingHooks } from '../fetch-hooks'
import { useRequestHeaders } from '#imports'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'
import type { CwaApiFailureKind, CwaApiRequestFailure } from '#cwa/events/event-map'

declare module 'ofetch' {
  interface FetchOptions {
    background?: boolean
    withoutWriteHeaders?: boolean
    withoutSessionHandlers?: boolean
    primary?: boolean
    handledByCaller?: boolean
  }
}

export const BACKGROUND_HEADER = 'x-cwa-background'

interface RequestOptions {
  headers: Partial<RequestHeaders>
  method: 'POST' | 'PATCH' | 'DELETE'
}

function apiPath(request: string, base: URL) {
  const prefix = base.pathname.replace(/\/$/, '')
  const path = new URL(request, base.origin).pathname
  return prefix && path.startsWith(`${prefix}/`) ? path.slice(prefix.length) : path
}

function isSignInPath(request: string, base: URL) {
  return /^\/(?:login|logout|2fa|sso)(?:\/|$)/.test(apiPath(request, base))
}

const HOLDS_SECRETS = /^\/(login|2fa|sso|_\/assistant_authorization_requests)(\/|$)|\/export$/

const RETRYABLE_STATUSES = [429, 502, 503, 504]

interface RequestError {
  name?: string
  message?: string
  statusCode?: number
  data?: { 'detail'?: string, 'hydra:description'?: string } | unknown
  cause?: { name?: string }
}

function failureKind(error: RequestError): CwaApiFailureKind {
  const status = error.statusCode
  if (!status) {
    return error.cause?.name === 'TimeoutError' || error.name === 'TimeoutError' ? 'timeout' : 'network'
  }
  if (status === 412) {
    return 'precondition'
  }
  if (status === 422) {
    return 'violation'
  }
  return status >= 500 ? 'server' : 'invalid'
}

function failureOf(error: RequestError, request: FetchRequest, options: FetchOptions | undefined): CwaApiRequestFailure {
  const path = requestAddress(request)
  const kind = failureKind(error)
  const data = error.data as { 'detail'?: string, 'hydra:description'?: string } | undefined
  return {
    method: (options?.method ?? 'GET').toUpperCase(),
    iri: path.split('?')[0],
    path,
    ...(options?.primary ? { primary: true } : {}),
    kind,
    ...(error.statusCode ? { status: error.statusCode } : {}),
    retryable: kind === 'network' || kind === 'timeout' || RETRYABLE_STATUSES.includes(error.statusCode ?? 0),
    message: data?.detail ?? data?.['hydra:description'] ?? error.message ?? '',
    ...(error.data !== undefined ? { body: error.data } : {}),
  }
}

function wasCancelled(error: RequestError, options: FetchOptions | undefined) {
  return !!options?.signal?.aborted || error.name === 'AbortError' || error.cause?.name === 'AbortError'
}

function answeredResponse(value: unknown): FetchResponse<unknown> {
  return Object.assign(new Response(null, { status: 200 }), { _data: value })
}

function withEvents(fetch: $Fetch, base: URL, events: CwaEvents, answered: () => void): $Fetch {
  async function send(request: FetchRequest, options: FetchOptions | undefined): Promise<FetchResponse<unknown>> {
    try {
      const response = await fetch.raw(request, options as never)
      if (events.listens('cwa:api:request:succeeded')) {
        const path = requestAddress(request)
        const bare = path.split('?')[0]!
        const secret = HOLDS_SECRETS.test(apiPath(bare, base))
        events.tell('cwa:api:request:succeeded', {
          method: (options?.method ?? 'GET').toUpperCase(),
          iri: (secret ? undefined : (response._data as { '@id'?: string } | undefined)?.['@id']) ?? bare,
          path,
          status: response.status,
          ...(secret ? {} : { resource: response._data }),
        })
      }
      return response
    }
    catch (error) {
      if (options?.handledByCaller || wasCancelled(error as RequestError, options) || !events.listens('cwa:api:request:failed')) {
        throw error
      }
      const failure = failureOf(error as RequestError, request, options)
      if (failure.kind === 'precondition') {
        throw error
      }
      const answer = await events.ask('cwa:api:request:failed', failure)
      if (!answer) {
        throw error
      }
      answered()
      return answeredResponse(answer.response)
    }
  }
  const sent = ((request: FetchRequest, options?: FetchOptions) => send(request, options).then(response => response._data)) as $Fetch
  sent.raw = ((request: FetchRequest, options?: FetchOptions) => send(request, options)) as $Fetch['raw']
  sent.native = fetch.native
  sent.create = fetch.create
  return sent
}

// todo: this is just a utils export of 'fetch' we shouldn't be using a class for this.
export default class CwaFetch {
  public readonly fetch: $Fetch

  private readonly cacheState: ApiCacheDirectives = { storable: true, sharedMaxAge: undefined }

  private readonly writes: { held?: Promise<void> } = {}

  private readonly writeHeaders: Record<string, string> = {}

  private readonly activity = { at: 0 }

  constructor(baseURL: string, /** @internal */ public readonly events = new CwaEvents(CWA_EVENTS)) {
    const { isServer } = useProcess()
    const requestCookie = isServer ? useRequestHeaders(['cookie']).cookie : undefined
    const cacheState = this.cacheState
    const writeHeaders = this.writeHeaders
    const writes = this.writes
    const activity = this.activity

    this.fetch = withEvents(createFetchKeepingHooks({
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
            events.tell('cwa:auth:session:unauthorized', undefined)
          }
          else if (ctx.response.status === 403 && ctx.response._data?.reason === 'two_factor_enrolment_required' && !isSignInPath(typeof ctx.request === 'string' ? ctx.request : ctx.request.url, new URL(baseURL))) {
            events.tell('cwa:auth:2fa:setup-required', undefined)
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
    }), new URL(baseURL), events, () => {
      if (isServer) {
        cacheState.storable = false
      }
    })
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
