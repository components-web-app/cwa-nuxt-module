// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { resetLocalTimeZone } from '@internationalized/date'
import { createMemoryHistory, createRouter, routerKey } from 'vue-router'
import { axe } from '../../../../../../test/utils/axe'
import SecurityLog from './SecurityLog.vue'
import Segmented from '#cwa/templates/components/ui/Segmented.vue'
import DayRangePicker from '#cwa/templates/components/ui/DayRangePicker.vue'
import type { AuditLogEntry } from '#cwa/api/reports/audit-log'
import * as cwaComposable from '#cwa/composables/cwa'
import { httpError } from '../../../../../../test/utils/http-error'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

let events: CwaEvents

const { confirm, toast, ready } = vi.hoisted(() => ({ confirm: vi.fn(), toast: vi.fn(), ready: vi.fn(async () => true) }))
vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show: toast, dismiss: vi.fn() }) }))
vi.mock('#cwa/composables/internal/sso-step-up', () => ({ useSsoStepUp: () => ({ ready, reauthenticate: vi.fn(), showLanding: vi.fn() }) }))

enableAutoUnmount(afterEach)

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function entry(id: string, overrides: Partial<AuditLogEntry> = {}): AuditLogEntry {
  return {
    id,
    createdAt: '2026-12-01T10:00:00+00:00',
    event: 'sign_in',
    outcome: 'success',
    reason: null,
    actor: { '@id': '/users/1', 'username': 'alice' },
    assistant: null,
    target: { '@id': '/users/1', 'type': 'User' },
    clientAddress: '192.0.2.10',
    userAgent: CHROME,
    attemptFingerprint: null,
    ...overrides,
  }
}

function page(entries: AuditLogEntry[], totalItems = entries.length, number = 1) {
  return { '@id': '/_/audit_log_entries', '@type': 'AuditLog', totalItems, 'itemsPerPage': 50, 'page': number, entries }
}

function countsOf(overrides: Record<string, unknown> = {}) {
  return { totalItems: 1, failures: 0, timedOut: 0, from: null, to: null, buckets: [], values: { event: [], outcome: [], source: [], clientAddress: [], actor: [] }, ...overrides }
}

type Answer = unknown | (() => Promise<unknown>)

let router: ReturnType<typeof createRouter>

async function setup(answers: Answer[] = [page([entry('1')])], path = '/_cwa/settings#security', counts: Answer = countsOf()) {
  const left = [...answers]
  const fetch = vi.fn(async (path: string, _options: any = {}) => {
    const answer = path.endsWith('/counts') ? counts : left.length > 1 ? left.shift() : left[0]
    const value = typeof answer === 'function' ? await (answer as () => Promise<unknown>)() : answer
    if (value instanceof Error) {
      throw value
    }
    return value
  })
  const raw = vi.fn()
  const connectMercure = vi.fn()
  events = new CwaEvents(CWA_EVENTS)
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({ connectMercure, events, cwaFetch: { fetch: Object.assign(fetch, { raw }) }, auth: { user: {} } }) as never)
  router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:any(.*)', component: { render: () => null } }] })
  await router.push(path)
  const wrapper = mount(SecurityLog, {
    attachTo: document.body,
    global: {
      provide: { [routerKey as symbol]: router },
      stubs: { NuxtLink: { props: ['to'], template: '<a :href="JSON.stringify(to)"><slot /></a>' } },
    },
  })
  await flushPromises()
  return {
    wrapper,
    fetch,
    raw,
    connectMercure,
    reads: () => fetch.mock.calls.filter(([path]) => path === '/_/audit_log_entries').map(([, options]) => options.query),
    countReads: () => fetch.mock.calls.filter(([path]) => path === '/_/audit_log_entries/counts').map(([, options]) => options.query),
    rows: () => wrapper.findAll('[data-testid="log-list-line"]').map(row => words(row.element)),
    route: () => router.currentRoute.value,
  }
}

function words(element: Element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, node => node.parentElement?.closest('[data-testid^="security-filter-"], [data-testid^="security-hide-"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  const parts: string[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const part = node.textContent?.replace(/\s+/g, ' ').trim()
    part && parts.push(part)
  }
  return parts.join(' ')
}

function detail(testId: string) {
  const found = document.querySelector(`[data-testid="${testId}"]`)
  return found ? words(found) : undefined
}

async function openRow(wrapper: Awaited<ReturnType<typeof setup>>['wrapper'], index = 0) {
  await wrapper.findAll('[data-testid="log-list-line"]')[index]!.trigger('click')
  await flushPromises()
}

function segmented(wrapper: Awaited<ReturnType<typeof setup>>['wrapper'], label: string) {
  return wrapper.findAllComponents(Segmented).find(found => found.props('label') === label)!
}

function shortcuts(wrapper: Awaited<ReturnType<typeof setup>>['wrapper']) {
  return wrapper.findAll('[data-testid="security-log-shortcut"]')
}

function pressed(wrapper: Awaited<ReturnType<typeof setup>>['wrapper']) {
  return shortcuts(wrapper).filter(shortcut => shortcut.attributes('aria-pressed') === 'true').map(shortcut => shortcut.text())
}

