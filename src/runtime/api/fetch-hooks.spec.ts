// @vitest-environment node

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { FetchContext } from 'ofetch'
import { createFetchKeepingHooks } from './fetch-hooks'

const sent: string[] = []

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (request: Request | string) => {
    sent.push(typeof request === 'string' ? request : request.url)
    return new Response('{}', { status: sent.length === 1 && String(request).endsWith('/flaky') ? 503 : 200, headers: { 'content-type': 'application/json' } })
  }))
})

afterEach(() => {
  sent.splice(0)
  vi.unstubAllGlobals()
})

describe('createFetchKeepingHooks (#843)', () => {
  test.each(['onRequest', 'onResponse'] as const)('its own %s still runs when a request passes that hook as undefined', async (name) => {
    const own = vi.fn()
    await createFetchKeepingHooks({ baseURL: 'https://api.test', [name]: own })('/x', { [name]: undefined })

    expect(own).toHaveBeenCalledOnce()
  })

  test.each(['onRequest', 'onResponse'] as const)('its own %s runs as well as one a request passes', async (name) => {
    const own = vi.fn()
    const theirs = vi.fn()
    await createFetchKeepingHooks({ baseURL: 'https://api.test', [name]: own })('/x', { [name]: theirs })

    expect(own).toHaveBeenCalledOnce()
    expect(theirs).toHaveBeenCalledOnce()
  })

  test.each(['onRequestError', 'onResponseError'] as const)('its own %s runs as well as one a request passes', async (name) => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (name === 'onRequestError') {
        throw new TypeError('offline')
      }
      return new Response(null, { status: 404 })
    }))
    const own = vi.fn()
    const theirs = vi.fn()
    await createFetchKeepingHooks({ baseURL: 'https://api.test', retry: 0, [name]: own })('/x', { [name]: theirs }).catch(() => undefined)

    expect(own).toHaveBeenCalledOnce()
    expect(theirs).toHaveBeenCalledOnce()
  })

  test('raw keeps its own hooks too', async () => {
    const own = vi.fn()
    const theirs = vi.fn()
    await createFetchKeepingHooks({ baseURL: 'https://api.test', onRequest: own }).raw('/x', { onRequest: [theirs] })

    expect(own).toHaveBeenCalledOnce()
    expect(theirs).toHaveBeenCalledOnce()
  })

  test('an instance created from it keeps both its hooks and the new instance\'s', async () => {
    const own = vi.fn()
    const created = vi.fn()
    const theirs = vi.fn()
    await createFetchKeepingHooks({ baseURL: 'https://api.test', onRequest: own }).create({ onRequest: created })('/x', { onRequest: theirs })

    expect(own).toHaveBeenCalledOnce()
    expect(created).toHaveBeenCalledOnce()
    expect(theirs).toHaveBeenCalledOnce()
  })

  test('its own onRequest runs last, so it decides on the request a request\'s own hook leaves', async () => {
    const seen: string[] = []
    await createFetchKeepingHooks({
      baseURL: 'https://api.test',
      onRequest: (ctx: FetchContext) => {
        seen.push(String(ctx.request))
      },
    })('/x', {
      onRequest: (ctx: FetchContext) => {
        ctx.request = '/y'
      },
    })

    expect(seen).toEqual(['/y'])
    expect(sent).toEqual(['https://api.test/y'])
  })

  test('its own onResponse runs first, so it sees the answer before a request\'s own hook', async () => {
    const order: string[] = []
    await createFetchKeepingHooks({ baseURL: 'https://api.test', onResponse: () => void order.push('own') })('/x', { onResponse: () => void order.push('theirs') })

    expect(order).toEqual(['own', 'theirs'])
  })

  test('every hook runs once for each attempt, retries included', async () => {
    const own = vi.fn()
    const theirs = vi.fn()
    await createFetchKeepingHooks({ baseURL: 'https://api.test', retry: 1, retryDelay: 0, onRequest: own })('/flaky', { onRequest: theirs })

    expect(sent).toHaveLength(2)
    expect(own).toHaveBeenCalledTimes(2)
    expect(theirs).toHaveBeenCalledTimes(2)
  })
})
