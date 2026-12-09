// @vitest-environment nuxt
import { describe, expect, test } from 'vitest'
import { AUDIT_EVENTS } from '#cwa/api/audit-log'
import type { AuditLogEntry } from '#cwa/api/audit-log'
import { AUDIT_EVENT_GROUPS, browserName, entryPerson, entrySummary, eventWords, isUnknownUsername, reasonWords } from './audit-log-values'

function entry(overrides: Partial<AuditLogEntry> = {}): AuditLogEntry {
  return {
    id: '1',
    createdAt: '2026-12-01T10:00:00+00:00',
    event: 'sign_in',
    outcome: 'success',
    reason: null,
    actor: { '@id': '/users/1', 'username': 'alice' },
    assistant: null,
    target: { '@id': '/users/1', 'type': 'User' },
    clientAddress: '192.0.2.10',
    userAgent: 'Browser',
    attemptFingerprint: null,
    ...overrides,
  }
}

describe('an event in words', () => {
  test('every event the API takes is in exactly one group of the filter and has words of its own', () => {
    const grouped = AUDIT_EVENT_GROUPS.flatMap(({ events }) => events)
    expect([...grouped].sort()).toEqual([...AUDIT_EVENTS].sort())
    for (const event of AUDIT_EVENTS) {
      expect(eventWords({ event, outcome: 'success' })).not.toBe(event)
      expect(eventWords({ event, outcome: 'success' })).not.toMatch(/_/)
    }
  })

  test.each([
    ['sign_in', 'success', 'Signed in'],
    ['sign_in', 'failure', 'Sign-in failed'],
    ['two_factor_locked', 'failure', 'Two-factor locked'],
    ['user_roles_changed', 'success', 'Roles changed'],
    ['username_changed', 'success', 'Username changed'],
    ['sso_linked', 'success', 'Sso linked'],
    ['sign_out_everywhere', 'success', 'Sign out everywhere'],
  ])('%s with %s reads “%s”', (event, outcome, words) => {
    expect(eventWords({ event, outcome })).toBe(words)
  })

  test.each([
    ['invalid_credentials', 'Wrong username or password'],
    ['account_status', 'Account disabled or not verified'],
    ['too_many_attempts', 'Too many attempts'],
    ['invalid_code', 'Wrong two-factor code'],
    ['two_factor_locked', 'Too many wrong two-factor codes'],
    ['passkey_rejected', 'Passkey rejected'],
  ])('the reason %s reads “%s”', (reason, words) => {
    expect(reasonWords(reason)).toBe(words)
  })

  test('no reason has no words', () => {
    expect(reasonWords(null)).toBeUndefined()
  })
})

describe('who did it', () => {
  test('a person is their username', () => {
    expect(entryPerson(entry())).toBe('alice')
  })

  test('an assistant acting for someone is named as their assistant', () => {
    expect(entryPerson(entry({ event: 'site_setting_changed', assistant: { id: 'c1', name: 'Claude' } }))).toBe('Claude, alice\'s assistant')
    expect(entryPerson(entry({ event: 'site_setting_changed', assistant: { id: 'c1', name: null } }))).toBe('alice\'s assistant')
  })

  test('connecting or disconnecting an assistant is done by the person, and the assistant is what it was done to', () => {
    const connected = entry({ event: 'assistant_connected', assistant: { id: 'c1', name: 'Claude' } })
    expect(entryPerson(connected)).toBe('alice')
    expect(entrySummary(connected)).toBe('alice · Claude')
  })

  test('with no actor, a request from someone not signed in is told apart from the console, which has no request', () => {
    expect(entryPerson(entry({ actor: null }))).toBe('Not signed in')
    expect(entryPerson(entry({ actor: null, clientAddress: null }))).toBe('Not signed in')
    expect(entryPerson(entry({ actor: null, clientAddress: null, userAgent: null }))).toBe('Console')
  })

  test('an actor the API knows only by id has no name', () => {
    expect(entryPerson(entry({ actor: { '@id': '/users/1', 'username': null } }))).toBe('A user with no username')
  })
})

describe('the row\'s summary', () => {
  test('a failed sign-in for an unknown name says so, with its reason', () => {
    const unknown = entry({ outcome: 'failure', reason: 'invalid_credentials', actor: null, target: null, attemptFingerprint: 'ab12' })
    expect(isUnknownUsername(unknown)).toBe(true)
    expect(entrySummary(unknown)).toBe('Not signed in · Unknown username · Wrong username or password')
  })

  test('an event about nothing with no fingerprint is not an unknown username', () => {
    expect(isUnknownUsername(entry({ target: null }))).toBe(false)
  })
})

describe('the browser', () => {
  test.each([
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Chrome 131 on macOS'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86', 'Edge 131 on Windows'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Firefox 133 on Linux'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 'Safari 18 on iOS'],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', 'Chrome 131 on Android'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', 'Safari 18 on macOS'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0', 'Opera 115 on Windows'],
    ['Firefox/133.0', 'Firefox 133'],
  ])('%s is %s', (agent, name) => {
    expect(browserName(agent)).toBe(name)
  })

  test('an agent no browser is found in is kept when short and cut short with an ellipsis when long', () => {
    expect(browserName('curl/8.4.0')).toBe('curl/8.4.0')
    expect(browserName(`python-requests/2.32.3 ${'x'.repeat(60)}`)).toBe(`python-requests/2.32.3 ${'x'.repeat(16)}…`)
    expect(browserName('   ')).toBeUndefined()
    expect(browserName(null)).toBeUndefined()
  })
})
