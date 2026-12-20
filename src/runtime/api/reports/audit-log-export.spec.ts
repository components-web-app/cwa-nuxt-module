// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { $fetch } from 'ofetch'
import { auditLogExportRefusal, requestAuditLogExport } from './audit-log-export'
import { stepUpRefusal } from '#cwa/api/auth/two-factor'
import { httpError } from '../../../../test/utils/http-error'

afterEach(() => {
  vi.unstubAllGlobals()
})

const CSV = '\uFEFFWhen,Event\r\n2026-12-20T10:00:00+00:00,sign_in\r\n'
const now = new Date(2026, 11, 20, 23, 30)

function api(answer: () => Response) {
  const asked: [string, RequestInit][] = []
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    asked.push([url, options])
    return answer()
  })
  vi.stubGlobal('fetch', fetch)
  return { $cwa: { cwaFetch: { fetch: $fetch.create({ baseURL: 'https://api.example.com' }) } } as never, asked }
}

function problem(status: number, body: unknown) {
  return () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/problem+json' } })
}

describe('the request', () => {
  test('posts the proof as JSON with the list\'s filters in the address, never its page or place, and keeps the file as the bytes sent, so its byte order mark survives and a spreadsheet reads the accents', async () => {
    const { $cwa, asked } = api(() => new Response(CSV, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename=security-log-2026-12-21.csv' } }))
    const file = await requestAuditLogExport($cwa, { event: ['sign_in'], q: 'sam', page: 2, upTo: 'e75' }, { password: 'secret', twoFactorCode: '123456' }, now)
    expect(asked).toHaveLength(1)
    expect(asked[0]![0]).toBe('https://api.example.com/_/audit_log_entries/export?event=sign_in&q=sam')
    expect(asked[0]![1].method).toBe('POST')
    expect(new Headers(asked[0]![1].headers).get('content-type')).toBe('application/json')
    expect(JSON.parse(asked[0]![1].body as string)).toEqual({ password: 'secret', twoFactorCode: '123456' })
    expect(file.name).toBe('security-log-2026-12-21.csv')
    expect([...new Uint8Array(await file.content.arrayBuffer()).slice(0, 3)]).toEqual([0xEF, 0xBB, 0xBF])
  })

  test('is named after the day when the browser hides the name the API gave', async () => {
    const { $cwa } = api(() => new Response(CSV, { headers: { 'content-type': 'text/csv; charset=utf-8' } }))
    expect((await requestAuditLogExport($cwa, {}, { password: 'secret' }, now)).name).toBe('security-log-2026-12-20.csv')
  })

  test('a refusal is still read, although the answer was asked for as a file, so the dialog can ask for the code', async () => {
    const { $cwa } = api(problem(422, { violations: [{ propertyPath: 'twoFactorCode', message: 'Confirm with a code from your authenticator app.', payload: { methods: ['totp'] } }] }))
    const error = await requestAuditLogExport($cwa, {}, { password: 'secret' }).catch(error => error)
    expect(stepUpRefusal(error, 'password')).toEqual({ twoFactor: { methods: ['totp'], message: 'Confirm with a code from your authenticator app.' } })
  })

  test('a failure with a page of HTML, or no answer at all, is still a failure in words', async () => {
    const html = api(() => new Response('<h1>Bad gateway</h1>', { status: 502, headers: { 'content-type': 'text/html' } }))
    const error = await requestAuditLogExport(html.$cwa, {}, { password: 'secret' }).catch(error => error)
    expect(error.statusCode).toBe(502)
    expect(auditLogExportRefusal(error)).toBe('The site couldn\'t prepare the file. Try again.')
    expect(html.asked).toHaveLength(1)
    const offline = api(() => {
      throw new TypeError('Failed to fetch')
    })
    expect(auditLogExportRefusal(await requestAuditLogExport(offline.$cwa, {}, { password: 'secret' }).catch(error => error))).toContain('You\'re offline')
  })
})

describe('refusals in words', () => {
  test.each([
    [httpError(400, { parameter: 'actor', detail: 'Bad Request' }), 'The API refused the Person filter. Change it, or clear the filters.'],
    [httpError(400, { detail: 'Bad Request' }), 'The API refused these filters. Change them, or clear the filters.'],
    [httpError(403), 'Only a user admin can export the security log.'],
    [httpError(403, { reason: 'cross_site' }), 'The site couldn\'t prepare the file. Try again.'],
    [httpError(401), 'Your sign-in has expired. Sign in again.'],
    [httpError(500), 'The site couldn\'t prepare the file. Try again.'],
  ])('%#', (error, message) => {
    expect(auditLogExportRefusal(error)).toBe(message)
  })
})
