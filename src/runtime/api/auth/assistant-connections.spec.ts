// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'
import { addAllowedHost, assistantRedirectTarget, assistantRequestId, decideAssistantRequest, disconnectAssistant, isAppOnThisComputer, liveChangesRefusal, readAssistantConnections, readAssistantRequest, setAssistantLiveChanges } from './assistant-connections'

describe('where the browser may go after an answer', () => {
  test.each([
    ['https://assistant.example/callback?code=1&state=2', 'assistant.example'],
    ['https://assistant.example:8443/callback', 'assistant.example:8443'],
    ['https://xn--bcher-kva.example/', 'xn--bcher-kva.example'],
    ['http://localhost:5123/callback?code=1', 'localhost:5123'],
    ['http://127.0.0.1:5123/callback', '127.0.0.1:5123'],
    ['http://[::1]:5123/callback', '[::1]:5123'],
    ['http://localhost/callback', 'localhost'],
    ['https://localhost:5123/callback', 'localhost:5123'],
  ])('%s is opened for %s', (url, host) => {
    expect(assistantRedirectTarget(url, host)).toBe(url)
  })

  test('the default port and a host in capitals are the host the API names', () => {
    expect(assistantRedirectTarget('https://ASSISTANT.example:443/callback', 'assistant.example')).toBe('https://assistant.example/callback')
  })

  test.each([
    ['another host', 'https://evil.example/callback', 'assistant.example'],
    ['a subdomain', 'https://a.assistant.example/', 'assistant.example'],
    ['the host as a prefix', 'https://assistant.example.evil.example/', 'assistant.example'],
    ['the host as a suffix', 'https://evilassistant.example/', 'assistant.example'],
    ['another port', 'https://assistant.example:8443/', 'assistant.example'],
    ['no port where one was shown', 'https://assistant.example/', 'assistant.example:8443'],
    ['another local port', 'http://localhost:1/', 'localhost:2'],
    ['a trailing dot', 'https://assistant.example./', 'assistant.example'],
    ['plain http', 'http://assistant.example/', 'assistant.example'],
    ['plain http to a name that starts like localhost', 'http://localhost.evil.example/', 'localhost.evil.example'],
    ['plain http to a subdomain of localhost', 'http://evil.localhost/', 'evil.localhost'],
    ['plain http to another loopback address', 'http://127.0.0.2/', '127.0.0.2'],
    ['plain http to every address', 'http://0.0.0.0/', '0.0.0.0'],
    ['the host as a username', 'https://assistant.example@evil.example/', 'assistant.example'],
    ['a username', 'https://user@assistant.example/', 'assistant.example'],
    ['a password', 'https://:secret@assistant.example/', 'assistant.example'],
    ['a hash', 'https://assistant.example/#code', 'assistant.example'],
    ['a backslash before the host', 'https://evil.example\\@assistant.example/', 'assistant.example'],
    ['javascript:', 'javascript:alert(1)', ''],
    ['javascript: with the host', 'javascript://assistant.example/%0aalert(1)', 'assistant.example'],
    ['javascript: behind a tab and a space', ' java\tscript://assistant.example/%0aalert(1)', 'assistant.example'],
    ['data:', 'data:text/html,<script>alert(1)</script>', ''],
    ['blob:', 'blob:https://assistant.example/1', ''],
    ['file:', 'file:///etc/passwd', ''],
    ['an app scheme', 'assistant://assistant.example/callback', 'assistant.example'],
    ['ftp:', 'ftp://assistant.example/', 'assistant.example'],
    ['wss:', 'wss://assistant.example/', 'assistant.example'],
    ['a path', '/callback', ''],
    ['a URL without a scheme', '//assistant.example/', 'assistant.example'],
    ['nothing', '', ''],
    ['no value', undefined, 'assistant.example'],
    ['a list', ['https://assistant.example/'], 'assistant.example'],
  ])('%s is never opened', (_case, url, host) => {
    expect(assistantRedirectTarget(url, host)).toBeUndefined()
  })
})

test.each([
  ['localhost', true],
  ['localhost:5123', true],
  ['127.0.0.1:5123', true],
  ['[::1]:5123', true],
  ['localhost.evil.example', false],
  ['localhost:1@evil.example', false],
  ['assistant.example', false],
  ['not a host', false],
])('%s is an app on this computer: %s', (host, local) => {
  expect(isAppOnThisComputer(host)).toBe(local)
})

