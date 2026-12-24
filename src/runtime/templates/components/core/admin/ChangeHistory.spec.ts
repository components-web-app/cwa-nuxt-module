// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { resetLocalTimeZone } from '@internationalized/date'
import { createMemoryHistory, createRouter, routerKey } from 'vue-router'
import { axe } from '../../../../../../test/utils/axe'
import ChangeHistory from './ChangeHistory.vue'
import Select from '#cwa/templates/components/ui/Select.vue'
import DayRangePicker from '#cwa/templates/components/ui/DayRangePicker.vue'
import type { ChangeHistoryEntry } from '#cwa/api/reports/change-history'
import * as cwaComposable from '#cwa/composables/cwa'
import { httpError } from '../../../../../../test/utils/http-error'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const { confirm, show } = vi.hoisted(() => ({ confirm: vi.fn(), show: vi.fn() }))
vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))

enableAutoUnmount(afterEach)

function entry(id: string, overrides: Partial<ChangeHistoryEntry> = {}): ChangeHistoryEntry {
  return {
    '@id': `/_/change_history_entries/${id}`,
    'id': id,
    'resource': `/component/html_contents/${id}`,
    'resourceType': 'HtmlContent',
    'kind': 'update',
    'label': `Text ${id}`,
    'user': { '@id': '/users/1', 'username': 'alice' },
    'agent': null,
    'changeCount': 1,
    'createdAt': '2026-12-01T10:00:00+00:00',
    'modifiedAt': '2026-12-01T10:00:00+00:00',
    'before': { title: 'A' },
    'after': { title: 'B' },
    'restoredFrom': null,
    'canRestore': true,
    ...overrides,
  }
}

function page(entries: ChangeHistoryEntry[], totalItems = entries.length, number = 1) {
  return { '@id': '/_/change_history_entries', '@type': 'ChangeHistory', totalItems, 'itemsPerPage': 30, 'page': number, entries }
}

type Answer = unknown | (() => Promise<unknown>)

let router: ReturnType<typeof createRouter>