beforeEach(() => {
  process.env.TZ = 'Europe/London'
  resetLocalTimeZone()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the list', () => {
  test('each event shows what happened in words, who did it and when, newest first as the API sends them', async () => {
    const { rows, reads, wrapper } = await setup([page([
      entry('3', { event: 'user_roles_changed', target: { '@id': '/users/2', 'type': 'User' }, createdAt: '2026-12-02T09:30:00+00:00' }),
      entry('2', { event: 'site_setting_changed', source: 'console', actor: null, target: { '@id': '/_/site_config_parameters/siteName', 'type': 'SiteConfigParameter', 'label': 'siteName' }, clientAddress: '192.0.2.10' }),
      entry('1', { event: 'sso_linked', reason: 'google', target: { '@id': '/users/1', 'type': 'User', 'label': 'alice' } }),
    ], 3)])
    expect(reads()).toEqual([{}])
    expect(rows()).toEqual([
      '09:30:00 Roles changed alice 192.0.2.10',
      '10:00:00 Site setting changed Console · siteName 192.0.2.10',
      '10:00:00 Linked account added alice · Google 192.0.2.10',
    ])
    expect(wrapper.get('[data-testid="security-log-count"]').text()).toBe('3 events')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a failure is marked in words and with a cross, with its reason, and a success has neither', async () => {
    const { rows, wrapper } = await setup([page([
      entry('2', { outcome: 'failure', reason: 'invalid_code', actor: null }),
      entry('1'),
    ])])
    expect(rows()).toEqual([
      '10:00:00 Failed: Sign-in failed Not signed in · Wrong two-factor code 192.0.2.10',
      '10:00:00 Signed in alice 192.0.2.10',
    ])
    const flags = wrapper.findAll('[data-testid="log-list-failed"]')
    expect(flags).toHaveLength(1)
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an assistant acting for someone is named as their assistant and marked as one', async () => {
    const { rows } = await setup([page([entry('1', { event: 'site_setting_changed', assistant: { id: 'c1', name: 'Claude' } })])])
    expect(rows()).toEqual(['10:00:00 Site setting changed Claude, alice\'s assistant 192.0.2.10'])
  })

  test('the bundle\'s newer events read in words, a session\'s end by its reason', async () => {
    const { rows } = await setup([page([
      entry('6', { event: 'impersonation_ended', actor: { '@id': '/users/9', 'username': 'root' }, target: { '@id': '/users/2', 'type': 'User', 'label': 'bob' } }),
      entry('5', { event: 'impersonation_started', actor: { '@id': '/users/9', 'username': 'root' }, target: { '@id': '/users/2', 'type': 'User', 'label': 'bob' } }),
      entry('4', { event: 'user_forgotten', actor: { '@id': '/users/9', 'username': 'root' }, target: null }),
      entry('3', { event: 'session_refresh', outcome: 'failure', reason: 'idle_timeout', target: { '@id': '/users/1', 'type': 'User', 'label': 'alice' } }),
      entry('2', { event: 'session_refresh', outcome: 'failure', reason: 'session_revoked', target: { '@id': '/users/1', 'type': 'User', 'label': 'alice' } }),
      entry('1', { event: 'sign_out_everywhere', target: { '@id': '/users/1', 'type': 'User', 'label': 'alice' } }),
      entry('0', { event: 'personal_data_exported', target: { '@id': '/users/1', 'type': 'User', 'label': 'alice' } }),
    ])])
    expect(rows()).toEqual([
      '10:00:00 Stopped acting as another user root · as bob 192.0.2.10',
      '10:00:00 Started acting as another user root · as bob 192.0.2.10',
      '10:00:00 User forgotten root 192.0.2.10',
      '10:00:00 Session ended after inactivity alice 192.0.2.10',
      '10:00:00 Failed: Ended session used again alice 192.0.2.10',
      '10:00:00 Signed out everywhere alice 192.0.2.10',
      '10:00:00 Personal data downloaded alice 192.0.2.10',
    ])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a session that timed out has no failure mark', async () => {
    const { wrapper } = await setup([page([entry('1', { event: 'session_refresh', outcome: 'failure', reason: 'idle_timeout' })])])
    expect(wrapper.findAll('[data-testid="log-list-failed"]')).toHaveLength(0)
  })

  test('a deleted user reads Deleted user, as who acted and as who it was about', async () => {
    const { rows } = await setup([page([
      entry('2', { event: 'user_disabled', target: { '@id': '/users/2', 'type': 'User', 'label': 'deleted-user-3f9a0c1d2e4b5a6f' } }),
      entry('1', { actor: { '@id': '/users/2', 'username': 'deleted-user-3f9a0c1d2e4b5a6f' }, target: { '@id': '/users/2', 'type': 'User', 'label': 'deleted-user-3f9a0c1d2e4b5a6f' } }),
    ])])
    expect(rows()).toEqual([
      '10:00:00 User disabled alice · for Deleted user 192.0.2.10',
      '10:00:00 Signed in Deleted user 192.0.2.10',
    ])
  })

  test('an event done while acting as someone names them, then the admin acting as them', async () => {
    const { rows } = await setup([page([entry('1', { event: 'password_changed', actor: { '@id': '/users/2', 'username': 'bob' }, target: { '@id': '/users/2', 'type': 'User', 'label': 'bob' }, impersonatedBy: { '@id': '/users/9', 'label': 'root' } })])])
    expect(rows()).toEqual(['10:00:00 Password changed bob (root acting as them) 192.0.2.10'])
  })

  test('a failed sign-in for a name nobody has says Unknown username', async () => {
    const { rows } = await setup([page([entry('1', { outcome: 'failure', reason: 'invalid_credentials', actor: null, target: null, attemptFingerprint: 'f00d' })])])
    expect(rows()).toEqual(['10:00:00 Failed: Sign-in failed Not signed in · Unknown username · Wrong username or password 192.0.2.10'])
  })

  test('with nothing recorded it says so, and says how long entries are kept without stating it as fact', async () => {
    const { wrapper } = await setup([page([])])
    expect(wrapper.get('[data-testid="log-list-empty"]').text()).toBe('No security events yet. Sign-ins, account changes and setting changes show here.')
    expect(wrapper.find('[data-testid="security-log-clear-filters"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="security-log-retention"]').text()).toBe('Entries are kept for a year and IP addresses for 90 days, unless the API is configured otherwise.')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test.each([
    [401, 'Your session has ended.', 'Sign in again to see the security log.'],
    [403, 'Your account can\'t read the security log.', 'Only a user admin can see who signed in and what changed on accounts.'],
  ])('a %s says why there is no log, in words, with nothing to retry and no filters', async (status, title, text) => {
    const { wrapper } = await setup([httpError(status)])
    const alert = wrapper.get('[data-testid="security-log-unavailable"]')
    expect(alert.text()).toContain(title)
    expect(alert.text()).toContain(text)
    expect(wrapper.find('[data-testid="log-list-retry"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="security-log-filters"]').exists()).toBe(false)
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test.each([
    ['event must be one of sign_in.', 'The API refused the Event filter. Change it, or clear the filters.'],
    ['actor must be the IRI of a user.', 'The API refused the Person filter. Change it, or clear the filters.'],
    ['createdAt[after] must be an RFC 3339 date and time.', 'The API refused the Dates filter. Change it, or clear the filters.'],
    ['Bad Request', 'The API refused these filters. Change them, or clear the filters.'],
  ])('a 400 saying “%s” is told in words, and Clear filters reads the whole log', async (detailText, message) => {
    const { wrapper, route, rows } = await setup([httpError(400, { detail: detailText }), page([entry('1')])], '/_cwa/settings?actor=%2F_%2Fpages%2F1#security')
    expect(wrapper.get('[data-testid="alert"]').text()).toContain(message)
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="security-log-clear-filters"]').trigger('click')
    await flushPromises()
    expect(route().query).toEqual({})
    expect(route().hash).toBe('#security')
    expect(rows()).toEqual(['10:00:00 Signed in alice 192.0.2.10'])
    expect(wrapper.find('[data-testid="alert"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="security-log-clear-filters"]').exists()).toBe(false)
  })

  test('a failure keeps the events already shown, dimmed, and Retry reads them again', async () => {
    const { wrapper, rows, reads } = await setup([page([entry('1')]), httpError(500), page([entry('2', { event: 'sign_out' })])])
    await router.replace({ hash: '#security', query: { outcome: 'success' } })
    await flushPromises()
    expect(wrapper.get('[data-testid="alert"]').text()).toContain('The security log couldn\'t be loaded. The server answered 500.')
    expect(wrapper.find('[data-testid="security-log-clear-filters"]').exists()).toBe(false)
    expect(rows()).toEqual(['10:00:00 Signed in alice 192.0.2.10'])
    expect(wrapper.get('[data-testid="log-list"]').element.parentElement!.className).toContain('cwa:opacity-60')
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="log-list-retry"]').trigger('click')
    await flushPromises()
    expect(reads()).toEqual([{}, { outcome: 'success' }, { outcome: 'success' }])
    expect(rows()).toEqual(['10:00:00 Signed out alice 192.0.2.10'])
    expect(wrapper.find('[data-testid="alert"]').exists()).toBe(false)
  })

  test('a connection that failed asks to check it', async () => {
    const { wrapper } = await setup([httpError()])
    expect(wrapper.get('[data-testid="alert"]').text()).toContain('The security log couldn\'t be loaded. Check your connection, then try again.')
  })

  test('an answer to an older request never replaces a newer one', async () => {
    let answerFirst: (value: unknown) => void = () => {}
    const slow = () => new Promise((resolve) => {
      answerFirst = resolve
    })
    const { rows } = await setup([slow, page([entry('new', { event: 'sign_out' })])])
    await router.replace({ hash: '#security', query: { event: 'sign_out' } })
    await flushPromises()
    answerFirst(page([entry('old')]))
    await flushPromises()
    expect(rows()).toEqual(['10:00:00 Signed out alice 192.0.2.10'])
  })

  test('more than a page of events gets paging, kept in the query with the tab', async () => {
    const { wrapper, reads, route } = await setup([page([entry('1')], 75), page([entry('51')], 75, 2)])
    await wrapper.get('[data-testid="pagination"] button[aria-label="Next page"]').trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ page: '2', upTo: '1' })
    expect(route().hash).toBe('#security')
    expect(reads().at(-1)).toEqual({ page: '2', upTo: '1' })
  })
})

