// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { resetLocalTimeZone } from '@internationalized/date'
import { createMemoryHistory, createRouter, routerKey } from 'vue-router'
import { axe } from '../../../../../../test/utils/axe'
import SecurityLog from './SecurityLog.vue'
import Select from '#cwa/templates/components/ui/Select.vue'
import Segmented from '#cwa/templates/components/ui/Segmented.vue'
import DayRangePicker from '#cwa/templates/components/ui/DayRangePicker.vue'
import type { AuditLogEntry } from '#cwa/api/reports/audit-log'
import type { MenuEntry } from '#cwa/templates/components/core/ui/menu-entries'
import * as cwaComposable from '#cwa/composables/cwa'
import { httpError } from '../../../../../../test/utils/http-error'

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

type Answer = unknown | (() => Promise<unknown>)

let router: ReturnType<typeof createRouter>

async function setup(answers: Answer[] = [page([entry('1')])], path = '/_cwa/settings#security') {
  const left = [...answers]
  const fetch = vi.fn(async (_path: string, _options: any = {}) => {
    const answer = left.length > 1 ? left.shift() : left[0]
    const value = typeof answer === 'function' ? await (answer as () => Promise<unknown>)() : answer
    if (value instanceof Error) {
      throw value
    }
    return value
  })
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({ cwaFetch: { fetch } }) as never)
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
    reads: () => fetch.mock.calls.filter(([path]) => path === '/_/audit_log_entries').map(([, options]) => options.query),
    rows: () => wrapper.findAll('[data-testid="log-list-line"]').map(row => words(row.element)),
    route: () => router.currentRoute.value,
  }
}

