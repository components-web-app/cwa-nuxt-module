// @vitest-environment nuxt

import { beforeEach, describe, expect, test, vi } from 'vitest'
import { $fetch } from 'ofetch'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import * as processComposables from '#cwa/utils/process'
import CwaFetch from './cwa-fetch'

function listenTo(cwaFetch: CwaFetch, name: 'cwa:auth:session:unauthorized' | 'cwa:auth:2fa:setup-required', handler: () => void) {
  return cwaFetch.events.on(name, handler)
}

vi.mock('ofetch')

const mockUseRequestHeaders = vi.hoisted(() => vi.fn(() => ({}) as Record<string, string | undefined>))
mockNuxtImport('useRequestHeaders', () => mockUseRequestHeaders)

describe('Create a fetch instances with defaults', () => {
  test('Correct defaults are set on fetch', () => {
    const created = Object.assign(vi.fn(), { raw: vi.fn(async () => ({ _data: undefined })) })
    // @ts-expect-error mocked
    vi.spyOn($fetch, 'create').mockReturnValue(created)
    const cwaFetch = new CwaFetch('https://my-api')
    expect($fetch.create).toBeCalledWith(
      expect.objectContaining({
        baseURL: 'https://my-api',
        headers: {
          accept: 'application/ld+json,application/json',
        },
        credentials: 'include',
      }))
    void cwaFetch.fetch('/me')
    expect(created.raw).toHaveBeenCalledWith('/me', undefined)
  })
})

describe('CwaFetch -> getRequestOptions', () => {
  // @ts-expect-error mocked
  vi.spyOn($fetch, 'create').mockReturnValue(vi.fn())

  test.each([
    { method: 'POST' as const, expectedContentType: 'application/ld+json' },
    { method: 'DELETE' as const, expectedContentType: 'application/ld+json' },
    { method: 'PATCH' as const, expectedContentType: 'application/merge-patch+json' },
  ])('$method returns correct headers', ({ method, expectedContentType }) => {
    const cwaFetch = new CwaFetch('https://my-api')
    const opts = cwaFetch.getRequestOptions(method)
    expect(opts.method).toBe(method)
    expect(opts.headers['accept']).toBe('application/ld+json,application/json')
    expect(opts.headers['content-type']).toBe(expectedContentType)
  })
})

describe('CwaFetch -> server-side cookie forwarding', () => {
  const createRequestCtx = () => ({
    request: '/_/routes//',
    options: { headers: new Headers() },
  })

  function captureOnRequest() {
    // @ts-expect-error mocked
    const createSpy = vi.spyOn($fetch, 'create').mockReturnValue(vi.fn())
    void new CwaFetch('https://my-api')
    return createSpy.mock.calls[0][0].onRequest
  }

  function contextIsLost() {
    mockUseRequestHeaders.mockImplementation(() => {
      throw new Error('[nuxt] instance unavailable')
    })
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('captures the request cookie at construction and still forwards it once the Nuxt context is gone', () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })
    mockUseRequestHeaders.mockReturnValue({ cookie: 'api_component=jwt; cwa_auth=1' })

    const onRequest = captureOnRequest()

    expect(mockUseRequestHeaders).toHaveBeenCalledWith(['cookie'])
    expect(mockUseRequestHeaders).toHaveBeenCalledTimes(1)

    contextIsLost()

    const ctx = createRequestCtx()
    expect(() => onRequest(ctx)).not.toThrow()
    expect(ctx.options.headers.get('cookie')).toBe('api_component=jwt; cwa_auth=1')
    expect(mockUseRequestHeaders).toHaveBeenCalledTimes(1)
  })

  test('forwards the captured cookie on every request from the same instance, including ofetch retries', () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })
    mockUseRequestHeaders.mockReturnValue({ cookie: 'api_component=jwt' })

    const onRequest = captureOnRequest()
    contextIsLost()

    for (const _attempt of [1, 2]) {
      const ctx = createRequestCtx()
      onRequest(ctx)
      expect(ctx.options.headers.get('cookie')).toBe('api_component=jwt')
    }
  })

  test('does not read or forward request headers on the client', () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: true, isServer: false })

    const onRequest = captureOnRequest()
    expect(mockUseRequestHeaders).not.toHaveBeenCalled()

    const ctx = createRequestCtx()
    onRequest(ctx)
    expect(ctx.options.headers.get('cookie')).toBeNull()
  })

  test('appends no cookie header when the incoming request has none', () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })
    mockUseRequestHeaders.mockReturnValue({})

    const onRequest = captureOnRequest()
    const ctx = createRequestCtx()
    onRequest(ctx)
    expect(ctx.options.headers.get('cookie')).toBeNull()
  })
})