describe('a place kept while new events arrive', () => {
  async function turn(wrapper: Awaited<ReturnType<typeof setup>>['wrapper'], button: string) {
    await wrapper.get(`[data-testid="pagination"] button[aria-label="${button}"]`).trigger('click')
    await flushPromises()
  }

  test('every page is read up to the first event of page 1 as it was first read, page 1 included, and so are the chart and totals, or an event would be shown twice', async () => {
    const { wrapper, reads, countReads, route } = await setup([page([entry('e75')], 125), page([entry('e25')], 125, 2), page([entry('e1')], 125, 3), page([entry('e75')], 125)])
    await turn(wrapper, 'Next page')
    await turn(wrapper, 'Next page')
    await turn(wrapper, 'Page 1')
    expect(reads()).toEqual([{}, { page: '2', upTo: 'e75' }, { page: '3', upTo: 'e75' }, { upTo: 'e75' }])
    expect(route().query).toEqual({ upTo: 'e75' })
    expect(countReads()).toEqual([{ buckets: '30' }, { buckets: '30', upTo: 'e75' }])
  })

  test('a reload or a shared link keeps its place, with no filter named for it', async () => {
    const { reads, countReads, wrapper } = await setup([page([], 0)], '/_cwa/settings?page=2&upTo=e75#security')
    expect(reads()).toEqual([{ page: '2', upTo: 'e75' }])
    expect(countReads()).toEqual([{ buckets: '30', upTo: 'e75' }])
    expect(wrapper.get('[data-testid="log-list-empty"]').text()).toContain('No security events yet.')
    expect(wrapper.find('[data-testid="security-log-clear-filters"]').exists()).toBe(false)
  })

  test('an old link to a later page has no first page to go by, so it sends no place until page 1 has been read', async () => {
    const { wrapper, reads } = await setup([page([entry('e25')], 125, 2), page([entry('e1')], 125, 3), page([entry('e75')], 125), page([entry('e25')], 125, 2)], '/_cwa/settings?page=2#security')
    await turn(wrapper, 'Next page')
    await turn(wrapper, 'Page 1')
    await turn(wrapper, 'Next page')
    expect(reads()).toEqual([{ page: '2' }, { page: '3' }, {}, { page: '2', upTo: 'e75' }])
  })

  test('a filter, a search or Clear filters starts from the newest event again', async () => {
    const { wrapper, route, reads } = await setup([page([entry('e75')], 125)], '/_cwa/settings?page=2&upTo=e75#security')
    await shortcuts(wrapper)[0]!.trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ event: 'sign_in', outcome: 'failure' })
    expect(reads().at(-1)).toEqual({ event: 'sign_in', outcome: 'failure' })
  })

  test('the first event of another filter\'s list is never the place, even while the new list is still loading', async () => {
    const { wrapper, route } = await setup([page([entry('e75')], 125), () => new Promise(() => {})])
    await shortcuts(wrapper)[0]!.trigger('click')
    await flushPromises()
    await turn(wrapper, 'Next page')
    expect(route().query).toEqual({ event: 'sign_in', outcome: 'failure', page: '2' })
  })

  test('an event the log no longer keeps drops the place and reads page 1 once, with no error on the list or the chart', async () => {
    const lost = httpError(400, { detail: 'Bad Request', parameter: 'upTo' })
    let counted = 0
    const { reads, countReads, route, rows, wrapper } = await setup([lost, page([entry('1')])], '/_cwa/settings?page=2&upTo=gone&event=sign_in#security', async () => {
      if (!counted++) {
        throw lost
      }
      return countsOf()
    })
    await flushPromises()
    expect(reads()).toEqual([{ page: '2', upTo: 'gone', event: 'sign_in' }, { event: 'sign_in' }])
    expect(countReads()).toEqual([{ buckets: '30', upTo: 'gone', event: 'sign_in' }, { buckets: '30', event: 'sign_in' }])
    expect(route().query).toEqual({ event: 'sign_in' })
    expect(rows()).toHaveLength(1)
    expect(wrapper.find('[data-testid="alert"]').exists()).toBe(false)
  })

  test('when only the counts find the event gone, the list starts again with them', async () => {
    let counted = 0
    const { reads, route, wrapper } = await setup([page([entry('1')])], '/_cwa/settings?page=2&upTo=gone#security', async () => {
      if (!counted++) {
        throw httpError(400, { parameter: 'upTo' })
      }
      return countsOf()
    })
    await flushPromises()
    expect(route().query).toEqual({})
    expect(reads().at(-1)).toEqual({})
    expect(wrapper.find('[data-testid="security-log-counts-failed"]').exists()).toBe(false)
  })

  test('when only the list finds the event gone, the counts start again with it', async () => {
    const { reads, countReads, route, rows } = await setup([httpError(400, { parameter: 'upTo' }), page([entry('1')])], '/_cwa/settings?page=2&upTo=gone#security')
    await flushPromises()
    expect(route().query).toEqual({})
    expect(reads()).toEqual([{ page: '2', upTo: 'gone' }, {}])
    expect(countReads()).toEqual([{ buckets: '30', upTo: 'gone' }, { buckets: '30' }])
    expect(rows()).toHaveLength(1)
  })

  test('a filter the API refuses keeps the place and is named, as the place is not what is wrong', async () => {
    const { reads, route, wrapper } = await setup([httpError(400, { parameter: 'actor' })], '/_cwa/settings?actor=x&page=2&upTo=e75#security')
    expect(reads()).toHaveLength(1)
    expect(route().query).toEqual({ actor: 'x', page: '2', upTo: 'e75' })
    expect(wrapper.get('[data-testid="alert"]').text()).toContain('The API refused the Person filter.')
  })

  test('an API that refuses the place when none was sent is an ordinary refusal, never read again in a loop', async () => {
    const { reads, countReads, wrapper } = await setup([httpError(400, { parameter: 'upTo' })], undefined, httpError(400, { parameter: 'upTo' }))
    expect(reads()).toHaveLength(1)
    expect(countReads()).toHaveLength(1)
    expect(wrapper.get('[data-testid="alert"]').text()).toContain('The API refused these filters.')
  })
})

describe('events that arrive while it is open', () => {
  type Live = (query: Record<string, string>) => unknown

  async function live(answer: Live, { first = page([entry('e9')], 125), path }: { first?: Answer, path?: string } = {}) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const mounted = await setup([first], path)
    const answerOther = mounted.fetch.getMockImplementation()!
    const background = () => mounted.fetch.mock.calls.filter(([, options]) => options.background)
    mounted.fetch.mockImplementation(async (path: string, options: any = {}) => {
      if (!options.background) {
        return answerOther(path, options)
      }
      const value = await answer(options.query)
      if (value instanceof Error) {
        throw value
      }
      return value
    })
    return {
      ...mounted,
      background,
      asked: () => background().map(([, options]) => options.query),
      button: () => mounted.wrapper.find('[data-testid="security-log-new"]'),
      async message() {
        const taken = await events.ask('cwa:mercure:received', { message: { '@type': 'CwaAuditLogUpdate' } as never })
        await flushPromises()
        return taken
      },
      async wait(ms: number) {
        await vi.advanceTimersByTimeAsync(ms)
        await flushPromises()
      },
    }
  }

  function visible(state: DocumentVisibilityState) {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  }

  test('a message reads how many are newer than the first event, in the background and never retried, and says so politely in a button, moving no line', async () => {
    const { wrapper, message, asked, background, button, rows } = await live(() => page([entry('e12'), entry('e11'), entry('e10')], 3))
    const before = rows()
    const status = wrapper.get('[data-testid="security-log-count"]').element.parentElement!.querySelector('[role="status"]')!
    expect(status.textContent).toBe('')
    await message()
    expect(asked()).toEqual([{ newerThan: 'e9' }])
    expect(background()[0]).toEqual(['/_/audit_log_entries', expect.objectContaining({ background: true, retry: 0 })])
    expect(button().text()).toBe('3 new events')
    expect(status.contains(button().element)).toBe(true)
    expect(rows()).toEqual(before)
    vi.useRealTimers()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('opening the log asks for the Mercure connection, as a page opened at its own address has read nothing that names the hub, and through the log itself, which is all a user admin may read', async () => {
    const { connectMercure } = await setup()
    expect(connectMercure).toHaveBeenCalledExactlyOnceWith('/_/audit_log_entries')
  })

  test('one new event is singular, and none shows nothing', async () => {
    let total = 0
    const { message, button } = await live(() => page([], total))
    await message()
    expect(button().exists()).toBe(false)
    total = 1
    await message()
    expect(button().text()).toBe('1 new event')
  })

  test('each message is read again 6 seconds later, as the API sends one message for everything in 5 seconds', async () => {
    const { message, wait, asked } = await live(() => page([], 1))
    await message()
    await wait(5000)
    await message()
    expect(asked()).toHaveLength(2)
    await wait(5999)
    expect(asked()).toHaveLength(2)
    await wait(1)
    expect(asked()).toHaveLength(3)
    await wait(20000)
    expect(asked()).toHaveLength(3)
  })

  test('with no message it checks once a minute, only while the tab is visible', async () => {
    const { wait, asked, button } = await live(() => page([], 2))
    await wait(59999)
    expect(asked()).toHaveLength(0)
    await wait(1)
    expect(asked()).toHaveLength(1)
    expect(button().text()).toBe('2 new events')
    visible('hidden')
    await wait(120000)
    expect(asked()).toHaveLength(1)
    visible('visible')
    await wait(60000)
    expect(asked()).toHaveLength(2)
  })

  test('asks with the filters on screen and the place kept, never the page', async () => {
    const { message, asked } = await live(() => page([], 2), { path: '/_cwa/settings?event=sign_in&hideActor=%2Fusers%2F1&q=sam&page=2&upTo=e75#security' })
    await message()
    expect(asked()).toEqual([{ 'event': 'sign_in', 'not[actor]': '/users/1', 'q': 'sam', 'newerThan': 'e75' }])
  })

  test.each([
    ['an empty log', page([], 0), undefined, 2, '2 new events'],
    ['an old link to a later page', page([entry('e25')], 125), '/_cwa/settings?page=2#security', 128, '3 new events'],
    ['a log that has been cleared out since', page([entry('e25')], 125), '/_cwa/settings?page=2#security', 100, undefined],
  ])('%s has no event to go by, so the totals are compared', async (_name, first, path, total, words) => {
    const { message, asked, button } = await live(() => page([], total), { first, path })
    await message()
    expect(asked()).toEqual([{}])
    expect(button().exists() ? button().text() : undefined).toBe(words)
  })

  test.each([
    ['days that have passed', 'from=2026-01-01&to=2026-01-02', 0],
    ['between two fixed times', 'after=2026-01-01T00%3A00%3A00.000Z&before=2126-01-01T00%3A00%3A00.000Z', 0],
    ['days that have not passed', 'from=2026-01-01&to=2126-01-02', 1],
    ['the last 24 hours', 'period=24h', 1],
  ])('looking at %s (%s) reads %i times, as nothing new can be among events that have ended', async (_name, query, reads) => {
    const { message, asked } = await live(() => page([], 1), { path: `/_cwa/settings?${query}#security` })
    await message()
    expect(asked()).toHaveLength(reads as number)
  })

  test('pressing it starts from the newest event with the filters kept, closes the open line, counts again and moves the focus to the list', async () => {
    const { wrapper, message, button, reads, countReads, route } = await live(() => page([], 3), { path: '/_cwa/settings?event=sign_in&page=2&upTo=e75#security' })
    await openRow(wrapper)
    await message()
    await button().trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ event: 'sign_in' })
    expect(reads().at(-1)).toEqual({ event: 'sign_in' })
    expect(countReads()).toEqual([{ buckets: '30', event: 'sign_in', upTo: 'e75' }, { buckets: '30', event: 'sign_in' }])
    expect(button().exists()).toBe(false)
    expect(wrapper.find('[data-testid="log-list-detail"]').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('[data-log-list]').element)
  })

  test('pressing it on page 1, where the address does not change, still reads the list and the counts once more', async () => {
    const { message, button, fetch } = await live(() => page([], 3))
    await message()
    fetch.mockClear()
    await button().trigger('click')
    await flushPromises()
    expect(fetch.mock.calls.map(([path]) => path).sort()).toEqual(['/_/audit_log_entries', '/_/audit_log_entries/counts'])
    expect(button().exists()).toBe(false)
  })

  test('turning the page keeps the number, and a filter drops it with any answer still on its way', async () => {
    let answerLate: (value: unknown) => void = () => {}
    let late = false
    const { wrapper, message, button } = await live(() => late ? new Promise(resolve => (answerLate = resolve)) : page([], 3))
    await message()
    await wrapper.get('[data-testid="pagination"] button[aria-label="Next page"]').trigger('click')
    await flushPromises()
    expect(button().text()).toBe('3 new events')
    late = true
    await message()
    await shortcuts(wrapper)[0]!.trigger('click')
    await flushPromises()
    expect(button().exists()).toBe(false)
    answerLate(page([], 9))
    await flushPromises()
    expect(button().exists()).toBe(false)
  })

  test('nothing is read while the list itself is loading or failed, as there is nothing to compare with', async () => {
    const { message, asked } = await live(() => page([], 3), { first: httpError(500) })
    await message()
    expect(asked()).toEqual([])
  })

  test('a filter whose list failed asks nothing, as the events still shown are another filter\'s', async () => {
    const { wrapper, message, asked, fetch } = await live(() => page([], 3))
    const answer = fetch.getMockImplementation()!
    fetch.mockImplementation(async (path: string, options: any = {}) => {
      if (!options.background && options.query.event) {
        throw httpError(500)
      }
      return answer(path, options)
    })
    await shortcuts(wrapper)[0]!.trigger('click')
    await flushPromises()
    await message()
    expect(asked()).toEqual([])
  })

  test.each([401, 403, 404])('a %i stops every later read, as the API records a refusal and each record sends another message', async (status) => {
    const { message, wait, asked } = await live(() => httpError(status))
    await message()
    expect(asked()).toHaveLength(1)
    await message()
    await wait(120000)
    expect(asked()).toHaveLength(1)
  })

  test.each([[500], [429], [400], [undefined]])('after a failure such as %s it waits for the next message or minute, and shows no error', async (status) => {
    const { wrapper, message, wait, asked, button } = await live(() => asked().length === 1 ? httpError(status, { parameter: 'newerThan' }) : page([], 2))
    await wait(60000)
    expect(asked()).toHaveLength(1)
    await wait(30000)
    expect(asked()).toHaveLength(1)
    expect(wrapper.find('[data-testid="alert"]').exists()).toBe(false)
    await message()
    expect(asked()).toHaveLength(2)
    expect(button().text()).toBe('2 new events')
  })

  test('while open the log takes its own Mercure message, and closing it ends every timer and stops listening', async () => {
    const { wrapper, message, wait, asked } = await live(() => page([], 1))
    expect(await message()).toBe(true)
    wrapper.unmount()
    expect(vi.getTimerCount()).toBe(0)
    expect(await message()).toBeUndefined()
    await wait(120000)
    expect(asked()).toHaveLength(1)
  })
})