test.each([undefined, null, '', '..', '.', 'a/b', 'a?b', 'a#b', 'a%2Fb', 'a b', ['a', 'b']])('%s is not a request ID, so it never becomes part of an API path', (value) => {
  expect(assistantRequestId(value)).toBeUndefined()
})

describe('the calls', () => {
  function api(answer?: unknown) {
    const fetch = vi.fn(async (..._args: any[]) => answer)
    return { fetch, $cwa: { cwaFetch: { fetch } } as never }
  }
  const request = { id: 'a-1', status: 'pending', clientName: 'A', clientHost: null, redirectHost: 'assistant.example', permissions: [], expiresAt: '', csrfToken: 't' }

  test('a request is read by its ID', async () => {
    const { fetch, $cwa } = api(request)
    expect(await readAssistantRequest($cwa, assistantRequestId('a-1')!)).toBe(request)
    expect(fetch.mock.calls[0]![0]).toBe('/_/assistant_authorization_requests/a-1')
  })

  test.each([undefined, '<html>', { ...request, redirectHost: '' }, { ...request, csrfToken: undefined }, { ...request, permissions: undefined }, { ...request, status: undefined }, { ...request, status: 'allowed' }, { id: 'a-1', status: 'host_not_allowed' }])('an answer that is not a request is a failure: %j', async (answer) => {
    await expect(readAssistantRequest(api(answer).$cwa, 'a-1')).rejects.toThrow()
  })

  test('a decision is sent once, as JSON, and never again by itself', async () => {
    const { fetch, $cwa } = api({ redirectUrl: 'https://assistant.example/' })
    expect(await decideAssistantRequest($cwa, 'a-1', { approved: false, csrfToken: 't' })).toBe('https://assistant.example/')
    expect(fetch.mock.calls).toEqual([['/_/assistant_authorization_requests/a-1/decision', expect.objectContaining({ method: 'POST', body: { approved: false, csrfToken: 't' }, retry: 0 })]])
  })

  test('connections come as one object, and one is deleted at its own @id', async () => {
    const answer = { endpoint: 'https://site.example/_api/mcp', csrfToken: 'list', connections: [], allowedHosts: [] }
    const { fetch, $cwa } = api(answer)
    expect(await readAssistantConnections($cwa)).toBe(answer)
    await disconnectAssistant($cwa, { '@id': '/_api/_/assistant_connections/1' } as never)
    expect(fetch.mock.calls.map(([path, options]) => [path, options.method])).toEqual([['/_/assistant_connections', undefined], ['/_api/_/assistant_connections/1', 'DELETE']])
    await expect(readAssistantConnections(api('<html>').$cwa)).rejects.toThrow()
  })

  test('a host is added as JSON, with the token of the list', async () => {
    const { fetch, $cwa } = api({ '@id': '/h/1', 'host': 'a.example', 'builtIn': false })
    await addAllowedHost($cwa, { host: 'a.example', csrfToken: 'list' })
    expect(fetch.mock.calls).toEqual([['/_/assistant_allowed_hosts', expect.objectContaining({ method: 'POST', body: { host: 'a.example', csrfToken: 'list' }, retry: 0 })]])
  })

  test('a refused request is read as one', async () => {
    const refused = { id: 'a-1', status: 'host_not_allowed', redirectHost: 'a.example' }
    expect(await readAssistantRequest(api(refused).$cwa, 'a-1')).toBe(refused)
  })
})