describe('CwaFetch -> API cache state', () => {
  const createResponseCtx = (cacheControl: string) => ({
    options: {},
    response: { headers: new Headers({ 'cache-control': cacheControl }) },
  })

  function captureOnResponse(instance: CwaFetch) {
    // @ts-expect-error mocked
    const createSpy = vi.spyOn($fetch, 'create')
    void instance
    return createSpy.mock.calls[createSpy.mock.calls.length - 1][0].onResponse
  }

  function serverInstance() {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })
    // @ts-expect-error mocked
    vi.spyOn($fetch, 'create').mockReturnValue(vi.fn())
    return new CwaFetch('https://my-api')
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseRequestHeaders.mockReturnValue({})
  })

  test('onResponse is registered on the fetch instance', () => {
    const cwaFetch = serverInstance()
    expect(typeof captureOnResponse(cwaFetch)).toBe('function')
  })

  test('each response is folded into the instance state', () => {
    const cwaFetch = serverInstance()
    const onResponse = captureOnResponse(cwaFetch)

    onResponse(createResponseCtx('public, s-maxage=3600'))
    onResponse(createResponseCtx('public, s-maxage=120'))

    expect(cwaFetch.httpCacheState).toEqual({ storable: true, sharedMaxAge: 120 })
  })

  test('a no-store response marks the instance unstorable', () => {
    const cwaFetch = serverInstance()
    const onResponse = captureOnResponse(cwaFetch)

    onResponse(createResponseCtx('public, s-maxage=3600'))
    onResponse(createResponseCtx('private, no-store, max-age=0'))

    expect(cwaFetch.httpCacheState.storable).toBe(false)
  })

  test('onResponse does not touch Nuxt context', () => {
    const cwaFetch = serverInstance()
    const onResponse = captureOnResponse(cwaFetch)
    mockUseRequestHeaders.mockClear()

    expect(() => onResponse(createResponseCtx('public, s-maxage=60'))).not.toThrow()

    expect(mockUseRequestHeaders).not.toHaveBeenCalled()
    expect(cwaFetch.httpCacheState.sharedMaxAge).toBe(60)
  })

  test('onResponse is synchronous', () => {
    const cwaFetch = serverInstance()
    const onResponse = captureOnResponse(cwaFetch)

    expect(onResponse(createResponseCtx('public, s-maxage=60'))).toBeUndefined()
  })

  test('the client instance records nothing', () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: true, isServer: false })
    // @ts-expect-error mocked
    vi.spyOn($fetch, 'create').mockReturnValue(vi.fn())
    const cwaFetch = new CwaFetch('https://my-api')
    const onResponse = captureOnResponse(cwaFetch)

    onResponse(createResponseCtx('private, no-store'))

    expect(cwaFetch.httpCacheState).toEqual({ storable: true, sharedMaxAge: undefined })
  })

  test('two instances never share state', () => {
    const first = serverInstance()
    const onFirstResponse = captureOnResponse(first)
    const second = serverInstance()
    const onSecondResponse = captureOnResponse(second)

    onFirstResponse(createResponseCtx('private, no-store'))
    onSecondResponse(createResponseCtx('public, s-maxage=600'))

    expect(first.httpCacheState).toEqual({ storable: false, sharedMaxAge: undefined })
    expect(second.httpCacheState).toEqual({ storable: true, sharedMaxAge: 600 })
  })
})

describe('CwaFetch -> unauthorised responses', () => {
  const createResponseCtx = (status: number) => ({
    options: {},
    response: { status, headers: new Headers({ 'cache-control': 'private, no-store' }) },
  })

  function createInstance(isServer: boolean) {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: !isServer, isServer })
    // @ts-expect-error mocked
    const createSpy = vi.spyOn($fetch, 'create').mockReturnValue(vi.fn())
    const cwaFetch = new CwaFetch('https://my-api')
    const onResponse = createSpy.mock.calls[createSpy.mock.calls.length - 1][0].onResponse
    return { cwaFetch, onResponse }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseRequestHeaders.mockReturnValue({})
  })

  test('a 401 in the browser calls the registered handler synchronously', () => {
    const { cwaFetch, onResponse } = createInstance(false)
    const handler = vi.fn()
    listenTo(cwaFetch, 'cwa:auth:session:unauthorized', handler)

    expect(onResponse(createResponseCtx(401))).toBeUndefined()

    expect(handler).toHaveBeenCalledTimes(1)
  })

  test('a successful response in the browser does not call the handler', () => {
    const { cwaFetch, onResponse } = createInstance(false)
    const handler = vi.fn()
    listenTo(cwaFetch, 'cwa:auth:session:unauthorized', handler)

    onResponse(createResponseCtx(200))

    expect(handler).not.toHaveBeenCalled()
  })

  test('a 401 in the browser with no handler registered is ignored', () => {
    const { cwaFetch, onResponse } = createInstance(false)

    onResponse(createResponseCtx(401))

    expect(cwaFetch.httpCacheState).toEqual({ storable: true, sharedMaxAge: undefined })
  })

  test('a 401 on the server does not call the handler', () => {
    const { cwaFetch, onResponse } = createInstance(true)
    const handler = vi.fn()
    listenTo(cwaFetch, 'cwa:auth:session:unauthorized', handler)

    onResponse(createResponseCtx(401))

    expect(handler).not.toHaveBeenCalled()
  })
})