describe('Export', () => {
  const saved: { name: string, blob: Blob }[] = []

  beforeEach(() => {
    saved.length = 0
    confirm.mockReset()
    toast.mockReset()
    let made!: Blob
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      made = blob as Blob
      return 'blob:log'
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ name: this.download, blob: made })
    })
  })

  async function pressExport(wrapper: Awaited<ReturnType<typeof setup>>['wrapper']) {
    await wrapper.get('[data-testid="security-log-export"]').trigger('click')
    await flushPromises()
  }

  const lines = () => confirm.mock.calls[0]![0].lines.map(({ text }: { text: string }) => text)

  test('asks first, saying what the file holds and that the export is recorded, then for the password, and saves the events the filters show', async () => {
    const { wrapper, raw } = await setup([page([entry('1')], 125, 2)], '/_cwa/settings?event=sign_in&page=2&upTo=e75#security')
    raw.mockResolvedValue({ _data: new Blob(['\uFEFFWhen']), headers: new Headers({ 'content-disposition': 'attachment; filename=security-log-2026-12-20.csv' }) })
    confirm.mockImplementation(async ({ password }) => password.submit('secret', '123456'))
    await pressExport(wrapper)
    expect(confirm.mock.calls[0]![0]).toMatchObject({ title: 'Export the security log?', go: 'Export', keep: 'Cancel', tone: 'accent' })
    expect(lines()).toEqual([
      'This downloads a CSV file of the events the current filters show.',
      'The file holds people\'s names and IP addresses, so keep it somewhere safe. The export is recorded in this log.',
    ])
    expect(ready).toHaveBeenCalledWith({ button: 'Export', hash: '#security' })
    expect(raw).toHaveBeenCalledExactlyOnceWith('/_/audit_log_entries/export', expect.objectContaining({ query: { event: 'sign_in' }, body: { password: 'secret', twoFactorCode: '123456' } }))
    expect(saved.map(({ name }) => name)).toEqual(['security-log-2026-12-20.csv'])
    expect(saved[0]!.blob.type).toBe('text/csv;charset=utf-8')
    expect(toast).not.toHaveBeenCalled()
  })

  test.each([
    [10000, undefined],
    [12345, 'Only the newest 10,000 of the 12,345 events are included. Use the filters to export the others.'],
  ])('with %i events it says beforehand what is left out: %s', async (total, words) => {
    const { wrapper } = await setup([page([entry('1')], total)])
    await pressExport(wrapper)
    expect(lines().find((text: string) => text.startsWith('Only'))).toBe(words)
  })

  test('a refused export says why, and saves nothing', async () => {
    const { wrapper, raw } = await setup()
    raw.mockRejectedValue(httpError(403))
    confirm.mockImplementation(async ({ password }) => password.submit('secret'))
    await pressExport(wrapper)
    expect(toast).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'The security log wasn\'t exported.', description: 'Only a user admin can export the security log.' })
    expect(saved).toEqual([])
  })

  test('pressing it again while it asks opens no second dialog', async () => {
    const { wrapper } = await setup()
    confirm.mockReturnValue(new Promise(() => {}))
    await pressExport(wrapper)
    await pressExport(wrapper)
    expect(confirm).toHaveBeenCalledTimes(1)
  })

  test('with no events it is unavailable and says so', async () => {
    const { wrapper } = await setup([page([])])
    expect(wrapper.get('[data-testid="security-log-export"]').attributes('aria-disabled')).toBe('true')
    expect(wrapper.get('[data-testid="security-log-export"]').attributes('title')).toBe('There are no events to export.')
    await pressExport(wrapper)
    expect(confirm).not.toHaveBeenCalled()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an export shows in the log with how many events it held, which is nothing to narrow to', async () => {
    const { wrapper, rows } = await setup([page([
      entry('2', { event: 'audit_log_exported', target: { '@id': null, 'type': 'AuditLog', 'label': '312' } }),
      entry('1', { event: 'audit_log_exported', target: { '@id': null, 'type': 'AuditLog', 'label': '1' } }),
    ])])
    expect(rows()).toEqual([
      '10:00:00 Security log exported alice · 312 events 192.0.2.10',
      '10:00:00 Security log exported alice · 1 event 192.0.2.10',
    ])
    await openRow(wrapper)
    expect(document.querySelector('[data-testid="security-filter-target"]')).toBeNull()
    expect(document.querySelector('[data-testid="security-filter-actor"]')).not.toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
  })
})

