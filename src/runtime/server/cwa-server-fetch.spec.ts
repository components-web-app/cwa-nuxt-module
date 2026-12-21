// @vitest-environment node

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const runtimeConfig = vi.hoisted(() => ({ current: {} as Record<string, unknown> }))
vi.mock('nitropack/runtime', () => ({ useRuntimeConfig: () => runtimeConfig.current }))

const sent: { url: string, headers: Headers }[] = []

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (request: Request | string, init?: RequestInit) => {
    const url = typeof request === 'string' ? request : request.url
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
})