describe('CwaFetch -> error responses and the page cache', () => {
  const createResponseCtx = (status: number, cacheControl: string, request = 'https://my-api/_api/_/routes//') => ({
    request,
    response: { status, headers: new Headers({ 'cache-control': cacheControl }) },
  })

  function serverInstance() {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })
    // @ts-expect-error mocked
    const createSpy = vi.spyOn($fetch, 'create').mockReturnValue(vi.fn())
    const cwaFetch = new CwaFetch('https://my-api/_api')
    const onResponse = createSpy.mock.calls[createSpy.mock.calls.length - 1][0].onResponse
    return { cwaFetch, onResponse }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseRequestHeaders.mockReturnValue({})
  })

  test.each([
    ['an unpublished component', 'https://my-api/_api/component/html_contents/abc?published=true'],
    ['a component position', 'https://my-api/_api/_/component_positions/abc'],
    ['a component group', 'https://my-api/_api/_/component_groups/abc'],
  ])('a 404 for %s does not stop the page being cached', (_resource, request) => {
    const { cwaFetch, onResponse } = serverInstance()

    onResponse(createResponseCtx(200, 'public, s-maxage=600'))
    onResponse(createResponseCtx(404, 'no-cache, private, max-age=0', request))

    expect(cwaFetch.httpCacheState).toEqual({ storable: true, sharedMaxAge: 600 })
  })

  test('a 401 for a resource that is not public yet does not stop the page being cached', () => {
    const { cwaFetch, onResponse } = serverInstance()

    onResponse(createResponseCtx(200, 'public, s-maxage=600'))
    onResponse(createResponseCtx(401, 'no-cache, private', 'https://my-api/_api/component/images/abc'))

    expect(cwaFetch.httpCacheState).toEqual({ storable: true, sharedMaxAge: 600 })
  })

  test.each([500, 502, 503])('a %i anywhere in the render keeps the page unstorable', (status) => {
    const { cwaFetch, onResponse } = serverInstance()

    onResponse(createResponseCtx(200, 'public, s-maxage=600'))
    onResponse(createResponseCtx(status, 'no-cache, private'))

    expect(cwaFetch.httpCacheState.storable).toBe(false)
  })

  test('#340 markUnstorable makes the render unstorable while keeping the API freshness bound', () => {
    const { cwaFetch, onResponse } = serverInstance()

    onResponse(createResponseCtx(200, 'public, s-maxage=600'))
    cwaFetch.markUnstorable()

    expect(cwaFetch.httpCacheState).toEqual({ storable: false, sharedMaxAge: 600 })
  })

  test('#340 a storable response after markUnstorable cannot make the render storable again', () => {
    const { cwaFetch, onResponse } = serverInstance()

    cwaFetch.markUnstorable()
    onResponse(createResponseCtx(200, 'public, s-maxage=600'))

    expect(cwaFetch.httpCacheState.storable).toBe(false)
  })
})