describe('filters kept in the query', () => {
  test('are read from the query on opening, into the request and the controls, and anything the API would refuse is left out', async () => {
    const { reads, wrapper } = await setup(undefined, '/_cwa/settings?actor=%2Fusers%2F1&event=sign_in&outcome=failure&target=%2Fusers%2F2&from=2026-07-01&to=2026-07-02&page=2#security')
    expect(reads()).toEqual([{
      'actor': '/users/1',
      'event': 'sign_in',
      'outcome': 'failure',
      'target': '/users/2',
      'createdAt[after]': '2026-06-30T23:00:00.000Z',
      'createdAt[before]': '2026-07-02T22:59:59.999Z',
      'page': '2',
    }])
    expect(pressed(wrapper)).toEqual(['Failed sign-ins'])
    expect(wrapper.get('[data-testid="day-range-trigger"]').text()).toBe('1 Jul 2026 – 2 Jul 2026')
    const unknown = await setup(undefined, '/_cwa/settings?event=coffee&outcome=maybe#security')
    expect(unknown.reads()).toEqual([{}])
  })

  test('a day range goes into the query as days and to the API as the editor\'s whole days', async () => {
    const { wrapper, route, reads } = await setup()
    expect(wrapper.findComponent(DayRangePicker).exists()).toBe(false)
    segmented(wrapper, 'Period').vm.$emit('update:modelValue', 'custom')
    await flushPromises()
    expect(route().query).toEqual({})
    wrapper.getComponent(DayRangePicker).vm.$emit('update:modelValue', ['2026-12-01', '2026-12-03'])
    await flushPromises()
    expect(route().query).toEqual({ from: '2026-12-01', to: '2026-12-03' })
    expect(reads().at(-1)).toEqual({ 'createdAt[after]': '2026-12-01T00:00:00.000Z', 'createdAt[before]': '2026-12-03T23:59:59.999Z' })
  })

  test('nothing matching says so apart from an empty log, and Clear filters clears every filter but keeps the tab', async () => {
    const { wrapper, route } = await setup([page([]), page([entry('1')])], '/_cwa/settings?event=user_deleted&outcome=failure#security')
    expect(wrapper.get('[data-testid="log-list-empty"]').text()).toBe('No events match these filters.')
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="security-log-clear-filters"]').trigger('click')
    await flushPromises()
    expect(route().query).toEqual({})
    expect(route().hash).toBe('#security')
  })

  test('the person and the item are narrowed to from an entry, named, and can be cleared one by one', async () => {
    const { wrapper, route } = await setup([page([entry('1', { target: { '@id': '/users/2', 'type': 'User', 'label': 'bob' } })])])
    await openRow(wrapper)
    document.querySelector<HTMLElement>('[data-testid="security-filter-actor"]')!.click()
    await flushPromises()
    expect(wrapper.find('[data-testid="log-list-detail"]').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('[data-log-list]').element)
    expect(route().query).toEqual({ actor: '/users/1' })
    expect(wrapper.get('[data-testid="security-log-clear-actor"]').text()).toBe('Events by alice')
    await openRow(wrapper)
    document.querySelector<HTMLElement>('[data-testid="security-filter-target"]')!.click()
    await flushPromises()
    expect(route().query).toEqual({ actor: '/users/1', target: '/users/2' })
    expect(wrapper.get('[data-testid="security-log-clear-target"]').text()).toBe('Events about bob')
    await wrapper.get('[data-testid="security-log-clear-actor"]').trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ target: '/users/2' })
    expect(route().hash).toBe('#security')
  })

  test('only a deleted user\'s events can still be shown, since the API filters by the user\'s IRI, which a deleted user keeps', async () => {
    const { wrapper, route } = await setup([page([entry('1', { actor: { '@id': '/users/2', 'username': 'deleted-user-3f9a0c1d2e4b5a6f' } })])])
    await openRow(wrapper)
    expect(document.querySelector('[data-testid="security-filter-actor"]')!.getAttribute('aria-label')).toBe('Only this: this deleted user')
    document.querySelector<HTMLElement>('[data-testid="security-filter-actor"]')!.click()
    await flushPromises()
    expect(route().query).toEqual({ actor: '/users/2' })
    expect(wrapper.get('[data-testid="security-log-clear-actor"]').text()).toBe('Events by Deleted user')
  })

  test('a user is named by the label their entries carry, and an older entry with none as “one user”', async () => {
    const labelled = await setup([page([entry('1', { actor: null, source: 'anonymous', outcome: 'failure', reason: 'invalid_credentials', target: { '@id': '/users/2', 'type': 'User', 'label': 'bob' } })])], '/_cwa/settings?target=%2Fusers%2F2#security')
    expect(labelled.wrapper.get('[data-testid="security-log-clear-target"]').text()).toBe('Events about bob')
    expect(labelled.rows()).toEqual(['10:00:00 Failed: Sign-in failed Not signed in · for bob · Wrong username or password 192.0.2.10'])
    const older = await setup([page([entry('1', { target: { '@id': '/users/2', 'type': 'User' } }), entry('2', { actor: { '@id': '/users/2', 'username': 'bob' } })])], '/_cwa/settings?target=%2Fusers%2F2#security')
    expect(older.wrapper.get('[data-testid="security-log-clear-target"]').text()).toBe('Events about one user')
  })

  test('an item that is not a user is named by its type, and one not on screen by nothing but “one item”', async () => {
    const keyed = await setup([page([entry('1', { event: 'site_setting_changed', target: { '@id': '/_/site_config_parameters/siteName', 'type': 'SiteConfigParameter', 'label': 'siteName' } })])], '/_cwa/settings?target=%2F_%2Fsite_config_parameters%2FsiteName#security')
    expect(keyed.wrapper.get('[data-testid="security-log-clear-target"]').text()).toBe('Events about siteName')
    const shown = await setup([page([entry('1', { event: 'site_setting_changed', target: { '@id': '/_/site_config_parameters/siteName', 'type': 'SiteConfigParameter' } })])], '/_cwa/settings?target=%2F_%2Fsite_config_parameters%2FsiteName#security')
    expect(shown.wrapper.get('[data-testid="security-log-clear-target"]').text()).toBe('Events about one site config parameter')
    const missing = await setup([page([])], '/_cwa/settings?target=%2Fusers%2F9#security')
    expect(missing.wrapper.get('[data-testid="security-log-clear-target"]').text()).toBe('Events about one item')
  })
})

