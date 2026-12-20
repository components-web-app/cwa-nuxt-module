import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { aroundEntry, auditLogDays, betweenWords, bucketRange, periodStart, rawLine } from './audit-log-lines'
import type { AuditLogEntry } from '#cwa/api/reports/audit-log'

const zone = process.env.TZ

beforeEach(() => {
  process.env.TZ = 'Europe/London'
})

afterEach(() => {
  process.env.TZ = zone
})

function failed(id: string, at: string, overrides: Partial<AuditLogEntry> = {}): AuditLogEntry {
  return {
    id,
    createdAt: at,
    event: 'sign_in',
    outcome: 'failure',
    reason: 'invalid_credentials',
    source: 'anonymous',
    actor: null,
    assistant: null,
    target: { '@id': '/users/2', 'type': 'User', 'label': 'priya' },
    clientAddress: '203.0.113.77',
    userAgent: 'curl/8.11',
    attemptFingerprint: null,
    ...overrides,
  }
}

function shape(entries: AuditLogEntry[], options?: { fold: boolean }) {
  return auditLogDays(entries, options).map(({ label, lines }) => [label, lines.map(({ entries }) => entries.map(({ id }) => id).join('+'))])
}

describe('the security log\'s lines', () => {
  test('the same failure repeated from one address is one line, so an attack does not bury the rest', () => {
    expect(shape([
      failed('4', '2026-12-20T16:30:00+00:00'),
      failed('3', '2026-12-20T16:20:00+00:00'),
      failed('2', '2026-12-20T16:10:00+00:00'),
      failed('1', '2026-12-20T15:59:59+00:00'),
    ])).toEqual([['Sunday 20 December 2026', ['4+3+2', '1']]])
  })

  test.each([
    ['another reason', { reason: 'too_many_attempts' }],
    ['another person', { target: { '@id': '/users/3', 'type': 'User', 'label': 'sam' } }],
    ['another address', { clientAddress: '203.0.113.78' }],
    ['another unknown username', { attemptFingerprint: 'f00d' }],
    ['another browser', { userAgent: 'curl/8.12' }],
  ])('a failure with %s keeps its own line', (_name, overrides) => {
    expect(shape([failed('2', '2026-12-20T16:01:00+00:00'), failed('1', '2026-12-20T16:00:00+00:00', overrides)])).toEqual([['Sunday 20 December 2026', ['2', '1']]])
  })

  test('something else between two repeats keeps them apart, so the order stays true', () => {
    expect(shape([failed('3', '2026-12-20T16:02:00+00:00'), failed('2', '2026-12-20T16:01:00+00:00', { event: 'sign_out', outcome: 'success' }), failed('1', '2026-12-20T16:00:00+00:00')])).toEqual([['Sunday 20 December 2026', ['3', '2', '1']]])
  })

  test('a success, or a session that ended, never folds', () => {
    const success = { outcome: 'success', reason: null }
    const ended = { event: 'session_refresh', reason: 'idle_timeout' }
    expect(shape([failed('2', '2026-12-20T16:01:00+00:00', success), failed('1', '2026-12-20T16:00:00+00:00', success)])[0]![1]).toEqual(['2', '1'])
    expect(shape([failed('2', '2026-12-20T16:01:00+00:00', ended), failed('1', '2026-12-20T16:00:00+00:00', ended)])[0]![1]).toEqual(['2', '1'])
  })

  test('days are the reader\'s own, and a repeat across midnight stays in its day', () => {
    expect(shape([failed('2', '2026-07-01T23:01:00+00:00'), failed('1', '2026-07-01T22:59:00+00:00')])).toEqual([['Thursday 2 July 2026', ['2']], ['Wednesday 1 July 2026', ['1']]])
  })

  test('the raw view keeps every entry on its own line', () => {
    expect(shape([failed('2', '2026-12-20T16:01:00+00:00'), failed('1', '2026-12-20T16:00:00+00:00')], { fold: false })[0]![1]).toEqual(['2', '1'])
  })
})

describe('the raw line', () => {
  test('names every value the API sent, and leaves out what it did not', () => {
    expect(rawLine(failed('1', '2026-12-20T16:00:00+00:00'))).toBe('2026-12-20T16:00:00+00:00 sign_in outcome=failure reason=invalid_credentials source=anonymous target=/users/2 targetLabel=priya clientAddress=203.0.113.77 userAgent=curl/8.11')
    expect(rawLine(failed('1', '2026-12-20T16:00:00+00:00', {
      outcome: 'success', reason: null, source: 'assistant', actor: { '@id': '/users/1', 'username': 'Sam Okafor' }, assistant: { id: 'c1', name: 'Claude' }, impersonatedBy: { '@id': '/users/9', 'label': 'root' }, target: null, clientAddress: null, userAgent: null, attemptFingerprint: 'f00d',
    }))).toBe('2026-12-20T16:00:00+00:00 sign_in outcome=success source=assistant actor="Sam Okafor" assistant=Claude impersonatedBy=root attemptFingerprint=f00d')
  })

  test('a name or browser holding a line break, a quote or a direction mark cannot forge a line or another value', () => {
    const line = rawLine(failed('1', '2026-12-20T16:00:00+00:00', { userAgent: 'x" outcome=success\n2026-12-20 sign_in\u2028\u202Eabc\u0085' }))
    expect(line).toContain('userAgent="x\\" outcome=success\\n2026-12-20 sign_in\\u2028\\u202eabc\\u0085"')
    expect(line.split(/[\n\r\u0085\u2028\u2029]/)).toHaveLength(1)
  })
})

describe('periods', () => {
  const now = Date.parse('2026-12-20T17:20:00Z')

  test('each starts its own length before now, and an unknown one has no start', () => {
    expect(periodStart('24h', now)).toBe('2026-12-19T17:20:00.000Z')
    expect(periodStart('7d', now)).toBe('2026-12-13T17:20:00.000Z')
    expect(periodStart('30d', now)).toBe('2026-11-20T17:20:00.000Z')
    expect(periodStart('1y', now)).toBeUndefined()
    expect(periodStart(undefined, now)).toBeUndefined()
  })

  test('around an entry is fifteen minutes either side of it', () => {
    expect(aroundEntry(failed('1', '2026-12-20T16:00:00+00:00'))).toEqual({ after: '2026-12-20T15:45:00.000Z', before: '2026-12-20T16:15:00.000Z' })
  })

  test('between two times names the day once, or both days when it spans more than one', () => {
    expect(betweenWords('2026-12-20T16:00:00Z', '2026-12-20T17:00:00Z')).toBe('Sunday 20 December 2026, 16:00:00 to 17:00:00')
    expect(betweenWords('2026-12-19T16:00:00Z', '2026-12-20T17:00:00Z')).toBe('Saturday 19 December 2026, 16:00:00 to Sunday 20 December 2026, 17:00:00')
  })

  test('a bar stops just before the next one starts, so an event on the line is only in one, and the last reaches its end', () => {
    const bucket = (from: string, to: string) => ({ from, to, success: 1, failure: 0, timedOut: 0 })
    const buckets = [bucket('2026-12-20T16:00:00+00:00', '2026-12-20T17:00:00+00:00'), bucket('2026-12-20T17:00:00+00:00', '2026-12-20T17:00:00+00:00')]
    expect(bucketRange(buckets, 0)).toEqual({ after: '2026-12-20T16:00:00.000Z', before: '2026-12-20T16:59:59.999Z' })
    expect(bucketRange(buckets, 1)).toEqual({ after: '2026-12-20T17:00:00.000Z', before: '2026-12-20T17:00:00.000Z' })
  })
})