describe('CwaFetch -> headers sent only on writes, for the co-editing client id (#429)', () => {
  function create() {
    // @ts-expect-error mocked
    const createSpy = vi.spyOn($fetch, 'create').mockReturnValue(vi.fn())
    const cwaFetch = new CwaFetch('https://my-api')
    return { cwaFetch, onRequest: createSpy.mock.calls.at(-1)![0].onRequest }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: true, isServer: false })
  })

  test.each(['POST', 'PATCH', 'DELETE'])('a %s carries the write headers', (method) => {
    const { cwaFetch, onRequest } = create()
    cwaFetch.setWriteHeader('x-cwa-client-id', 'tab-1')
    const ctx = { request: '/component/a', options: { method, headers: new Headers() } }

    onRequest(ctx)

    expect(ctx.options.headers.get('x-cwa-client-id')).toBe('tab-1')
  })

  test('a write asked to go without them carries none', () => {
    const { cwaFetch, onRequest } = create()
    cwaFetch.setWriteHeader('x-cwa-client-id', 'tab-1')
    const ctx = { request: '/history/1/restore', options: { method: 'POST', withoutWriteHeaders: true, headers: new Headers() } }

    onRequest(ctx)

    expect(ctx.options.headers.has('x-cwa-client-id')).toBe(false)
  })

  test.each([undefined, 'GET'])('a read (%s) never carries them', (method) => {
    const { cwaFetch, onRequest } = create()
    cwaFetch.setWriteHeader('x-cwa-client-id', 'tab-1')
    const ctx = { request: '/component/a', options: { method, headers: new Headers() } }

    onRequest(ctx)

    expect(ctx.options.headers.has('x-cwa-client-id')).toBe(false)
  })

  test('removing a write header stops it being sent, and leaves the others', () => {
    const { cwaFetch, onRequest } = create()
    const removeClientId = cwaFetch.setWriteHeader('x-cwa-client-id', 'tab-1')
    cwaFetch.setWriteHeader('x-other', 'kept')
    removeClientId()
    const ctx = { request: '/component/a', options: { method: 'PATCH', headers: new Headers() } }

    onRequest(ctx)

    expect(Object.fromEntries(ctx.options.headers)).toStrictEqual({ 'x-other': 'kept' })
  })

  test('removing a write header that was set again since keeps the newer value', () => {
    const { cwaFetch, onRequest } = create()
    const removeFirst = cwaFetch.setWriteHeader('x-cwa-client-id', 'tab-1')
    cwaFetch.setWriteHeader('x-cwa-client-id', 'tab-2')
    removeFirst()
    const ctx = { request: '/component/a', options: { method: 'PATCH', headers: new Headers() } }

    onRequest(ctx)

    expect(ctx.options.headers.get('x-cwa-client-id')).toBe('tab-2')
  })

  test('a write sends nothing extra while no write header is set', () => {
    const { onRequest } = create()
    const ctx = { request: '/component/a', options: { method: 'PATCH', headers: new Headers() } }

    onRequest(ctx)

    expect([...ctx.options.headers.keys()]).toStrictEqual([])
  })
})

describe('CwaFetch -> background requests, held writes and session ends', () => {
  function clientInstance(base = 'https://my-api/_api') {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: true, isServer: false })
    // @ts-expect-error mocked
    const createSpy = vi.spyOn($fetch, 'create').mockReturnValue(vi.fn())
    const cwaFetch = new CwaFetch(base)
    const { onRequest, onResponse } = createSpy.mock.calls.at(-1)![0] as { onRequest: (ctx: unknown) => unknown, onResponse: (ctx: unknown) => unknown }
    return { cwaFetch, onRequest, onResponse }
  }

  const request = (path: string, options: Record<string, unknown> = {}) => ({ request: path, options: { headers: new Headers(), ...options } })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('a request the user did not cause says so in X-CWA-Background, and leaves the last user request where it was', () => {
    vi.spyOn(Date, 'now').mockReturnValue(5000)
    const { cwaFetch, onRequest } = clientInstance()
    const ctx = request('/_api/component/one', { background: true })
    onRequest(ctx)
    expect(ctx.options.headers.get('x-cwa-background')).toBe('1')
    expect(cwaFetch.lastUserRequestAt).toBe(0)
  })

  test('a request the user caused carries no background header and is remembered as the last user request', () => {
    vi.spyOn(Date, 'now').mockReturnValue(5000)
    const { cwaFetch, onRequest } = clientInstance()
    const ctx = request('/_api/component/one', { method: 'PATCH' })
    onRequest(ctx)
    expect(ctx.options.headers.has('x-cwa-background')).toBe(false)
    expect(cwaFetch.lastUserRequestAt).toBe(5000)
  })

  test('while writes are held a save waits for the release, but a read and the sign-in requests go at once', async () => {
    const { cwaFetch, onRequest } = clientInstance()
    let release!: () => void
    cwaFetch.holdWrites(new Promise<void>((resolve) => {
      release = resolve
    }))
    const save = onRequest(request('/_api/component/one', { method: 'PATCH' }))
    expect(save).toBeInstanceOf(Promise)
    expect(onRequest(request('/_api/component/one'))).toBeUndefined()
    for (const path of ['/login', '/_api/login', '/logout', '/2fa/verify', '/_api/2fa/passkey_options', '/sso/google/start']) {
      expect(onRequest(request(path, { method: 'POST' })), path).toBeUndefined()
    }
    expect(onRequest(request('/_api/loginx', { method: 'POST' }))).toBeInstanceOf(Promise)
    let sent = false
    void (save as Promise<void>).then(() => {
      sent = true
    })
    await Promise.resolve()
    expect(sent).toBe(false)
    release()
    await save
    expect(sent).toBe(true)
    cwaFetch.holdWrites(undefined)
    expect(onRequest(request('/_api/component/one', { method: 'PATCH' }))).toBeUndefined()
  })

  test('says whether writes are held, so sign-out never waits for a save it is holding', () => {
    const { cwaFetch } = clientInstance()
    expect(cwaFetch.writesHeld).toBe(false)
    cwaFetch.holdWrites(new Promise<void>(() => {}))
    expect(cwaFetch.writesHeld).toBe(true)
    cwaFetch.holdWrites(undefined)
    expect(cwaFetch.writesHeld).toBe(false)
  })

  test('a bare-host API tells sign-in requests apart the same way', () => {
    const { cwaFetch, onRequest } = clientInstance('https://my-api')
    cwaFetch.holdWrites(new Promise<void>(() => {}))
    expect(onRequest(request('/login', { method: 'POST' }))).toBeUndefined()
    expect(onRequest(request('/users/1', { method: 'PATCH' }))).toBeInstanceOf(Promise)
  })

  test('every handler hears a 401 until it stops listening', () => {
    const { cwaFetch, onResponse } = clientInstance()
    const first = vi.fn()
    const second = vi.fn()
    listenTo(cwaFetch, 'cwa:auth:session:unauthorized', first)
    const stop = listenTo(cwaFetch, 'cwa:auth:session:unauthorized', second)
    onResponse({ options: {}, response: { status: 401, headers: new Headers() } })
    stop()
    onResponse({ options: {}, response: { status: 401, headers: new Headers() } })
    onResponse({ options: {}, response: { status: 403, headers: new Headers() } })
    expect(first).toHaveBeenCalledTimes(2)
    expect(second).toHaveBeenCalledTimes(1)
  })
})

