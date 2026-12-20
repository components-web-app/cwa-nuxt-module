import { afterEach, describe, expect, test, vi } from 'vitest'
import { resetLocalTimeZone } from '@internationalized/date'
import { auditLogQuery, auditLogRefusal, readAuditLog, readAuditLogCounts } from './audit-log'
import { httpError } from '../../../../test/utils/http-error'

function api(answer?: unknown) {
  const fetch = vi.fn(async (..._args: any[]) => answer)
  return { fetch, $cwa: { cwaFetch: { fetch } } as never }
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
    expect(auditLogQuery({ actor: ['/_api/users/1'], event: ['sign_in'], target: ['/_api/users/2'], outcome: ['failure'], from: '2026-07-01', to: '2026-07-02', page: 3 })).toEqual({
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
    expect(auditLogQuery({ actor: [''], event: ['passkey_added'], outcome: ['maybe'], source: [], hideEvent: ['coffee'], q: '', from: 'yesterday', to: '', page: 1 })).toEqual({})
  })

  test('sends several values of one filter as a list, what is hidden under not, and the search', () => {
    expect(auditLogQuery({ event: ['sign_in', 'sign_out', 'sign_in'], hideClientAddress: ['192.0.2.1', '192.0.2.2'], hideActor: ['/users/1'], userAgent: ['curl/8'], source: ['console'], q: 'sam' })).toEqual({
      'event[]': ['sign_in', 'sign_out'],
      'not[clientAddress][]': ['192.0.2.1', '192.0.2.2'],
      'not[actor]': '/users/1',
      'userAgent': 'curl/8',
      'source': 'console',
      'q': 'sam',
    })
  })

  test('never sends more than the 20 values of one filter the API takes, keeping the newest', () => {
    const addresses = Array.from({ length: 21 }, (_, index) => `192.0.2.${index}`)
    expect(auditLogQuery({ clientAddress: addresses })).toEqual({ 'clientAddress[]': addresses.slice(1) })
  })

  test('the counts take the same filters, never the page, and an answer that is not counts is refused', async () => {
    const counts = { buckets: [], values: {} }
    const { fetch, $cwa } = api(counts)
    await expect(readAuditLogCounts($cwa, { event: ['sign_out'], page: 4 }, 12)).resolves.toBe(counts)
    expect(fetch).toHaveBeenCalledWith('/_/audit_log_entries/counts', { query: { event: 'sign_out', buckets: '12' }, timeout: 15000, cache: 'no-store' })
    await expect(readAuditLogCounts(api({ values: {} }).$cwa, {}, 30)).rejects.toThrow('counts')
    await expect(readAuditLogCounts(api({ buckets: [] }).$cwa, {}, 30)).rejects.toThrow('counts')
  })

  test('reads the list unstored, with a timeout, and refuses an answer that is not the log', async () => {
    const page = { totalItems: 0, itemsPerPage: 50, page: 1, entries: [] }
    const { fetch, $cwa } = api(page)
    await expect(readAuditLog($cwa, { event: ['sign_out'] })).resolves.toBe(page)
    expect(fetch).toHaveBeenCalledWith('/_/audit_log_entries', { query: { event: 'sign_out' }, timeout: 15000, cache: 'no-store' })
    await expect(readAuditLog(api({ entries: [] }).$cwa, {})).rejects.toThrow('The API did not answer with the security log')
    await expect(readAuditLog(api({ totalItems: 1 }).$cwa, {})).rejects.toThrow('The API did not answer with the security log')
  })
})

describe('a refused read', () => {
  test('a 401 is a session that has ended and a 403 an account that can\'t read the log', () => {
    expect(auditLogRefusal(httpError(401))).toEqual({ kind: 'signed-out' })
    expect(auditLogRefusal(httpError(403))).toEqual({ kind: 'forbidden' })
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
    expect(auditLogRefusal(httpError(400, { detail }))).toEqual({ kind: 'bad-filter', filter })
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
    ['q', 'q'],
    ['source', 'source'],
    ['userAgent', 'userAgent'],
    ['not[clientAddress]', 'clientAddress'],
  ])('a 400 whose parameter is %s names the %s filter, whatever its detail says', (parameter, filter) => {
    expect(auditLogRefusal(httpError(400, { parameter, detail: 'Bad Request' }))).toEqual({ kind: 'bad-filter', filter })
    expect(auditLogRefusal(httpError(400, { parameter, detail: 'page must be a positive integer.' }))).toEqual({ kind: 'bad-filter', filter })
  })

  test('a 400 whose parameter is not a filter falls back to its detail', () => {
    expect(auditLogRefusal(httpError(400, { parameter: 'order', detail: 'event must be one of sign_in.' }))).toEqual({ kind: 'bad-filter', filter: 'event' })
    expect(auditLogRefusal(httpError(400, { parameter: 42, detail: 'outcome must be one of success, failure.' }))).toEqual({ kind: 'bad-filter', filter: 'outcome' })
    expect(auditLogRefusal(httpError(400, { parameter: 'order', detail: 'Bad Request' }))).toEqual({ kind: 'bad-filter' })
  })

  test('a 400 that names no filter, as a production API\'s plain “Bad Request” does, is still a refused filter', () => {
    expect(auditLogRefusal(httpError(400, { detail: 'Bad Request' }))).toEqual({ kind: 'bad-filter' })
    expect(auditLogRefusal(httpError(400))).toEqual({ kind: 'bad-filter' })
    expect(auditLogRefusal(httpError(400, { detail: 'pages must be one of' }))).toEqual({ kind: 'bad-filter' })
  })

  test('anything else keeps its status, and no status is a connection that failed', () => {
    expect(auditLogRefusal(httpError(500))).toEqual({ kind: 'failed', status: 500 })
    expect(auditLogRefusal(new Error('offline'))).toEqual({ kind: 'failed' })
    expect(auditLogRefusal(undefined)).toEqual({ kind: 'failed' })
  })
})