describe('an event opened', () => {
  test('a provider sign-in names the provider beside a plain success', async () => {
    const signIn = await setup([page([entry('1', { reason: 'sso_google' })])])
    await openRow(signIn.wrapper)
    expect(detail('security-entry-result')).toBe('Success')
    expect(detail('security-entry-provider')).toBe('Google')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a password sign-in has no provider', async () => {
    const { wrapper } = await setup([page([entry('1')])])
    await openRow(wrapper)
    expect(detail('security-entry-provider')).toBeUndefined()
  })

  test('shows when, the result, who, the item, the IP address and the browser, below its line, and pressing the line again closes it', async () => {
    const { wrapper } = await setup([page([entry('1', { target: { '@id': '/users/2', 'type': 'User', 'label': 'bob' } })])])
    await openRow(wrapper)
    expect(wrapper.get('[data-testid="log-list-line"] .cwa\\:font-semibold').text()).toBe('Signed in')
    expect(detail('security-entry-result')).toBe('Success')
    expect(detail('security-entry-person')).toBe('alice')
    expect(detail('security-entry-target')).toBe('bob /users/2 Open this user')
    expect(document.querySelector('[data-testid="security-entry-target"] [data-testid="copy-text"]')!.getAttribute('aria-label')).toBe('Copy ID /users/2')
    expect(JSON.parse(document.querySelector('[data-testid="security-entry-open-user"]')!.getAttribute('href')!)).toEqual({ name: '_cwa-users-user-iri', params: { iri: '/users/2' } })
    expect(detail('security-entry-address')).toBe('192.0.2.10')
    expect(detail('security-entry-browser')).toBe(`Chrome 131 on macOS ${CHROME}`)
    expect(await axe(document.body)).toHaveNoViolations()
    expect(detail('security-entry-when')).toBe('Tuesday 1 December 2026, 10:00:00')
    await openRow(wrapper)
    expect(wrapper.find('[data-testid="log-list-detail"]').exists()).toBe(false)
  })

  test('a failure says so with a Failed badge and its reason', async () => {
    const { wrapper } = await setup([page([entry('1', { outcome: 'failure', reason: 'account_status', actor: null })])])
    await openRow(wrapper)
    expect(wrapper.get('[data-testid="log-list-line"] .cwa\\:font-semibold').text()).toBe('Sign-in failed')
    expect(detail('security-entry-result')).toBe('Failed Account disabled or not verified')
    expect(document.querySelector('[data-testid="security-entry-result"] [data-testid="badge-mark"]')).not.toBeNull()
    expect(detail('security-entry-person')).toBe('Not signed in')
    expect(document.querySelector('[data-testid="security-filter-actor"]')).toBeNull()
  })

  test('a refused request reads Access refused with its reason, and the resource it asked for as its item', async () => {
    const { wrapper } = await setup([page([entry('1', { event: 'access_denied', outcome: 'failure', reason: 'cannot_publish', target: { '@id': '/component/html_contents/1', 'type': 'HtmlContent' } })])])
    await openRow(wrapper)
    expect(wrapper.get('[data-testid="log-list-line"] .cwa\\:font-semibold').text()).toBe('Access refused')
    expect(detail('security-entry-result')).toBe('Failed Cannot publish')
    expect(detail('security-entry-target')).toBe('/component/html_contents/1')
  })

  test('an unknown username shows its fingerprint as text with Copy, and no item', async () => {
    const { wrapper } = await setup([page([entry('1', { outcome: 'failure', reason: 'invalid_credentials', actor: null, target: null, attemptFingerprint: 'f00d' })])])
    await openRow(wrapper)
    expect(detail('security-entry-unknown-username')).toBe('Unknown username')
    expect(detail('security-entry-fingerprint')).toBe('f00d The same name tried again has the same fingerprint, so repeated attempts can be matched.')
    expect(document.querySelector('[data-testid="security-entry-fingerprint"] [data-testid="copy-text"]')!.getAttribute('aria-label')).toBe('Copy fingerprint f00d')
    expect(document.querySelector('[data-testid="security-entry-target"]')).toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an assistant\'s event names the assistant with its badge, and has no user to open', async () => {
    const acting = await setup([page([entry('1', { event: 'site_setting_changed', assistant: { id: 'c1', name: 'Claude' }, target: { '@id': '/_/site_config_parameters/siteName', 'type': 'SiteConfigParameter' } })])])
    await openRow(acting.wrapper)
    expect(detail('security-entry-person')).toBe('Claude, alice\'s assistant Assistant')
    expect(detail('security-entry-target')).toBe('/_/site_config_parameters/siteName')
    expect(document.querySelector('[data-testid="security-entry-open-user"]')).toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('connecting an assistant is done by the person, and names the assistant it connected', async () => {
    const connected = await setup([page([entry('1', { event: 'assistant_connected', assistant: { id: 'c1', name: 'Claude' } })])])
    await openRow(connected.wrapper)
    expect(detail('security-entry-person')).toBe('alice')
    expect(detail('security-entry-assistant-name')).toBe('Claude')
  })

  test('a deleted user is not opened, and an entry with no address or browser says none was kept', async () => {
    const { wrapper } = await setup([page([entry('1', { event: 'user_deleted', target: { '@id': '/users/2', 'type': 'User' }, clientAddress: null, userAgent: null })])])
    await openRow(wrapper)
    expect(detail('security-entry-target')).toBe('/users/2')
    expect(detail('security-entry-address')).toBe('None kept')
    expect(detail('security-entry-browser')).toBe('None recorded')
  })

  test('a deleted user is named Deleted user, with the pseudonym the log keeps for them to copy and match, and is never opened', async () => {
    const pseudonym = 'deleted-user-3f9a0c1d2e4b5a6f'
    const { wrapper } = await setup([page([entry('1', { event: 'user_roles_changed', actor: { '@id': '/users/2', 'username': pseudonym }, target: { '@id': '/users/3', 'type': 'User', 'label': pseudonym } })])])
    await openRow(wrapper)
    expect(detail('security-entry-person')).toBe(`Deleted user ${pseudonym} The same deleted user has this name in every entry, so their events can be matched.`)
    expect(document.querySelector('[data-testid="security-entry-person"] [data-testid="copy-text"]')!.getAttribute('aria-label')).toBe(`Copy pseudonym ${pseudonym}`)
    expect(detail('security-entry-target')).toBe(`Deleted user ${pseudonym} /users/3`)
    expect(document.querySelector('[data-testid="security-entry-open-user"]')).toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an event done while acting as someone names them as who did it, and the admin acting as them with a link to their user', async () => {
    const { wrapper } = await setup([page([entry('1', { event: 'password_changed', actor: { '@id': '/users/2', 'username': 'bob' }, target: { '@id': '/users/2', 'type': 'User', 'label': 'bob' }, impersonatedBy: { '@id': '/users/9', 'label': 'root' } })])])
    await openRow(wrapper)
    expect(detail('security-entry-person')).toBe('bob')
    expect(detail('security-entry-impersonator')).toBe('root Open this user')
    expect(JSON.parse(document.querySelector('[data-testid="security-entry-open-impersonator"]')!.getAttribute('href')!)).toEqual({ name: '_cwa-users-user-iri', params: { iri: '/users/9' } })
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an admin acting as someone with no IRI, or since deleted, is named with no link', async () => {
    const pseudonym = 'deleted-user-00ff00ff00ff00ff'
    const unlinked = await setup([page([entry('1', { impersonatedBy: { '@id': null, 'label': 'root' } })])])
    await openRow(unlinked.wrapper)
    expect(detail('security-entry-impersonator')).toBe('root')
    unlinked.wrapper.unmount()
    const deleted = await setup([page([entry('1', { impersonatedBy: { '@id': '/users/9', 'label': pseudonym } })])])
    await openRow(deleted.wrapper)
    expect(detail('security-entry-impersonator')).toBe(`Deleted user ${pseudonym}`)
    expect(document.querySelector('[data-testid="security-entry-open-impersonator"]')).toBeNull()
  })

  test('an event with nobody acting as someone has no row for it', async () => {
    const { wrapper } = await setup([page([entry('1', { impersonatedBy: null })])])
    await openRow(wrapper)
    expect(detail('security-entry-impersonator')).toBeUndefined()
  })

  test('a session that ended has its reason in its title, and its refused refresh reads Not renewed with no Failed badge', async () => {
    const { wrapper } = await setup([page([entry('1', { event: 'session_refresh', outcome: 'failure', reason: 'idle_timeout' })])])
    await openRow(wrapper)
    expect(wrapper.get('[data-testid="log-list-line"] .cwa\\:font-semibold').text()).toBe('Session ended after inactivity')
    expect(detail('security-entry-result')).toBe('Not renewed')
    expect(document.querySelector('[data-testid="security-entry-result"] [data-testid="badge-mark"]')).toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a short agent that names no browser is shown once', async () => {
    const { wrapper } = await setup([page([entry('1', { userAgent: 'curl/8.4.0' })])])
    await openRow(wrapper)
    expect(detail('security-entry-browser')).toBe('curl/8.4.0')
  })
})

describe('periods and shortcuts', () => {
  test('a period is kept in the query and sent as the moment that long ago, and All, the default, sends none', async () => {
    const { wrapper, route, reads } = await setup(undefined, '/_cwa/settings?page=3#security')
    const period = segmented(wrapper, 'Period')
    expect((period.props('options') as { label: string }[]).map(option => option.label)).toEqual(['All', '24 hours', '7 days', '30 days', 'Custom'])
    expect(period.props('modelValue')).toBe('all')
    vi.useFakeTimers({ now: new Date('2026-12-20T17:20:00Z'), toFake: ['Date'] })
    period.vm.$emit('update:modelValue', '7d')
    await flushPromises()
    expect(route().query).toEqual({ period: '7d' })
    expect(route().hash).toBe('#security')
    expect(reads().at(-1)).toEqual({ 'createdAt[after]': '2026-12-13T17:20:00.000Z' })
    expect(period.props('modelValue')).toBe('7d')
    period.vm.$emit('update:modelValue', 'all')
    await flushPromises()
    expect(route().query).toEqual({})
    expect(reads().at(-1)).toEqual({})
  })

  test('a period replaces the days chosen, and choosing days replaces the period', async () => {
    const { wrapper, route } = await setup(undefined, '/_cwa/settings?from=2026-12-01&to=2026-12-02#security')
    expect(segmented(wrapper, 'Period').props('modelValue')).toBe('custom')
    segmented(wrapper, 'Period').vm.$emit('update:modelValue', '24h')
    await flushPromises()
    expect(route().query).toEqual({ period: '24h' })
    expect(wrapper.findComponent(DayRangePicker).exists()).toBe(false)
    segmented(wrapper, 'Period').vm.$emit('update:modelValue', 'custom')
    await flushPromises()
    wrapper.getComponent(DayRangePicker).vm.$emit('update:modelValue', ['2026-12-03', '2026-12-04'])
    await flushPromises()
    expect(route().query).toEqual({ from: '2026-12-03', to: '2026-12-04' })
    wrapper.getComponent(DayRangePicker).vm.$emit('update:modelValue', null)
    await flushPromises()
    expect(wrapper.findComponent(DayRangePicker).exists()).toBe(true)
  })

  test('Clear filters puts the period back to All, with no date picker left behind', async () => {
    const { wrapper } = await setup([page([]), page([])], '/_cwa/settings?event=user_deleted#security')
    segmented(wrapper, 'Period').vm.$emit('update:modelValue', 'custom')
    await flushPromises()
    await wrapper.get('[data-testid="security-log-clear-filters"]').trigger('click')
    await flushPromises()
    expect(segmented(wrapper, 'Period').props('modelValue')).toBe('all')
    expect(wrapper.findComponent(DayRangePicker).exists()).toBe(false)
  })

  test('a period or moment nobody could have chosen is left out', async () => {
    const { reads } = await setup(undefined, '/_cwa/settings?period=1y&after=soon&before=later#security')
    expect(reads()).toEqual([{}])
  })

  test('a shortcut sets its events and result from the first page, is on only when both match, and pressing it again clears them', async () => {
    const { wrapper, route, reads } = await setup(undefined, '/_cwa/settings?page=2&period=7d#security')
    expect(shortcuts(wrapper).map(shortcut => shortcut.text())).toEqual(['Failed sign-ins', 'Changes to users', 'Two-factor', 'Assistants', 'Refused access'])
    expect(pressed(wrapper)).toEqual([])
    await shortcuts(wrapper)[0]!.trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ period: '7d', event: 'sign_in', outcome: 'failure' })
    expect(reads().at(-1)).toMatchObject({ event: 'sign_in', outcome: 'failure' })
    expect(pressed(wrapper)).toEqual(['Failed sign-ins'])
    expect(wrapper.find('[data-testid="security-log-clear-event"]').exists()).toBe(false)
    await shortcuts(wrapper)[1]!.trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ period: '7d', event: ['user_created', 'username_changed', 'user_enabled', 'user_disabled', 'user_deleted', 'user_forgotten', 'user_roles_changed'] })
    expect(reads().at(-1)['event[]']).toHaveLength(7)
    expect(pressed(wrapper)).toEqual(['Changes to users'])
    await shortcuts(wrapper)[1]!.trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ period: '7d' })
  })

  test('a shortcut is not on when only part of it matches, and then what is chosen shows as its own filter', async () => {
    const { wrapper } = await setup(undefined, '/_cwa/settings?event=sign_in#security')
    expect(pressed(wrapper)).toEqual([])
    expect(wrapper.get('[data-testid="security-log-clear-event"]').text()).toBe('Sign-in')
  })
})