describe('CwaFetch -> a signed-in session that must set up two-factor sign-in (#657)', () => {
  const ENROLMENT = { reason: 'two_factor_enrolment_required', detail: 'Set up two-factor sign-in to continue.' }
  const refused = (request: string | Request, status = 403, data: unknown = ENROLMENT) => ({ request, options: {}, response: { status, headers: new Headers(), _data: data } })

  function instance(isServer = false) {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: !isServer, isServer })
    // @ts-expect-error mocked
    const createSpy = vi.spyOn($fetch, 'create').mockReturnValue(vi.fn())
    const cwaFetch = new CwaFetch('https://my-api/_api')
    const { onResponse } = createSpy.mock.calls.at(-1)![0] as { onResponse: (ctx: unknown) => unknown }
    const handler = vi.fn()
    listenTo(cwaFetch, 'cwa:auth:2fa:setup-required', handler)
    return { onResponse, handler, cwaFetch }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseRequestHeaders.mockReturnValue({})
  })

  test.each([
    ['/me', '/_api/me'],
    ['a resource read', '/_api/component/one'],
    ['a write', new Request('https://my-api/_api/component/one', { method: 'PATCH' })],
  ])('the 403 on %s tells the handler', (_, request) => {
    const { onResponse, handler } = instance()
    expect(onResponse(refused(request))).toBeUndefined()
    expect(handler).toHaveBeenCalledOnce()
  })

  test.each([
    ['a 403 with another reason', refused('/_api/component/one', 403, { reason: 'use_disable' })],
    ['a 403 with no body', refused('/_api/component/one', 403, null)],
    ['a 401 with the reason', refused('/_api/me', 401)],
    ['the sign-in\'s own 403, which the login form turns into its setup step', refused('/_api/login')],
    ['a two-factor route', refused('/_api/2fa/totp')],
  ])('%s does not', (_, ctx) => {
    const { onResponse, handler } = instance()
    onResponse(ctx)
    expect(handler).not.toHaveBeenCalled()
  })

  test('the server render never does, so the browser shows the setup', () => {
    const { onResponse, handler } = instance(true)
    onResponse(refused('/_api/me'))
    expect(handler).not.toHaveBeenCalled()
  })

  test('every handler is told until it is removed', () => {
    const { onResponse, handler, cwaFetch } = instance()
    const second = vi.fn()
    const stop = listenTo(cwaFetch, 'cwa:auth:2fa:setup-required', second)
    onResponse(refused('/_api/me'))
    stop()
    onResponse(refused('/_api/me'))
    expect(handler).toHaveBeenCalledTimes(2)
    expect(second).toHaveBeenCalledOnce()
  })
})
