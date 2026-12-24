// @vitest-environment nuxt

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import * as processComposables from '#cwa/utils/process'
import CwaFetch from './cwa-fetch'

mockNuxtImport('useRequestHeaders', () => () => ({ cookie: 'cwa_auth=1' }))

const sent: { url: string, headers: Headers }[] = []

function answer(status: number, headers: Record<string, string> = {}, body: unknown = {}) {
  vi.stubGlobal('fetch', vi.fn(async (request: Request | string, init?: RequestInit) => {
    sent.push({ url: typeof request === 'string' ? request : request.url, headers: new Headers(init?.headers) })
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
  }))
}

function on(side: 'server' | 'client') {
  vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: side === 'server', isClient: side === 'client' })
  return new CwaFetch('https://api.test/_api')
}

beforeEach(() => {
  answer(200)
})

afterEach(() => {
  sent.splice(0)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('on the server, CwaFetch sends the visitor\'s cookie only to the API\'s own origin', () => {
  test.each([
    ['a path', '/me'],
    ['an IRI', '/_api/me'],
    ['an absolute address on the API\'s origin', 'https://api.test/elsewhere'],
  ])('it is sent for %s', async (_name, path) => {
    await on('server').fetch(path)

    expect(new URL(sent[0]!.url).origin).toBe('https://api.test')
    expect(sent[0]!.headers.get('cookie')).toBe('cwa_auth=1')
  })

  test.each([
    ['another origin', 'https://other.example/x'],
    ['another origin with its scheme and no slashes', 'https:other.example/x'],
    ['the API\'s host on another port', 'https://api.test:8443/x'],
  ])('it is not sent to %s', async (_name, path) => {
    await on('server').fetch(path)

    expect(new URL(sent[0]!.url).origin).not.toBe('https://api.test')
    expect(sent[0]!.headers.has('cookie')).toBe(false)
  })
})

describe('CwaFetch keeps its own hooks when a request passes its own (#843)', () => {
  test('an IRI still goes to the API\'s origin, with the request cookie, and the request\'s onRequest runs', async () => {
    const cwaFetch = on('server')
    const onRequest = vi.fn()
    await cwaFetch.fetch('/_api/component/html_contents/1', { onRequest })

    expect(onRequest).toHaveBeenCalledOnce()
    expect(sent[0]!.url).toBe('https://api.test/_api/component/html_contents/1')
    expect(sent[0]!.headers.get('cookie')).toBe('cwa_auth=1')
  })

  test('a held write still waits when the request passes its own onRequest', async () => {
    const cwaFetch = on('client')
    let release!: () => void
    cwaFetch.holdWrites(new Promise<void>((resolve) => {
      release = resolve
    }))
    const write = cwaFetch.fetch('/component/html_contents/1', { method: 'PATCH', body: {}, onRequest: vi.fn() })
    await new Promise(resolve => setTimeout(resolve))

    expect(sent).toHaveLength(0)
    release()
    await write
    expect(sent).toHaveLength(1)
  })

  test('a 401 in the browser still reaches the session-end handler, and the request\'s onResponse runs', async () => {
    answer(401)
    const cwaFetch = on('client')
    const sessionEnd = vi.fn()
    cwaFetch.events.on('cwa:auth:session:unauthorized', sessionEnd)
    const onResponse = vi.fn()
    await cwaFetch.fetch('/me', { onResponse }).catch(() => undefined)

    expect(onResponse).toHaveBeenCalledOnce()
    expect(sessionEnd).toHaveBeenCalledOnce()
  })

  test('a request that handles its own session end says so, and its 401 reaches no handler', async () => {
    answer(401)
    const cwaFetch = on('client')
    const sessionEnd = vi.fn()
    cwaFetch.events.on('cwa:auth:session:unauthorized', sessionEnd)
    await cwaFetch.fetch('/_/realtime', { method: 'POST', withoutSessionHandlers: true }).catch(() => undefined)

    expect(sessionEnd).not.toHaveBeenCalled()
  })

  test('a request that handles its own session end says so, and its two-factor setup 403 reaches no handler', async () => {
    answer(403, {}, { reason: 'two_factor_enrolment_required' })
    const cwaFetch = on('client')
    const enrol = vi.fn()
    cwaFetch.events.on('cwa:auth:2fa:setup-required', enrol)
    await cwaFetch.fetch('/_/realtime', { method: 'POST', withoutSessionHandlers: true }).catch(() => undefined)
    expect(enrol).not.toHaveBeenCalled()

    await cwaFetch.fetch('/_/realtime', { method: 'POST' }).catch(() => undefined)
    expect(enrol).toHaveBeenCalledOnce()
  })

  test('a no-store answer on the server still makes the render unstorable when the request passes its own onResponse', async () => {
    answer(200, { 'cache-control': 'no-store' })
    const cwaFetch = on('server')
    const onResponse = vi.fn()
    await cwaFetch.fetch('/me', { onResponse })

    expect(onResponse).toHaveBeenCalledOnce()
    expect(cwaFetch.httpCacheState.storable).toBe(false)
  })
})