describe('the lines', () => {
  const attack = ['16:39:00', '16:36:00', '16:33:00'].map((at, index) => entry(`f${index}`, { createdAt: `2026-12-20T${at}+00:00`, outcome: 'failure', reason: 'invalid_credentials', source: 'anonymous', actor: null, target: { '@id': '/users/2', 'type': 'User', 'label': 'priya' }, clientAddress: '203.0.113.77' }))

  test('the same failure repeated is one line that opens to the first and last time and every one between', async () => {
    const { wrapper, rows } = await setup([page([...attack, entry('1')])])
    expect(rows()).toEqual([
      '16:39:00 Failed: Sign-in failed ×3 3 times Not signed in · for priya · Wrong username or password 203.0.113.77',
      '10:00:00 Signed in alice 192.0.2.10',
    ])
    await openRow(wrapper)
    expect(detail('security-entry-when')).toBe('3 times on Sunday 20 December 2026, from 16:33:00 to 16:39:00 16:39:00, 16:36:00, 16:33:00')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('Raw shows every entry as the API\'s own values, and Copy takes exactly that, each entry of a folded line on its own line', async () => {
    const { wrapper, rows } = await setup([page([...attack, entry('1')])])
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    await openRow(wrapper)
    await wrapper.get('[data-testid="security-copy-line"]').trigger('click')
    const copied = write.mock.calls[0]![0].split('\n')
    segmented(wrapper, 'View').vm.$emit('update:modelValue', 'raw')
    await flushPromises()
    expect(rows()).toHaveLength(4)
    expect(rows()[0]).toBe('2026-12-20T16:39:00+00:00 sign_in outcome=failure reason=invalid_credentials source=anonymous target=/users/2 targetLabel=priya clientAddress=203.0.113.77 ' + `userAgent="${CHROME}"`)
    expect(copied).toEqual(rows().slice(0, 3))
  })

  test('Around this time shows fifteen minutes either side with every other filter cleared, says so, and can be cleared', async () => {
    const { wrapper, route, reads } = await setup([page(attack)], '/_cwa/settings?outcome=failure&period=7d&actor=%2Fusers%2F1#security')
    await openRow(wrapper)
    await wrapper.get('[data-testid="security-filter-around"]').trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ after: '2026-12-20T16:24:00.000Z', before: '2026-12-20T16:54:00.000Z' })
    expect(reads().at(-1)).toEqual({ 'createdAt[after]': '2026-12-20T16:24:00.000Z', 'createdAt[before]': '2026-12-20T16:54:00.000Z' })
    expect(segmented(wrapper, 'Period').props('modelValue')).toBeNull()
    const between = wrapper.get('[data-testid="security-log-clear-between"]')
    expect(between.text()).toBe('Sunday 20 December 2026, 16:24:00 to 16:54:00')
    await between.trigger('click')
    await flushPromises()
    expect(route().query).toEqual({})
  })

  test.each([
    ['event', 'sign_in', 'Sign-in', 'Hidden: sign-in'],
    ['actor', '/users/1', 'Events by alice', 'Hidden: events by alice'],
    ['clientAddress', '192.0.2.10', 'From 192.0.2.10', 'Hidden: from 192.0.2.10'],
    ['userAgent', CHROME, 'With Chrome 131 on macOS', 'Hidden: with Chrome 131 on macOS'],
  ])('a line\'s %s can be kept to, or hidden, and either undone', async (field, value, only, hidden) => {
    const { wrapper, route, reads } = await setup()
    const hideField = `hide${field[0]!.toUpperCase()}${field.slice(1)}`
    await openRow(wrapper)
    await wrapper.get(`[data-testid="security-hide-${field}"]`).trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ [hideField]: value })
    expect(reads().at(-1)).toEqual({ [`not[${field}]`]: value })
    expect(wrapper.get(`[data-testid="security-log-show-${field}"]`).text()).toBe(hidden)
    await openRow(wrapper)
    await wrapper.get(`[data-testid="security-filter-${field}"]`).trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ [field]: value })
    expect(wrapper.get(`[data-testid="security-log-clear-${field}"]`).text()).toBe(only)
    await openRow(wrapper)
    await wrapper.get(`[data-testid="security-hide-${field}"]`).trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ [hideField]: value })
    await wrapper.get(`[data-testid="security-log-show-${field}"]`).trigger('click')
    await flushPromises()
    expect(route().query).toEqual({})
    expect(document.activeElement).toBe(wrapper.get('[data-log-list]').element)
    expect(await axe(document.body)).toHaveNoViolations()
  })
})

describe('search', () => {
  test('waits for a pause, then reads from the first page, and Clear filters empties the box', async () => {
    const { wrapper, route, reads, countReads } = await setup([page([])], '/_cwa/settings?page=2#security')
    vi.useFakeTimers()
    const box = wrapper.get('[data-testid="search-field"] input')
    await box.setValue('sam')
    await box.setValue('sam 203.0')
    vi.advanceTimersByTime(249)
    expect(route().query).toEqual({ page: '2' })
    vi.advanceTimersByTime(1)
    vi.useRealTimers()
    await flushPromises()
    expect(route().query).toEqual({ q: 'sam 203.0' })
    expect(reads().at(-1)).toEqual({ q: 'sam 203.0' })
    expect(countReads().at(-1)).toMatchObject({ q: 'sam 203.0' })
    await wrapper.get('[data-testid="security-log-clear-filters"]').trigger('click')
    await flushPromises()
    expect((box.element as HTMLInputElement).value).toBe('')
    expect(route().query).toEqual({})
  })
})