async function setup(answers: Answer[] = [page([entry('1')])], path = '/_cwa/settings#history') {
  const left = [...answers]
  const fetch = vi.fn(async (_path: string, options: any = {}) => {
    const answer = options.method === 'POST' ? { result: 'draft', entry: null, resource: null } : left.length > 1 ? left.shift() : left[0]
    const value = typeof answer === 'function' ? await (answer as () => Promise<unknown>)() : answer
    if (value instanceof Error) {
      throw value
    }
    return value
  })
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({ cwaFetch: { fetch }, events: new CwaEvents(CWA_EVENTS), resources: { findAllPublishableIris: (iri: string) => [iri] }, resourcesManager: { settleUpdates: async () => {} } }) as never)
  router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:any(.*)', component: { render: () => null } }] })
  await router.push(path)
  const wrapper = mount(ChangeHistory, {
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
    reads: () => fetch.mock.calls.filter(([path, options]) => path === '/_/change_history_entries' && !options?.method).map(([, options]) => options.query),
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

async function settleSearch() {
  await new Promise(resolve => setTimeout(resolve, 300))
  await flushPromises()
}

beforeEach(() => {
  process.env.TZ = 'Europe/London'
  resetLocalTimeZone()
  confirm.mockReset().mockResolvedValue(true)
  show.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the list', () => {
  test('each version shows what it is, what was done by whom, and when, newest first as the API sends them', async () => {
    const { rows, reads, wrapper } = await setup([page([
      entry('2', { kind: 'publish', label: 'Home', resourceType: 'Page', modifiedAt: '2026-12-02T09:30:00+00:00' }),
      entry('1', { label: null, resource: '/_/component_positions/1', resourceType: 'ComponentPosition', user: null }),
      entry('0', { user: { '@id': null, 'username': 'deleted-user-0f3a9c2b7d1e5a40' } }),
    ], 3)])
    expect(reads()).toEqual([{}])
    expect(rows()).toEqual([
      '09:30:00 Published Home · by alice',
      '10:00:00 Edited Component position',
      '10:00:00 Edited Text 0 · by a deleted user',
    ])
    expect(wrapper.findAll('[data-testid="log-list-day"]').map(day => day.text())).toEqual(['Wednesday 2 December 2026', 'Tuesday 1 December 2026'])
    expect(wrapper.get('[data-testid="history-count"]').text()).toBe('3 changes')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an assistant\'s change is marked as one, and says whose assistant it was', async () => {
    const { rows } = await setup([page([entry('1', { agent: { id: 'c1', name: 'Claude' } })])])
    expect(rows()).toEqual(['10:00:00 Edited Text 1 · by Claude, alice\'s assistant Assistant'])
  })

  test('an entry with no label is called by what it is, also on its chip', async () => {
    const { rows, wrapper } = await setup([page([entry('1', { label: null })])], '/_cwa/settings?resource=%2Fcomponent%2Fhtml_contents%2F1#history')
    expect(rows()).toEqual(['10:00:00 Edited Component (Body Text) · by alice'])
    expect(wrapper.get('[data-testid="history-clear-resource"]').text()).toBe('Changes to Component (Body Text)')
  })

  test('a restore is a version of its own that says which version it restored', async () => {
    const { rows } = await setup([page([entry('3', { kind: 'restore', restoredFrom: { id: '1', createdAt: '2026-11-30T09:15:00+00:00' } })])])
    expect(rows()[0]).toBe('10:00:00 Restored Text 3 · from 30 Nov 2026, 09:15 · by alice')
  })

  test('a restore of the state before a change says it came from before that change', async () => {
    const { rows } = await setup([page([entry('3', { kind: 'restore', restoredFrom: { id: '1', createdAt: '2026-11-30T09:15:00+00:00', version: 'before' } })])])
    expect(rows()[0]).toBe('10:00:00 Restored Text 3 · from before 30 Nov 2026, 09:15 · by alice')
  })

  test('with nothing recorded it says so', async () => {
    const { wrapper } = await setup([page([])])
    expect(wrapper.get('[data-testid="log-list-empty"]').text()).toBe('No changes yet. Changes to pages, components and layouts show here.')
    expect(wrapper.find('[data-testid="history-clear-filters"]').exists()).toBe(false)
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test.each([
    [404, 'The change history isn\'t turned on for this site.'],
    [403, 'Your account can\'t see the change history.'],
  ])('a %s says why there is no history, with nothing to retry', async (status, title) => {
    const { wrapper } = await setup([httpError(status)])
    expect(wrapper.get('[data-testid="history-unavailable"]').text()).toContain(title)
    expect(wrapper.find('[data-testid="log-list-retry"]').exists()).toBe(false)
    expect(wrapper.find('input[type="search"]').exists()).toBe(false)
  })

  test('a failure keeps the versions already shown, dimmed, and Retry reads them again', async () => {
    const { wrapper, rows, reads } = await setup([page([entry('1')]), httpError(500), page([entry('2')])])
    await router.replace({ hash: '#history', query: { kind: 'publish' } })
    await flushPromises()
    expect(wrapper.get('[data-testid="alert"]').text()).toContain('The history couldn\'t be loaded. The server answered 500.')
    expect(rows()).toEqual(['10:00:00 Edited Text 1 · by alice'])
    expect(wrapper.get('[data-testid="log-list"]').element.parentElement!.className).toContain('cwa:opacity-60')
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="log-list-retry"]').trigger('click')
    await flushPromises()
    expect(reads()).toHaveLength(3)
    expect(reads()[2]).toEqual({ kind: 'publish' })
    expect(rows()).toEqual(['10:00:00 Edited Text 2 · by alice'])
    expect(wrapper.find('[data-testid="alert"]').exists()).toBe(false)
  })

  test('an answer to an older request never replaces a newer one', async () => {
    let answerFirst: (value: unknown) => void = () => {}
    const slow = () => new Promise((resolve) => {
      answerFirst = resolve
    })
    const { rows } = await setup([slow, page([entry('new')])])
    await router.replace({ hash: '#history', query: { kind: 'move' } })
    await flushPromises()
    answerFirst(page([entry('old')]))
    await flushPromises()
    expect(rows()).toEqual(['10:00:00 Edited Text new · by alice'])
  })

  test('more than a page of versions gets paging, kept in the query', async () => {
    const { wrapper, reads, route } = await setup([page([entry('1')], 45), page([entry('31')], 45, 2)])
    await wrapper.get('[data-testid="pagination"] button[aria-label="Next page"]').trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ page: '2' })
    expect(route().hash).toBe('#history')
    expect(reads().at(-1)).toEqual({ page: '2' })
  })
})

describe('filters kept in the query', () => {
  test('are read from the query on opening, into the request and the controls', async () => {
    const { reads, wrapper } = await setup(undefined, '/_cwa/settings?q=home&kind=publish&from=2026-07-01&to=2026-07-02&user=%2Fusers%2F1&resource=%2F_%2Fpages%2F1&page=2#history')
    expect(reads()).toEqual([{
      'q': 'home',
      'kind': 'publish',
      'createdAt[after]': '2026-06-30T23:00:00.000Z',
      'createdAt[before]': '2026-07-02T22:59:59.999Z',
      'user': '/users/1',
      'resource': '/_/pages/1',
      'page': '2',
    }])
    expect((wrapper.get('input[type="search"]').element as HTMLInputElement).value).toBe('home')
    expect(wrapper.get('[data-testid="day-range-trigger"]').text()).toBe('1 Jul 2026 – 2 Jul 2026')
  })

  test('search waits for typing to stop, and every filter keeps the tab and starts again at the first page', async () => {
    const { wrapper, reads, route } = await setup(undefined, '/_cwa/settings?page=3#history')
    await wrapper.get('input[type="search"]').setValue('hom')
    await new Promise(resolve => setTimeout(resolve, 100))
    await flushPromises()
    expect(reads()).toHaveLength(1)
    await wrapper.get('input[type="search"]').setValue('home')
    await settleSearch()
    expect(route().query).toEqual({ q: 'home' })
    expect(route().hash).toBe('#history')
    expect(reads()).toEqual([{ page: '3' }, { q: 'home' }])
  })

  test('the kind is chosen from every kind of change, and All changes clears it', async () => {
    const { wrapper, route, reads } = await setup()
    const select = wrapper.getComponent(Select)
    expect((select.props('options') as { label: string }[]).map(option => option.label)).toEqual(['All changes', 'Created', 'Edited', 'Published', 'Scheduled', 'Moved', 'Reordered', 'Restored', 'Deleted', 'Moved to Trash', 'Restored from Trash'])
    select.vm.$emit('update:modelValue', 'schedule')
    await flushPromises()
    expect(route().query).toEqual({ kind: 'schedule' })
    expect(route().hash).toBe('#history')
    expect(reads().at(-1)).toEqual({ kind: 'schedule' })
    select.vm.$emit('update:modelValue', 'all')
    await flushPromises()
    expect(route().query).toEqual({})
  })

  test('a day range goes into the query as days and to the API as the editor\'s whole days', async () => {
    const { wrapper, route, reads } = await setup()
    wrapper.getComponent(DayRangePicker).vm.$emit('update:modelValue', ['2026-12-01', '2026-12-03'])
    await flushPromises()
    expect(route().query).toEqual({ from: '2026-12-01', to: '2026-12-03' })
    expect(reads().at(-1)).toEqual({ 'createdAt[after]': '2026-12-01T00:00:00.000Z', 'createdAt[before]': '2026-12-03T23:59:59.999Z' })
    wrapper.getComponent(DayRangePicker).vm.$emit('update:modelValue', null)
    await flushPromises()
    expect(route().query).toEqual({})
  })

  test('nothing matching says so apart from an empty history, and Clear filters clears every filter but keeps the tab', async () => {
    const { wrapper, route } = await setup([page([]), page([entry('1')])], '/_cwa/settings?q=nobody&kind=delete&user=%2Fusers%2F9#history')
    expect(wrapper.get('[data-testid="log-list-empty"]').text()).toBe('No changes match these filters.')
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="history-clear-filters"]').trigger('click')
    await flushPromises()
    expect(route().query).toEqual({})
    expect(route().hash).toBe('#history')
    expect((wrapper.get('input[type="search"]').element as HTMLInputElement).value).toBe('')
  })

  test('the person and the resource are narrowed to from an entry, named, and can be cleared one by one', async () => {
    const { wrapper, route } = await setup()
    await wrapper.get('[data-testid="log-list-line"]').trigger('click')
    await flushPromises()
    document.querySelector<HTMLElement>('[data-testid="history-filter-user"]')!.click()
    await flushPromises()
    expect(wrapper.find('[data-testid="log-list-detail"]').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('[data-log-list]').element)
    expect(route().query).toEqual({ user: '/users/1' })
    expect(wrapper.get('[data-testid="history-clear-user"]').text()).toBe('Changes by alice')
    await wrapper.get('[data-testid="log-list-line"]').trigger('click')
    await flushPromises()
    document.querySelector<HTMLElement>('[data-testid="history-filter-resource"]')!.click()
    await flushPromises()
    expect(route().query).toEqual({ user: '/users/1', resource: '/component/html_contents/1' })
    expect(wrapper.get('[data-testid="history-clear-resource"]').text()).toBe('Changes to Text 1')
    await wrapper.get('[data-testid="history-clear-user"]').trigger('click')
    await flushPromises()
    expect(route().query).toEqual({ resource: '/component/html_contents/1' })
  })
})

describe('a version opened', () => {
  async function open(wrapper: Awaited<ReturnType<typeof setup>>['wrapper'], index = 0) {
    const line = wrapper.findAll('[data-testid="log-list-line"]')[index]!
    ;(line.element as HTMLElement).focus()
    await line.trigger('click')
    await flushPromises()
    return line
  }

  async function press(testId: string) {
    document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!.click()
    await flushPromises()
  }

  const preview = async () => ({ changes: { title: { now: 'B', restored: 'A' } }, result: 'draft' })
  const details = () => [...document.querySelectorAll('[data-testid="history-entry-name"]')].map(name => name.textContent)

  test('opens in place below its line, with no dialog, and Escape closes it and gives the line the focus back', async () => {
    const { wrapper } = await setup([page([entry('2'), entry('1')])])
    const line = await open(wrapper, 1)
    expect(document.querySelector('[data-testid="dialog"]')).toBeNull()
    expect(line.element.nextElementSibling!.textContent).toContain('What changed')
    expect(details()).toEqual(['Text 1'])
    expect(document.activeElement).toBe(line.element)
    expect(await axe(document.body)).toHaveNoViolations()
    const filter = wrapper.get('[data-testid="history-filter-user"]')
    ;(filter.element as HTMLElement).focus()
    await filter.trigger('keydown', { key: 'Escape' })
    expect(details()).toEqual([])
    expect(document.activeElement).toBe(line.element)
  })

  test('restored, the list is read again from the first page, where the restore is the newest version, and has the focus', async () => {
    const restoredAt = entry('9', { kind: 'restore', restoredFrom: { id: '31', createdAt: '2026-12-01T10:00:00+00:00' } })
    const { wrapper, reads, route, rows, fetch } = await setup([page([entry('31')], 45, 2), page([restoredAt, entry('1')], 46)], '/_cwa/settings?kind=update&page=2#history')
    fetch.mockImplementationOnce(preview)
    await open(wrapper)
    await press('history-open-restore')
    await press('history-restore')
    expect(details()).toEqual([])
    expect(route().query).toEqual({ kind: 'update' })
    expect(reads().at(-1)).toEqual({ kind: 'update' })
    expect(rows()[0]).toBe('10:00:00 Restored Text 9 · from 1 Dec 2026, 10:00 · by alice')
    expect(document.activeElement).toBe(wrapper.get('[data-log-list]').element)
    await open(wrapper)
    expect(details()).toEqual(['Text 9'])
  })

  test('a restore refused because it changed meanwhile reads the list again, and the line stays open to say so even when newer versions pushed it off the page', async () => {
    const newer = [entry('3', { modifiedAt: '2026-12-01T12:00:00+00:00' }), entry('2', { modifiedAt: '2026-12-01T11:00:00+00:00' })]
    const { wrapper, reads, fetch, rows } = await setup([page([entry('2', { modifiedAt: '2026-12-01T11:00:00+00:00' }), entry('1')], 60), page([...newer, entry('0', { modifiedAt: '2026-12-01T09:00:00+00:00' })], 61)])
    fetch.mockImplementationOnce(preview)
    fetch.mockImplementationOnce(async () => {
      throw httpError(409, { detail: 'The resource of this version no longer exists.', current: null })
    })
    await open(wrapper, 1)
    await press('history-open-restore')
    await press('history-restore')
    expect(document.querySelector('[data-testid="history-restore-refused"]')).not.toBeNull()
    expect(reads()).toHaveLength(2)
    expect(rows().map(row => row.split(' ')[0])).toEqual(['12:00:00', '11:00:00', '10:00:00', '09:00:00'])
    expect(details()).toEqual(['Text 1'])
    await open(wrapper, 2)
    expect(rows().map(row => row.split(' ')[0])).toEqual(['12:00:00', '11:00:00', '09:00:00'])
  })

  test('the line stays open until its restore has answered, whatever is pressed meanwhile, or its refusal would be lost', async () => {
    const { wrapper, fetch } = await setup([page([entry('2'), entry('1')])])
    fetch.mockImplementationOnce(preview)
    let refuse: (error: Error) => void = () => {}
    fetch.mockImplementationOnce(() => new Promise((_resolve, reject) => {
      refuse = reject
    }))
    await open(wrapper, 1)
    await press('history-open-restore')
    await press('history-restore')
    await open(wrapper, 0)
    await open(wrapper, 1)
    await press('history-filter-user')
    await router.replace({ hash: '#history', query: { kind: 'move' } })
    await flushPromises()
    expect(details()).toEqual(['Text 1'])
    refuse(httpError(403, { detail: 'You may not change this.' }))
    await flushPromises()
    expect(document.querySelector('[data-testid="history-restore-refused"]')!.textContent).toContain('You may not change this.')
    await open(wrapper, 0)
    expect(details()).toEqual(['Text 2'])
  })

  test('another page or filter closes the open line', async () => {
    const { wrapper } = await setup()
    await open(wrapper)
    await router.replace({ hash: '#history', query: { kind: 'update' } })
    await flushPromises()
    expect(wrapper.findAll('[data-testid="log-list-line"]')).toHaveLength(1)
    expect(details()).toEqual([])
  })
})
