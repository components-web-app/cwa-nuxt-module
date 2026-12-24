// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi } from 'vitest'
import { FetchError } from 'ofetch'
import { ref } from 'vue'
import Auth from './auth'
import CwaFetch from '../fetcher/cwa-fetch'

function createAuth() {
  const cwaFetch = new CwaFetch('https://api.test/_api')
  const store = { useStore: () => ({ data: {} }) } as never
  const auth = new Auth(cwaFetch, {} as never, {} as never, {} as never, {} as never, store, store, store, ref('1') as never)
  return { auth, cwaFetch }
}

const requests = [
  { method: 'forgotPassword', path: '/password/reset/request/' },
  { method: 'resendVerifyEmail', path: '/resend-verify-email/' },
  { method: 'resendVerifyNewEmail', path: '/resend-verify-new-email/' },
] as const

describe.each(requests)('$method asks the API to send an email', ({ method, path }) => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('with one POST that has no body and no content type', async () => {
    const send = vi.fn(async (..._args: [string, RequestInit]) => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', send)

    await createAuth().auth[method]('a user@test.com')

    expect(send).toHaveBeenCalledOnce()
    const [url, options] = send.mock.calls[0]!
    expect(url).toBe(`https://api.test/_api${path}a%20user%40test.com`)
    expect(options.method).toBe('POST')
    expect(options.body).toBeUndefined()
    expect(new Headers(options.headers).has('content-type')).toBe(false)
    expect(options.credentials).toBe('include')
  })

  test.each([400, 429, 503])('and never sends it again after a %i, which the caller gets with its headers', async (status) => {
    const send = vi.fn(async () => new Response(null, { status, headers: { 'retry-after': '60' } }))
    vi.stubGlobal('fetch', send)

    const result = await createAuth().auth[method]('user')

    expect(send).toHaveBeenCalledOnce()
    expect(result).toBeInstanceOf(FetchError)
    expect(result.statusCode).toBe(status)
    expect(result.response.headers.get('retry-after')).toBe('60')
  })

  test('and a 401 still ends the session', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })))
    const { auth, cwaFetch } = createAuth()
    const unauthorised = vi.fn()
    cwaFetch.events.on('cwa:auth:session:unauthorized', unauthorised)

    await auth[method]('user')

    expect(unauthorised).toHaveBeenCalledOnce()
  })
})
