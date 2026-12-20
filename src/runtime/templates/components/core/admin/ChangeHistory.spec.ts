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
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({ cwaFetch: { fetch }, resources: { findAllPublishableIris: (iri: string) => [iri] }, resourcesManager: { settleUpdates: async () => {} } }) as never)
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
    rows: () => wrapper.findAll('[data-testid="item-list-row"]').map(row => words(row.element)),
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
      entry('2', { kind: 'publish', label: 'Home', resourceType: 'Page', createdAt: '2026-12-02T09:30:00+00:00' }),
      entry('1', { label: null, resource: '/_/component_positions/1', resourceType: 'ComponentPosition', user: null }),
      entry('0', { user: { '@id': null, 'username': 'deleted-user-0f3a9c2b7d1e5a40' } }),
    ], 3)])
    expect(reads()).toEqual([{}])
    expect(rows()).toEqual([
      'Home Published by alice 2 Dec 2026, 09:30',
      'Component position Edited 1 Dec 2026, 10:00',
      'Text 0 Edited by a deleted user 1 Dec 2026, 10:00',
    ])
    expect(wrapper.get('[data-testid="history-count"]').text()).toBe('3 changes')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an assistant\'s change is marked as one, and says whose assistant it was', async () => {
    const { rows } = await setup([page([entry('1', { agent: { id: 'c1', name: 'Claude' } })])])
    expect(rows()).toEqual(['Text 1 Edited by Claude, alice\'s assistant 1 Dec 2026, 10:00 Assistant'])
  })

  test('an entry with no label is called by what it is, also on its chip', async () => {
    const { rows, wrapper } = await setup([page([entry('1', { label: null })])], '/_cwa/settings?resource=%2Fcomponent%2Fhtml_contents%2F1#history')
    expect(rows()).toEqual(['Component (Body Text) Edited by alice 1 Dec 2026, 10:00'])
    expect(wrapper.get('[data-testid="history-clear-resource"]').text()).toBe('Changes to Component (Body Text)')
  })

  test('a restore is a version of its own that says which version it restored', async () => {
    const { rows } = await setup([page([entry('3', { kind: 'restore', restoredFrom: { id: '1', createdAt: '2026-11-30T09:15:00+00:00' } })])])
    expect(rows()[0]).toBe('Text 3 Restored from 30 Nov 2026, 09:15 by alice 1 Dec 2026, 10:00')
  })

  test('with nothing recorded it says so', async () => {
    const { wrapper } = await setup([page([])])
    expect(wrapper.get('[data-testid="item-list-empty"]').text()).toBe('No changes yet. Changes to pages, components and layouts show here.')
    expect(wrapper.find('[data-testid="history-clear-filters"]').exists()).toBe(false)
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test.each([
    [404, 'The change history isn\'t turned on for this site.'],
    [403, 'Your account can\'t see the change history.'],
  ])('a %s says why there is no history, with nothing to retry', async (status, title) => {
    const { wrapper } = await setup([httpError(status)])
    expect(wrapper.get('[data-testid="history-unavailable"]').text()).toContain(title)
    expect(wrapper.find('[data-testid="item-list-retry"]').exists()).toBe(false)
    expect(wrapper.find('input[type="search"]').exists()).toBe(false)
  })

  test('a failure keeps the versions already shown, dimmed, and Retry reads them again', async () => {
    const { wrapper, rows, reads } = await setup([page([entry('1')]), httpError(500), page([entry('2')])])
    await router.replace({ hash: '#history', query: { kind: 'publish' } })
    await flushPromises()
    expect(wrapper.get('[data-testid="alert"]').text()).toContain('The history couldn\'t be loaded. The server answered 500.')
    expect(rows()).toEqual(['Text 1 Edited by alice 1 Dec 2026, 10:00'])
    expect(wrapper.get('[data-testid="item-list"]').element.parentElement!.className).toContain('cwa:opacity-60')
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="item-list-retry"]').trigger('click')
    await flushPromises()
    expect(reads()).toHaveLength(3)
    expect(reads()[2]).toEqual({ kind: 'publish' })
    expect(rows()).toEqual(['Text 2 Edited by alice 1 Dec 2026, 10:00'])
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
    expect(rows()).toEqual(['Text new Edited by alice 1 Dec 2026, 10:00'])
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
    expect(wrapper.get('[data-testid="item-list-empty"]').text()).toBe('No changes match these filters.')
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="history-clear-filters"]').trigger('click')
    await flushPromises()
    expect(route().query).toEqual({})
    expect(route().hash).toBe('#history')
    expect((wrapper.get('input[type="search"]').element as HTMLInputElement).value).toBe('')
  })

  test('the person and the resource are narrowed to from an entry, named, and can be cleared one by one', async () => {
    const { wrapper, route } = await setup()
    await wrapper.get('[data-testid="item-list-open"]').trigger('click')
    await flushPromises()
    document.querySelector<HTMLElement>('[data-testid="history-filter-user"]')!.click()
    await flushPromises()
    expect(document.querySelector('[data-testid="dialog"]')).toBeNull()
    expect(route().query).toEqual({ user: '/users/1' })
    expect(wrapper.get('[data-testid="history-clear-user"]').text()).toBe('Changes by alice')
    await wrapper.get('[data-testid="item-list-open"]').trigger('click')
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
  test('opens its detail, and closing it returns focus to its row', async () => {
    const { wrapper } = await setup()
    await wrapper.get('[data-testid="item-list-open"]').trigger('click')
    await flushPromises()
    expect(document.querySelector('[data-testid="dialog"] h2')!.textContent!.trim()).toBe('Text 1')
    document.querySelector<HTMLElement>('[data-testid="dialog-close"]')!.click()
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 450))
    await flushPromises()
    expect(document.querySelector('[data-testid="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(wrapper.get('[data-testid="item-list-open"]').element)
  })

  test('restored, the list is read again from the first page, where the restore is the newest version', async () => {
    const restoredAt = entry('9', { kind: 'restore', restoredFrom: { id: '31', createdAt: '2026-12-01T10:00:00+00:00' } })
    const { wrapper, reads, route, rows, fetch } = await setup([page([entry('31')], 45, 2), page([restoredAt, entry('1')], 46)], '/_cwa/settings?kind=update&page=2#history')
    fetch.mockImplementationOnce(async () => ({ changes: { title: { now: 'B', restored: 'A' } }, result: 'draft' }))
    await wrapper.get('[data-testid="item-list-open"]').trigger('click')
    await flushPromises()
    document.querySelector<HTMLElement>('[data-testid="history-open-restore"]')!.click()
    await flushPromises()
    document.querySelector<HTMLElement>('[data-testid="history-restore"]')!.click()
    await flushPromises()
    expect(document.querySelector('[data-testid="dialog"]')).toBeNull()
    expect(route().query).toEqual({ kind: 'update' })
    expect(reads().at(-1)).toEqual({ kind: 'update' })
    expect(rows()[0]).toBe('Text 9 Restored from 1 Dec 2026, 10:00 by alice 1 Dec 2026, 10:00')
  })

  test('a restore refused because it changed meanwhile reads the list again behind the dialog', async () => {
    const { wrapper, reads, fetch } = await setup()
    fetch.mockImplementationOnce(async () => ({ changes: { title: { now: 'B', restored: 'A' } }, result: 'draft' }))
    fetch.mockImplementationOnce(async () => {
      throw httpError(409, { detail: 'The resource of this version no longer exists.', current: null })
    })
    await wrapper.get('[data-testid="item-list-open"]').trigger('click')
    await flushPromises()
    document.querySelector<HTMLElement>('[data-testid="history-open-restore"]')!.click()
    await flushPromises()
    document.querySelector<HTMLElement>('[data-testid="history-restore"]')!.click()
    await flushPromises()
    expect(document.querySelector('[data-testid="history-restore-refused"]')).not.toBeNull()
    expect(reads()).toHaveLength(2)
  })
})