describe('live changes', () => {
  function api(answer?: unknown) {
    const fetch = vi.fn(async (..._args: any[]) => answer)
    return { fetch, $cwa: { cwaFetch: { fetch } } as never }
  }
  const connection = { '@id': '/_api/_/assistant_connections/1', 'liveChanges': true, 'permissions': ['content:read', 'content:draft', 'content:live'] }

  test('a decision carries live changes and the password only when given', async () => {
    const { fetch, $cwa } = api({ redirectUrl: 'https://assistant.example/' })
    await decideAssistantRequest($cwa, 'a-1', { approved: true, csrfToken: 't', liveChanges: true, password: 'secret' })
    expect(fetch.mock.calls[0]![1]).toEqual(expect.objectContaining({ body: { approved: true, csrfToken: 't', liveChanges: true, password: 'secret' }, retry: 0 }))
  })

  test('a connection is changed at its own @id, as JSON, never sent again by itself, and the answer is returned', async () => {
    const { fetch, $cwa } = api(connection)
    expect(await setAssistantLiveChanges($cwa, connection as never, { csrfToken: 'list', liveChanges: true, password: 'secret' })).toBe(connection)
    expect(fetch.mock.calls).toEqual([['/_api/_/assistant_connections/1', expect.objectContaining({ method: 'PATCH', body: { csrfToken: 'list', liveChanges: true, password: 'secret' }, retry: 0 })]])
  })

  test.each([undefined, '<html>', { ...connection, liveChanges: 'yes' }, { ...connection, '@id': '/_api/_/assistant_connections/2' }, { ...connection, permissions: undefined }])('an answer that is not that connection is a failure: %j', async (answer) => {
    await expect(setAssistantLiveChanges(api(answer).$cwa, connection as never, { csrfToken: 'list', liveChanges: false })).rejects.toThrow()
  })

  function fail(statusCode: number, data?: unknown, headers: Record<string, string> = {}) {
    return Object.assign(new Error(`${statusCode}`), { statusCode, data, response: { headers: new Headers(headers) } })
  }

  test.each([
    ['a wrong password', fail(422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] }), 'password', { password: 'The password is not correct.' }],
    ['a password with no message', fail(422, { violations: [{ propertyPath: 'password' }] }), 'password', { password: 'Enter your current password.' }],
    ['too many wrong passwords', fail(429, { title: 'An error occurred', status: 429, detail: 'Too many password attempts. Try again later.', reason: 'too_many_attempts' }, { 'Retry-After': '600' }), 'password', { password: 'Too many wrong passwords. Try again in 10 minutes.' }],
    ['too many wrong passwords with no wait given', fail(429, { title: 'An error occurred', status: 429, detail: 'Too many password attempts. Try again later.', reason: 'too_many_attempts' }), 'password', { password: 'Too many wrong passwords. Try again later.' }],
    ['the site switch off', fail(422, { violations: [{ propertyPath: 'liveChanges', message: 'Live changes by assistants are switched off for this site.' }] }), 'password', { unavailable: true }],
    ['another violation', fail(422, { violations: [{ propertyPath: 'csrfToken' }] }), 'password', undefined],
    ['a 422 with no violations', fail(422, 'Send csrfToken as a string.'), 'password', undefined],
    ['an admin who can\'t publish', fail(403, { status: 403, reason: 'cannot_publish' }), 'password', { cannotPublish: true }],
    ['a stale token', fail(403, { status: 403, reason: 'csrf' }), 'password', undefined],
    ['a second factor the account needs (#657)', fail(422, { violations: [{ propertyPath: 'twoFactorCode', code: '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17', hint: 'totp,recovery', payload: { methods: ['totp', 'passkey', 'recovery'] }, message: 'Confirm with a code from your authenticator app, a passkey or a recovery code.' }] }), 'password', { twoFactor: { methods: ['totp', 'passkey', 'recovery'], message: 'Confirm with a code from your authenticator app, a passkey or a recovery code.' } }],
    ['a wrong second factor (#657)', fail(422, { violations: [{ propertyPath: 'twoFactorCode', code: '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17', hint: 'totp', payload: { methods: ['totp'] }, message: 'That code is not valid. Confirm with a code from your authenticator app.' }] }), 'code', { twoFactor: { methods: ['totp'], message: 'That code is not valid. Confirm with a code from your authenticator app.' } }],
    ['too many wrong codes (#657)', fail(429, { title: 'An error occurred', status: 429, detail: 'Too many two-factor attempts. Try again later.', reason: 'too_many_attempts' }, { 'Retry-After': '900' }), 'code', { twoFactor: { methods: [], message: 'Too many wrong codes. Try again in 15 minutes.' } }],
    ['a 403 with no reason', fail(403), 'password', undefined],
    ['no answer', new Error('offline'), 'password', undefined],
  ] as const)('%s is read as the refusal it is', (_case, error, checked, expected) => {
    expect(liveChangesRefusal(error, checked)).toEqual(expected)
  })
})
