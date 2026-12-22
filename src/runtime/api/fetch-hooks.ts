// An ofetch instance whose own hooks still run when a request passes hooks of its own.
import { $fetch } from 'ofetch'
import type { $Fetch, FetchHooks, FetchOptions, FetchRequest } from 'ofetch'

const RESPONSE_HOOKS = ['onRequestError', 'onResponse', 'onResponseError'] as const

function list<T>(hooks: T | T[] | undefined): T[] {
  return hooks === undefined ? [] : Array.isArray(hooks) ? hooks : [hooks]
}

export function createFetchKeepingHooks(defaults: FetchOptions): $Fetch {
  const created = $fetch.create(defaults)

  function withOwnHooks<O extends FetchOptions>(options?: O): O | undefined {
    if (!options) {
      return options
    }
    const hooks: FetchHooks = {}
    if ('onRequest' in options && defaults.onRequest) {
      hooks.onRequest = [...list(options.onRequest), ...list(defaults.onRequest)]
    }
    for (const name of RESPONSE_HOOKS) {
      if (name in options && defaults[name]) {
        hooks[name] = [...list(defaults[name]), ...list(options[name])] as never
      }
    }
    return { ...options, ...hooks }
  }

  const fetch = ((request: FetchRequest, options?: FetchOptions) => created(request, withOwnHooks(options))) as $Fetch
  fetch.raw = ((request: FetchRequest, options?: FetchOptions) => created.raw(request, withOwnHooks(options))) as $Fetch['raw']
  fetch.native = created.native
  fetch.create = more => createFetchKeepingHooks({ ...defaults, ...withOwnHooks(more) })
  return fetch
}