describe('filters that would leave nothing to see', () => {
  test('a shortcut shows its events again when they were hidden', async () => {
    const { wrapper, route } = await setup(undefined, '/_cwa/settings?hideEvent=sign_in&hideOutcome=failure&hideActor=%2Fusers%2F1#security')
    await shortcuts(wrapper)[0]!.trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ hideActor: '/users/1', event: 'sign_in', outcome: 'failure' })
  })

  test.each([
    ['Clear filters', '[data-testid="security-log-clear-filters"]', []],
    ['Around this time', '[data-testid="security-filter-around"]', [entry('1')]],
  ])('%s also drops a search still being typed, or it would come back a moment later', async (_name, button, entries) => {
    const { wrapper, route } = await setup([page(entries)], '/_cwa/settings?outcome=failure#security')
    entries.length && await openRow(wrapper)
    vi.useFakeTimers()
    await wrapper.get('[data-testid="search-field"] input').setValue('sam')
    await wrapper.get(button).trigger('click')
    await vi.advanceTimersByTimeAsync(1000)
    vi.useRealTimers()
    await flushPromises()
    expect(route().query).not.toHaveProperty('q')
    expect((wrapper.get('[data-testid="search-field"] input').element as HTMLInputElement).value).toBe('')
  })
})

describe('the chart and the counts', () => {
  const COUNTS = countsOf({
    totalItems: 51,
    failures: 27,
    timedOut: 4,
    from: '2026-12-20T15:00:00+00:00',
    to: '2026-12-20T18:00:00+00:00',
    buckets: [
      { from: '2026-12-20T15:00:00+00:00', to: '2026-12-20T16:00:00+00:00', success: 4, failure: 4, timedOut: 4 },
      { from: '2026-12-20T16:00:00+00:00', to: '2026-12-20T17:00:00+00:00', success: 20, failure: 23, timedOut: 0 },
      { from: '2026-12-20T17:00:00+00:00', to: '2026-12-20T18:00:00+00:00', success: 0, failure: 0, timedOut: 0 },
    ],
    values: {
      outcome: [{ value: 'failure', count: 27 }, { value: 'success', count: 24 }],
      event: [{ value: 'sign_in', count: 41 }, { value: 'user_created', count: 1 }],
      actor: [{ value: '/users/1', label: 'sam', count: 15 }, { value: '/users/2', label: 'deleted-user-3f9a0c1d2e4b5a6f', count: 2 }, { value: null, label: null, count: 1 }],
      clientAddress: [{ value: '203.0.113.77', count: 15 }],
      source: [{ value: 'anonymous', count: 21 }],
    },
  })
  const values = (wrapper: Awaited<ReturnType<typeof setup>>['wrapper'], key: string) => wrapper.findAll(`aside [data-testid="filter-counts-${key}"] [data-testid="filter-counts-value"]`)

  test('sessions that timed out are not failures in the chart, so an ordinary day is not red, and the total names them apart, as the Failed filter counts both', async () => {
    const { wrapper, countReads } = await setup([page([entry('1')], 51)], undefined, COUNTS)
    expect(countReads()).toEqual([{ buckets: '30' }])
    expect(wrapper.get('[data-testid="security-log-count"]').text()).toBe('51 events, 23 failed, 4 timed out')
    expect(wrapper.findAll('[data-testid="activity-bar"]').map(bar => bar.attributes('aria-label'))).toEqual([
      'Sunday 20 December 2026, 15:00:00 to 16:00:00: 8 events',
      'Sunday 20 December 2026, 16:00:00 to 17:00:00: 43 events, 23 failed',
    ])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('only what there is is named beside the total', async () => {
    const timedOut = await setup([page([entry('1')], 4)], undefined, countsOf({ totalItems: 4, failures: 4, timedOut: 4 }))
    expect(timedOut.wrapper.get('[data-testid="security-log-count"]').text()).toBe('4 events, 4 timed out')
    timedOut.wrapper.unmount()
    const { wrapper } = await setup([page([entry('1')], 4)], undefined, countsOf({ totalItems: 4, failures: 1 }))
    expect(wrapper.get('[data-testid="security-log-count"]').text()).toBe('4 events, 1 failed')
  })

  test('pressing a bar looks at that time alone, keeping the other filters, and moves the focus to the list', async () => {
    const { wrapper, route, countReads } = await setup([page([entry('1')], 51)], '/_cwa/settings?period=24h&actor=%2Fusers%2F1#security', COUNTS)
    await wrapper.findAll('[data-testid="activity-bar"]')[1]!.trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ actor: '/users/1', after: '2026-12-20T16:00:00.000Z', before: '2026-12-20T16:59:59.999Z' })
    expect(countReads().at(-1)).toMatchObject({ 'actor': '/users/1', 'createdAt[after]': '2026-12-20T16:00:00.000Z' })
    expect(document.activeElement).toBe(wrapper.get('[data-log-list]').element)
  })

  test('each list names its values with their counts, and pressing one adds it, and pressing it again takes it away', async () => {
    const { wrapper, route } = await setup([page([entry('1')], 51)], '/_cwa/settings?page=2#security', COUNTS)
    expect(wrapper.findAll('aside [role="group"] > p').map(heading => heading.text())).toEqual(['Result', 'What', 'Who', 'IP address', 'Done through'])
    expect(values(wrapper, 'outcome').map(value => value.text())).toEqual(['Failed27 events', 'Success24 events'])
    expect(values(wrapper, 'event').map(value => value.text())).toEqual(['Sign-in41 events', 'User created1 event'])
    expect(values(wrapper, 'actor').map(value => value.text())).toEqual(['sam15 events', 'Deleted user2 events'])
    expect(values(wrapper, 'source').map(value => value.text())).toEqual(['Not signed in21 events'])
    await values(wrapper, 'event')[0]!.trigger('click')
    await flushPromises()
    await values(wrapper, 'event')[1]!.trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ event: ['sign_in', 'user_created'] })
    expect(values(wrapper, 'event').map(value => value.attributes('aria-pressed'))).toEqual(['true', 'true'])
    await values(wrapper, 'event')[0]!.trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ event: 'user_created' })
  })

  test('what is chosen stays listed when the counts no longer hold it, so it can be taken away', async () => {
    const { wrapper } = await setup(undefined, '/_cwa/settings?clientAddress=192.0.2.99#security', COUNTS)
    expect(values(wrapper, 'clientAddress').map(value => [value.text(), value.attributes('aria-pressed')])).toEqual([['192.0.2.99', 'true'], ['203.0.113.7715 events', 'false']])
  })

  test('turning on to a third page does not count again', async () => {
    const { wrapper, countReads } = await setup([page([entry('51')], 175, 2), page([entry('101')], 175, 3)], '/_cwa/settings?page=2&upTo=1#security', COUNTS)
    await wrapper.get('[data-testid="pagination"] button[aria-label="Next page"]').trigger('click')
    await flushPromises()
    expect(countReads()).toHaveLength(1)
  })

  test('a slower earlier count never replaces a newer one', async () => {
    const answers: ((value: unknown) => void)[] = []
    const { wrapper } = await setup([page([entry('1')], 51)], undefined, () => new Promise(resolve => answers.push(resolve)))
    expect(wrapper.find('[data-testid="activity-timeline"]').exists()).toBe(false)
    await shortcuts(wrapper)[4]!.trigger('click')
    await flushPromises()
    answers[1]!(COUNTS)
    await flushPromises()
    answers[0]!(countsOf({ failures: 99 }))
    await flushPromises()
    expect(wrapper.get('[data-testid="security-log-count"]').text()).toBe('51 events, 23 failed, 4 timed out')
  })

  test('counts that fail leave the list in place, say so, and can be tried again', async () => {
    let fail = true
    const { wrapper, rows } = await setup(undefined, undefined, async () => {
      if (fail) {
        throw httpError(500)
      }
      return COUNTS
    })
    expect(rows()).toHaveLength(1)
    expect(wrapper.get('[data-testid="security-log-counts-failed"]').text()).toContain('The chart and the counts couldn\'t be loaded.')
    expect(await axe(document.body)).toHaveNoViolations()
    fail = false
    await wrapper.get('[data-testid="security-log-counts-retry"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="security-log-counts-failed"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="activity-timeline"]').exists()).toBe(true)
  })

  test('when the list fails too, only that is said', async () => {
    const { wrapper } = await setup([httpError(500)], undefined, httpError(500))
    expect(wrapper.findAll('[data-testid="alert"]')).toHaveLength(1)
    expect(wrapper.find('[data-testid="security-log-counts-failed"]').exists()).toBe(false)
  })

  test('the Filters button opens the same lists in a sheet', async () => {
    const { wrapper, route } = await setup([page([entry('1')], 51)], undefined, COUNTS)
    await wrapper.get('[data-testid="security-log-filters-open"]').trigger('click')
    await flushPromises()
    const value = document.querySelector<HTMLElement>('[data-testid="security-log-sheet"] [data-testid="filter-counts-clientAddress"] [data-testid="filter-counts-value"]')!
    value.click()
    await flushPromises()
    expect(route().query).toEqual({ clientAddress: '203.0.113.77' })
    expect(document.querySelector('[data-testid="security-log-sheet"]')).not.toBeNull()
  })
})