function words(element: Element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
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

  test('the bundle\'s newer events read in words, a session\'s end by its reason, and each can be chosen as the filter', async () => {
    const { rows, wrapper, reads } = await setup([page([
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
      '10:00:00 Session ended alice 192.0.2.10',
      '10:00:00 Signed out everywhere alice 192.0.2.10',
      '10:00:00 Personal data downloaded alice 192.0.2.10',
    ])
    expect(await axe(document.body)).toHaveNoViolations()
    for (const event of ['sign_out_everywhere', 'session_refresh', 'personal_data_exported', 'user_forgotten', 'impersonation_started', 'impersonation_ended']) {
      wrapper.getComponent(Select).vm.$emit('update:modelValue', event)
      await flushPromises()
      expect(reads().at(-1)).toEqual({ event })
    }
  })

  test('a session that ended has no failure mark, yet the Failure result still lists it, as the API counts it a failure', async () => {
    const { wrapper, reads } = await setup([page([entry('1', { event: 'session_refresh', outcome: 'failure', reason: 'idle_timeout' })])])
    expect(wrapper.findAll('[data-testid="log-list-failed"]')).toHaveLength(0)
    wrapper.getComponent(Segmented).vm.$emit('update:modelValue', 'failure')
    await flushPromises()
    expect(reads().at(-1)).toEqual({ outcome: 'failure' })
    expect(wrapper.findAll('[data-testid="log-list-line"]')).toHaveLength(1)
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
    expect(route().query).toEqual({ page: '2' })
    expect(route().hash).toBe('#security')
    expect(reads().at(-1)).toEqual({ page: '2' })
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
    expect(wrapper.getComponent(Select).props('modelValue')).toBe('sign_in')
    expect(wrapper.getComponent(Segmented).props('modelValue')).toBe('failure')
    expect(wrapper.get('[data-testid="day-range-trigger"]').text()).toBe('1 Jul 2026 – 2 Jul 2026')
    const unknown = await setup(undefined, '/_cwa/settings?event=coffee&outcome=maybe#security')
    expect(unknown.reads()).toEqual([{}])
  })

  test('the event is chosen from a list grouped by kind, and All events clears it', async () => {
    const { wrapper, route, reads } = await setup()
    const select = wrapper.getComponent(Select)
    const options = select.props('options') as MenuEntry[]
    expect(options.map(option => 'group' in option ? option.group : option.label)).toEqual(['All events', 'Signing in', 'Linked accounts', 'Password and email', 'Users', 'Personal data', 'Acting as another user', 'Two-factor', 'Assistants', 'Settings', 'Access'])
    expect((options[10] as { items: { label: string }[] }).items.map(item => item.label)).toEqual(['Access refused'])
    expect((options[1] as { items: { label: string }[] }).items.map(item => item.label)).toEqual(['Signed in', 'Signed out', 'Signed out everywhere', 'Session ended'])
    expect((options[5] as { items: { label: string }[] }).items.map(item => item.label)).toEqual(['Personal data downloaded'])
    expect((options[6] as { items: { label: string }[] }).items.map(item => item.label)).toEqual(['Started acting as another user', 'Stopped acting as another user'])
    expect((options[2] as { items: { label: string }[] }).items.map(item => item.label)).toEqual(['Linked account added', 'Linked account removed'])
    expect((options[4] as { items: { label: string }[] }).items.map(item => item.label)).toEqual(['User created', 'Username changed', 'User enabled', 'User disabled', 'User deleted', 'User forgotten', 'Roles changed'])
    select.vm.$emit('update:modelValue', 'two_factor_locked')
    await flushPromises()
    expect(route().query).toEqual({ event: 'two_factor_locked' })
    expect(route().hash).toBe('#security')
    expect(reads().at(-1)).toEqual({ event: 'two_factor_locked' })
    select.vm.$emit('update:modelValue', 'all')
    await flushPromises()
    expect(route().query).toEqual({})
  })

  test('the result is All, Success or Failure, and starts again at the first page', async () => {
    const { wrapper, route, reads } = await setup(undefined, '/_cwa/settings?page=3#security')
    const segmented = wrapper.getComponent(Segmented)
    expect((segmented.props('options') as { label: string }[]).map(option => option.label)).toEqual(['All', 'Success', 'Failure'])
    segmented.vm.$emit('update:modelValue', 'failure')
    await flushPromises()
    expect(route().query).toEqual({ outcome: 'failure' })
    expect(reads().at(-1)).toEqual({ outcome: 'failure' })
    segmented.vm.$emit('update:modelValue', 'all')
    await flushPromises()
    expect(route().query).toEqual({})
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
    expect(document.querySelector('[data-testid="security-filter-actor"]')!.getAttribute('aria-label')).toBe('Only events by this deleted user')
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
    expect(detail('security-entry-person')).toBe('alice Only this person')
    expect(detail('security-entry-target')).toBe('bob /users/2 Open this user Only this item')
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
    expect(detail('security-entry-target')).toBe('/component/html_contents/1 Only this item')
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
    expect(detail('security-entry-person')).toBe('Claude, alice\'s assistant Assistant Only this person')
    expect(detail('security-entry-target')).toBe('/_/site_config_parameters/siteName Only this item')
    expect(document.querySelector('[data-testid="security-entry-open-user"]')).toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('connecting an assistant is done by the person, and names the assistant it connected', async () => {
    const connected = await setup([page([entry('1', { event: 'assistant_connected', assistant: { id: 'c1', name: 'Claude' } })])])
    await openRow(connected.wrapper)
    expect(detail('security-entry-person')).toBe('alice Only this person')
    expect(detail('security-entry-assistant-name')).toBe('Claude')
  })

  test('a deleted user is not opened, and an entry with no address or browser says none was kept', async () => {
    const { wrapper } = await setup([page([entry('1', { event: 'user_deleted', target: { '@id': '/users/2', 'type': 'User' }, clientAddress: null, userAgent: null })])])
    await openRow(wrapper)
    expect(detail('security-entry-target')).toBe('/users/2 Only this item')
    expect(detail('security-entry-address')).toBe('None kept')
    expect(detail('security-entry-browser')).toBe('None recorded')
  })

  test('a deleted user is named Deleted user, with the pseudonym the log keeps for them to copy and match, and is never opened', async () => {
    const pseudonym = 'deleted-user-3f9a0c1d2e4b5a6f'
    const { wrapper } = await setup([page([entry('1', { event: 'user_roles_changed', actor: { '@id': '/users/2', 'username': pseudonym }, target: { '@id': '/users/3', 'type': 'User', 'label': pseudonym } })])])
    await openRow(wrapper)
    expect(detail('security-entry-person')).toBe(`Deleted user Only this person ${pseudonym} The same deleted user has this name in every entry, so their events can be matched.`)
    expect(document.querySelector('[data-testid="security-entry-person"] [data-testid="copy-text"]')!.getAttribute('aria-label')).toBe(`Copy pseudonym ${pseudonym}`)
    expect(detail('security-entry-target')).toBe(`Deleted user ${pseudonym} /users/3 Only this item`)
    expect(document.querySelector('[data-testid="security-entry-open-user"]')).toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an event done while acting as someone names them as who did it, and the admin acting as them with a link to their user', async () => {
    const { wrapper } = await setup([page([entry('1', { event: 'password_changed', actor: { '@id': '/users/2', 'username': 'bob' }, target: { '@id': '/users/2', 'type': 'User', 'label': 'bob' }, impersonatedBy: { '@id': '/users/9', 'label': 'root' } })])])
    await openRow(wrapper)
    expect(detail('security-entry-person')).toBe('bob Only this person')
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

  test('a shortcut sets its event and result from the first page, is on only when both match, and pressing it again clears them', async () => {
    const { wrapper, route, reads } = await setup(undefined, '/_cwa/settings?page=2&period=7d#security')
    expect(shortcuts(wrapper).map(shortcut => shortcut.text())).toEqual(['Failed sign-ins', 'Role changes', 'Refused access'])
    expect(pressed(wrapper)).toEqual([])
    await shortcuts(wrapper)[0]!.trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ period: '7d', event: 'sign_in', outcome: 'failure' })
    expect(reads().at(-1)).toMatchObject({ event: 'sign_in', outcome: 'failure' })
    expect(pressed(wrapper)).toEqual(['Failed sign-ins'])
    segmented(wrapper, 'Result').vm.$emit('update:modelValue', 'all')
    await flushPromises()
    expect(pressed(wrapper)).toEqual([])
    await shortcuts(wrapper)[1]!.trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ period: '7d', event: 'user_roles_changed' })
    expect(pressed(wrapper)).toEqual(['Role changes'])
    await shortcuts(wrapper)[1]!.trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ period: '7d' })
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

  test('Only this event keeps a failure to failures, and a success to its event', async () => {
    const failure = await setup([page(attack)])
    await openRow(failure.wrapper)
    await failure.wrapper.get('[data-testid="security-filter-event"]').trigger('click')
    await flushPromises()
    expect(failure.route().query).toEqual({ event: 'sign_in', outcome: 'failure' })
    failure.wrapper.unmount()
    const success = await setup()
    await openRow(success.wrapper)
    await success.wrapper.get('[data-testid="security-filter-event"]').trigger('click')
    await flushPromises()
    expect(success.route().query).toEqual({ event: 'sign_in' })
  })
})
