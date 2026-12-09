import { afterEach, describe, expect, test, vi } from 'vitest'
import { resetLocalTimeZone } from '@internationalized/date'
import { auditLogQuery, auditLogRefusal, readAuditLog } from './audit-log'

function api(answer?: unknown) {
  const fetch = vi.fn(async (..._args: any[]) => answer)
  return { fetch, $cwa: { cwaFetch: { fetch } } as never }
}

function fail(statusCode?: number, data?: unknown) {
  return Object.assign(new Error(`${statusCode}`), { statusCode, data })
}

describe('the list request', () => {
  const originalTz = process.env.TZ

  afterEach(() => {
    process.env.TZ = originalTz
    resetLocalTimeZone()
  })

  test('sends each filter by the API\'s own name, with the day range as RFC 3339 instants for the editor\'s whole days', () => {
    process.env.TZ = 'Europe/London'
    resetLocalTimeZone()
    expect(auditLogQuery({ actor: '/_api/users/1', event: 'sign_in', target: '/_api/users/2', outcome: 'failure', from: '2026-07-01', to: '2026-07-02', page: 3 })).toEqual({
      'actor': '/_api/users/1',
      'event': 'sign_in',
      'target': '/_api/users/2',
      'outcome': 'failure',
      'createdAt[after]': '2026-06-30T23:00:00.000Z',
      'createdAt[before]': '2026-07-02T22:59:59.999Z',
      'page': '3',
    })
  })

  test('leaves out what is empty, an event or result the API does not take, a day that is not a day, and the first page', () => {
    expect(auditLogQuery({ actor: '', event: 'passkey_added', outcome: 'maybe', from: 'yesterday', to: '', page: 1 })).toEqual({})
  })

  test('reads the list unstored, with a timeout, and refuses an answer that is not the log', async () => {
    const page = { totalItems: 0, itemsPerPage: 50, page: 1, entries: [] }
    const { fetch, $cwa } = api(page)
    await expect(readAuditLog($cwa, { event: 'sign_out' })).resolves.toBe(page)
    expect(fetch).toHaveBeenCalledWith('/_/audit_log_entries', { query: { event: 'sign_out' }, timeout: 15000, cache: 'no-store' })
    await expect(readAuditLog(api({ entries: [] }).$cwa, {})).rejects.toThrow('The API did not answer with the security log')
    await expect(readAuditLog(api({ totalItems: 1 }).$cwa, {})).rejects.toThrow('The API did not answer with the security log')
  })
})

describe('a refused read', () => {
  test('a 401 is a session that has ended and a 403 an account that can\'t read the log', () => {
    expect(auditLogRefusal(fail(401))).toEqual({ kind: 'signed-out' })
    expect(auditLogRefusal(fail(403))).toEqual({ kind: 'forbidden' })
  })

  test.each([
    ['page must be a positive integer.', 'page'],
    ['event must be one of sign_in, sign_out.', 'event'],
    ['outcome must be one of success, failure.', 'outcome'],
    ['actor must be the IRI of a user.', 'actor'],
    ['target must be a single value.', 'target'],
    ['createdAt[after] must be an RFC 3339 date and time.', 'dates'],
    ['createdAt[before] must be an RFC 3339 date and time.', 'dates'],
    ['createdAt takes only after and before.', 'dates'],
  ])('a 400 whose detail is “%s” names the %s filter', (detail, filter) => {
    expect(auditLogRefusal(fail(400, { detail }))).toEqual({ kind: 'bad-filter', filter })
  })

  test.each([
    ['createdAt[after]', 'dates'],
    ['createdAt[before]', 'dates'],
    ['createdAt', 'dates'],
    ['actor', 'actor'],
    ['event', 'event'],
    ['target', 'target'],
    ['outcome', 'outcome'],
    ['page', 'page'],
  ])('a 400 whose parameter is %s names the %s filter, whatever its detail says', (parameter, filter) => {
    expect(auditLogRefusal(fail(400, { parameter, detail: 'Bad Request' }))).toEqual({ kind: 'bad-filter', filter })
    expect(auditLogRefusal(fail(400, { parameter, detail: 'page must be a positive integer.' }))).toEqual({ kind: 'bad-filter', filter })
  })

  test('a 400 whose parameter is not a filter falls back to its detail', () => {
    expect(auditLogRefusal(fail(400, { parameter: 'order', detail: 'event must be one of sign_in.' }))).toEqual({ kind: 'bad-filter', filter: 'event' })
    expect(auditLogRefusal(fail(400, { parameter: 42, detail: 'outcome must be one of success, failure.' }))).toEqual({ kind: 'bad-filter', filter: 'outcome' })
    expect(auditLogRefusal(fail(400, { parameter: 'order', detail: 'Bad Request' }))).toEqual({ kind: 'bad-filter' })
  })

  test('a 400 that names no filter, as a production API\'s plain “Bad Request” does, is still a refused filter', () => {
    expect(auditLogRefusal(fail(400, { detail: 'Bad Request' }))).toEqual({ kind: 'bad-filter' })
    expect(auditLogRefusal(fail(400))).toEqual({ kind: 'bad-filter' })
    expect(auditLogRefusal(fail(400, { detail: 'pages must be one of' }))).toEqual({ kind: 'bad-filter' })
  })

  test('anything else keeps its status, and no status is a connection that failed', () => {
    expect(auditLogRefusal(fail(500))).toEqual({ kind: 'failed', status: 500 })
    expect(auditLogRefusal(new Error('offline'))).toEqual({ kind: 'failed' })
    expect(auditLogRefusal(undefined)).toEqual({ kind: 'failed' })
  })
})
