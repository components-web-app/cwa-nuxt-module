// @vitest-environment nuxt

import { afterEach, describe, expect, test, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { FetchError } from 'ofetch'
import * as processComposables from '#cwa/utils/process'
import CwaFetch from './cwa-fetch'

mockNuxtImport('useRequestHeaders', () => () => ({}))

function answer(status: number, body: unknown = {}) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })))
}

function client() {
  vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: false, isClient: true })
  return new CwaFetch('https://api.test/_api')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('cwa:api:request:failed', () => {
  test('is asked before the caller rejects, naming the request and what went wrong', async () => {
    answer(422, { detail: 'title: This value should not be blank.', violations: [] })
    const cwaFetch = client()
    const order: string[] = []
    const failed = vi.fn(() => {
      order.push('asked')
    })
    cwaFetch.events.on('cwa:api:request:failed', failed)

    await cwaFetch.fetch('/component/titles/1?published=false', { method: 'patch', body: {} }).catch(() => order.push('rejected'))

    expect(order).toEqual(['asked', 'rejected'])
    expect(failed).toHaveBeenCalledExactlyOnceWith({
      method: 'PATCH',
      iri: '/component/titles/1',
      path: '/component/titles/1?published=false',
      kind: 'violation',
      status: 422,
      retryable: false,
      message: 'title: This value should not be blank.',
      body: { detail: 'title: This value should not be blank.', violations: [] },
    })
  })

  test.each([
    [400, 'invalid', false],
    [404, 'invalid', false],
    [429, 'invalid', true],
    [500, 'server', false],
    [503, 'server', true],
  ])('a %s is %s, retryable %s', async (status, kind, retryable) => {
    answer(status)
    const cwaFetch = client()
    const failed = vi.fn()
    cwaFetch.events.on('cwa:api:request:failed', failed)

    await cwaFetch.fetch('/x', { retry: 0 }).catch(() => undefined)

    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ kind, status, retryable }))
  })

  test('a 412 asks nothing, as the module turns it into a conflict and the save still failed', async () => {
    answer(412, { '@id': '/x' })
    const cwaFetch = client()
    const failed = vi.fn(() => ({ response: { '@id': '/x' } }))
    cwaFetch.events.on('cwa:api:request:failed', failed)

    await expect(cwaFetch.fetch('/x', { method: 'PATCH', body: {}, retry: 0 })).rejects.toMatchObject({ statusCode: 412 })
    expect(failed).not.toHaveBeenCalled()
  })

  test('no answer at all is a network failure that can be tried again', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }))
    const cwaFetch = client()
    const failed = vi.fn()
    cwaFetch.events.on('cwa:api:request:failed', failed)

    await expect(cwaFetch.fetch('/x', { retry: 0 })).rejects.toBeInstanceOf(FetchError)

    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ kind: 'network', retryable: true }))
    expect(failed.mock.calls[0]![0]).not.toHaveProperty('status')
  })

  test('the primary fetch says so', async () => {
    answer(500)
    const cwaFetch = client()
    const failed = vi.fn()
    cwaFetch.events.on('cwa:api:request:failed', failed)

    await cwaFetch.fetch.raw('/_/routes//', { primary: true, retry: 0 }).catch(() => undefined)

    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ primary: true }))
  })

  test('an answer of { response } resolves the request with it, for fetch and fetch.raw', async () => {
    answer(503)
    const cwaFetch = client()
    cwaFetch.events.on('cwa:api:request:failed', () => ({ response: { '@id': '/offline' } }))

    await expect(cwaFetch.fetch('/x', { retry: 0 })).resolves.toEqual({ '@id': '/offline' })
    const raw = await cwaFetch.fetch.raw('/x', { retry: 0 })
    expect(raw._data).toEqual({ '@id': '/offline' })
    expect(raw.status).toBe(200)
  })

  test('with no answer the failure stands, and nothing retries the request', async () => {
    answer(500)
    const cwaFetch = client()
    cwaFetch.events.on('cwa:api:request:failed', () => undefined)

    await expect(cwaFetch.fetch('/x', { method: 'POST', body: {} })).rejects.toMatchObject({ statusCode: 500 })
    expect(fetch).toHaveBeenCalledOnce()
  })

  test('a request whose caller handles its own failure, or that was cancelled, asks nothing', async () => {
    answer(500)
    const cwaFetch = client()
    const failed = vi.fn(() => ({ response: 'taken' }))
    cwaFetch.events.on('cwa:api:request:failed', failed)

    await expect(cwaFetch.fetch('/x', { handledByCaller: true, retry: 0 })).rejects.toMatchObject({ statusCode: 500 })
    const controller = new AbortController()
    controller.abort()
    await expect(cwaFetch.fetch('/x', { signal: controller.signal, retry: 0 })).rejects.toBeDefined()

    expect(failed).not.toHaveBeenCalled()
  })
})

