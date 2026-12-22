// @vitest-environment node

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const runtimeConfig = vi.hoisted(() => ({ current: {} as Record<string, unknown> }))
vi.mock('nitropack/runtime', () => ({ useRuntimeConfig: () => runtimeConfig.current }))

const sent: { url: string, headers: Headers }[] = []

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (request: Request | URL | string, init?: RequestInit) => {
    const url = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url
    sent.push({ url, headers: new Headers(init?.headers ?? (request as Request).headers) })
    return new Response('{"@id":"/me"}', { headers: { 'content-type': 'application/ld+json' } })
  }))
})

afterEach(() => {
  sent.splice(0)
  vi.unstubAllGlobals()
})

async function fetchWith(config: Record<string, unknown>, cookie?: string, path = '/me') {
  runtimeConfig.current = config
  const { createCwaServerFetch } = await import('./cwa-server-fetch')
  const answer = await createCwaServerFetch({ cookie })(path)
  return { answer, request: sent[0]! }
}

describe('createCwaServerFetch, the API fetch for an app or package\'s own server code', () => {
  test.each([
    ['the private server API address first', { cwa: { apiUrl: 'http://php' }, public: { cwa: { apiUrl: 'https://api.public', apiUrlBrowser: 'https://api.browser' } } }, 'http://php/me'],
    ['then the public API address', { cwa: { apiUrl: '' }, public: { cwa: { apiUrl: 'https://api.public', apiUrlBrowser: 'https://api.browser' } } }, 'https://api.public/me'],
    ['then the browser\'s API address', { public: { cwa: { apiUrlBrowser: 'https://api.browser' } } }, 'https://api.browser/me'],
    ['and an address that never resolves when none is set', { public: {} }, 'https://api-url-not-set.invalid/me'],
  ])('asks %s', async (_name, config, url) => {
    const { request } = await fetchWith(config)

    expect(request.url).toBe(url)
  })

  test('sends the cookie it is given and the API\'s accept header, and reads the JSON-LD answer', async () => {
    const { answer, request } = await fetchWith({ cwa: { apiUrl: 'http://php' }, public: {} }, 'api_component=jwt; cwa_auth=1')

    expect(request.headers.get('cookie')).toBe('api_component=jwt; cwa_auth=1')
    expect(request.headers.get('accept')).toBe('application/ld+json,application/json')
    expect(answer).toEqual({ '@id': '/me' })
  })

  test('sends no cookie when it is given none', async () => {
    const { request } = await fetchWith({ cwa: { apiUrl: 'http://php' }, public: {} })

    expect(request.headers.has('cookie')).toBe(false)
  })

  test('sends a Request to the address it names', async () => {
    runtimeConfig.current = { cwa: { apiUrl: 'https://api.test/_api' }, public: {} }
    const { createCwaServerFetch } = await import('./cwa-server-fetch')
    await createCwaServerFetch({})(new Request('https://api.test/_api/me'))

    expect(sent[0]!.url).toBe('https://api.test/_api/me')
  })

  describe('with an API address that has a path prefix', () => {
    test.each([
      ['an IRI, which already starts with the prefix, goes to the API\'s origin', 'https://api.test/_api', '/_api/component/html_contents/1', 'https://api.test/_api/component/html_contents/1'],
      ['the prefix alone goes to the API\'s origin', 'https://api.test/_api', '/_api', 'https://api.test/_api'],
      ['a path without the prefix still goes under the API address', 'https://api.test/_api', '/me', 'https://api.test/_api/me'],
      ['a path that only starts with the prefix\'s letters still goes under the API address', 'https://api.test/_api', '/_apis/1', 'https://api.test/_api/_apis/1'],
      ['a prefix written with a trailing slash is the same prefix', 'https://api.test/_api/', '/_api/component/html_contents/1', 'https://api.test/_api/component/html_contents/1'],
      ['a bare-host API has no prefix to strip', 'https://api.test', '/component/html_contents/1', 'https://api.test/component/html_contents/1'],
      ['a bare-host API written with a slash has no prefix to strip', 'https://api.test/', '/component/html_contents/1', 'https://api.test/component/html_contents/1'],
    ])('%s', async (_name, apiUrl, path, url) => {
      const { request } = await fetchWith({ cwa: { apiUrl }, public: {} }, undefined, path)

      expect(request.url).toBe(url)
    })
  })

  test('#843 a hook passed with one request runs as well as its own, so an IRI still goes to the API\'s origin', async () => {
    runtimeConfig.current = { cwa: { apiUrl: 'https://api.test/_api' }, public: {} }
    const { createCwaServerFetch } = await import('./cwa-server-fetch')
    const onRequest = vi.fn()
    await createCwaServerFetch({})('/_api/component/html_contents/1', { onRequest })

    expect(onRequest).toHaveBeenCalledOnce()
    expect(sent[0]!.url).toBe('https://api.test/_api/component/html_contents/1')
  })

  test('#843 a list of hooks passed with one request all run as well as its own', async () => {
    runtimeConfig.current = { cwa: { apiUrl: 'https://api.test/_api' }, public: {} }
    const { createCwaServerFetch } = await import('./cwa-server-fetch')
    const first = vi.fn()
    const second = vi.fn()
    await createCwaServerFetch({})('/_api/component/html_contents/1', { onRequest: [first, second] })

    expect(first).toHaveBeenCalledOnce()
    expect(second).toHaveBeenCalledOnce()
    expect(sent[0]!.url).toBe('https://api.test/_api/component/html_contents/1')
  })

  describe('#843 the cookie is sent only to the API\'s own origin', () => {
    test.each([
      ['a path', '/me', 'https://api.test/_api/me'],
      ['an IRI', '/_api/me', 'https://api.test/_api/me'],
      ['an absolute address on the API\'s origin', 'https://api.test/elsewhere', 'https://api.test/elsewhere'],
      ['an address that starts with two slashes, which goes under the API address', '//api.test/me', 'https://api.test/_api//api.test/me'],
    ])('it is sent for %s', async (_name, path, url) => {
      const { request } = await fetchWith({ cwa: { apiUrl: 'https://api.test/_api' }, public: {} }, 'cwa_auth=1', path)

      expect(request.url).toBe(url)
      expect(request.headers.get('cookie')).toBe('cwa_auth=1')
    })

    test.each([
      ['another origin', 'https://other.example/x'],
      ['another origin in capitals', 'HTTPS://other.example/x'],
      ['another origin with no slashes', 'http:other.example/x'],
      ['the API\'s host on another scheme', 'http://api.test/x'],
      ['the API\'s host on another port', 'https://api.test:8443/x'],
      ['another origin with its scheme and no slashes, which the address check read as a path on the API', 'https:other.example/x'],
      ['another origin with its scheme and one slash', 'https:/other.example/x'],
      ['another origin with its scheme and a backslash', 'https:\\other.example/x'],
      ['another origin with its scheme in capitals and no slashes', 'HTTPS:other.example/x'],
    ])('it is not sent to %s', async (_name, path) => {
      const { request } = await fetchWith({ cwa: { apiUrl: 'https://api.test/_api' }, public: {} }, 'cwa_auth=1', path)

      expect(new URL(request.url).origin).not.toBe('https://api.test')
      expect(request.headers.has('cookie')).toBe(false)
    })

    test('it is not sent to another origin even when the request sets it itself', async () => {
      runtimeConfig.current = { cwa: { apiUrl: 'https://api.test/_api' }, public: {} }
      const { createCwaServerFetch } = await import('./cwa-server-fetch')
      await createCwaServerFetch({ cookie: 'cwa_auth=1' })('https://other.example/x', { headers: { cookie: 'cwa_auth=1' } })

      expect(sent[0]!.headers.has('cookie')).toBe(false)
    })

    test('it is not sent for a URL object to another origin, with an API that has no path prefix', async () => {
      runtimeConfig.current = { cwa: { apiUrl: 'https://api.test' }, public: {} }
      const { createCwaServerFetch } = await import('./cwa-server-fetch')
      await createCwaServerFetch({ cookie: 'cwa_auth=1' })(new URL('https://other.example/x') as never)

      expect(new URL(sent[0]!.url).origin).toBe('https://other.example')
      expect(sent[0]!.headers.has('cookie')).toBe(false)
    })

    test('it is not sent for a Request to another origin', async () => {
      runtimeConfig.current = { cwa: { apiUrl: 'https://api.test/_api' }, public: {} }
      const { createCwaServerFetch } = await import('./cwa-server-fetch')
      await createCwaServerFetch({ cookie: 'cwa_auth=1' })(new Request('https://other.example/x'))

      expect(sent[0]!.url).toBe('https://other.example/x')
      expect(sent[0]!.headers.has('cookie')).toBe(false)
    })
  })
})