describe('an answered failure during the server render', () => {
  function serverClient() {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: true, isClient: false })
    return new CwaFetch('https://api.test/_api')
  }

  test('makes the render unstorable, as the page holds what the listener gave, not what the API said', async () => {
    answer(404, { detail: 'Not Found' })
    const cwaFetch = serverClient()
    cwaFetch.events.on('cwa:api:request:failed', () => ({ response: { '@id': '/x', 'title': 'Stale' } }))

    await expect(cwaFetch.fetch('/x', { retry: 0 })).resolves.toEqual({ '@id': '/x', 'title': 'Stale' })

    expect(cwaFetch.httpCacheState.storable).toBe(false)
  })

  test('leaves it storable when no listener answers, and in the browser', async () => {
    answer(404, { detail: 'Not Found' })
    const unanswered = serverClient()
    unanswered.events.on('cwa:api:request:failed', () => undefined)
    await unanswered.fetch('/x', { retry: 0 }).catch(() => undefined)

    const browser = client()
    browser.events.on('cwa:api:request:failed', () => ({ response: {} }))
    await browser.fetch('/x', { retry: 0 })

    expect([unanswered.httpCacheState.storable, browser.httpCacheState.storable]).toEqual([true, true])
  })
})

describe('cwa:api:request:succeeded', () => {
  test('is told with the stored resource, its IRI and the status', async () => {
    answer(201, { '@id': '/component/titles/2', 'title': 'Hi' })
    const cwaFetch = client()
    const succeeded = vi.fn()
    cwaFetch.events.on('cwa:api:request:succeeded', succeeded)

    await cwaFetch.fetch('/component/titles', { method: 'POST', body: {} })
    await cwaFetch.fetch.raw('/component/titles/2')

    expect(succeeded.mock.calls).toEqual([
      [{ method: 'POST', iri: '/component/titles/2', path: '/component/titles', status: 201, resource: { '@id': '/component/titles/2', 'title': 'Hi' } }],
      [{ method: 'GET', iri: '/component/titles/2', path: '/component/titles/2', status: 201, resource: { '@id': '/component/titles/2', 'title': 'Hi' } }],
    ])
  })

  test.each(['/login', '/2fa', '/2fa/totp', '/2fa/recovery_codes?x=1', '/me/export', '/users/0b6f/export', '/_/audit_log_entries/export', '/_/assistant_authorization_requests/0b6f', '/_/assistant_authorization_requests/0b6f/decision', '/sso/google/link', '/sso/google/reauthenticate', 'https://api.test/_api/login', '/_api/2fa/totp', 'https://api.test/_api/sso/google/link'])('is told without the body for %s, which can hold a secret or someone\'s data', async (path) => {
    answer(200, { '@id': '/me', 'secret': 'JBSWY3DPEHPK3PXP' })
    const cwaFetch = client()
    const succeeded = vi.fn()
    cwaFetch.events.on('cwa:api:request:succeeded', succeeded)

    await cwaFetch.fetch(path, { method: 'POST', body: {} })

    expect(succeeded).toHaveBeenCalledExactlyOnceWith({ method: 'POST', iri: path.split('?')[0], path, status: 200 })
  })

  test.each(['/me', '/2factor', '/users/0b6f', '/me/exports', '/component/login', '/component/sso', '/_/assistant_connections', 'https://api.test/_api/me', '/_api/component/login'])('still carries the body for %s', async (path) => {
    answer(200, { '@id': '/x' })
    const cwaFetch = client()
    const succeeded = vi.fn()
    cwaFetch.events.on('cwa:api:request:succeeded', succeeded)

    await cwaFetch.fetch(path)

    expect(succeeded.mock.calls[0]![0]).toMatchObject({ resource: { '@id': '/x' } })
  })
})
