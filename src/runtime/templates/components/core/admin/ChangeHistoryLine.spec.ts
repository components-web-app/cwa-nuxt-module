// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { axe } from '../../../../../../test/utils/axe'
import ChangeHistoryLine from './ChangeHistoryLine.vue'
import type { ChangeHistoryEntry } from '#cwa/api/reports/change-history'
import * as cwaComposable from '#cwa/composables/cwa'
import { httpError } from '../../../../../../test/utils/http-error'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const { confirm, show } = vi.hoisted(() => ({ confirm: vi.fn(), show: vi.fn() }))
vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))

enableAutoUnmount(afterEach)

function entry(overrides: Partial<ChangeHistoryEntry> = {}): ChangeHistoryEntry {
  return {
    '@id': '/_/change_history_entries/1',
    'id': '1',
    'resource': '/_/pages/1',
    'resourceType': 'Page',
    'kind': 'update',
    'label': 'Home',
    'user': { '@id': '/users/1', 'username': 'alice' },
    'agent': null,
    'changeCount': 1,
    'createdAt': '2026-12-01T10:00:00+00:00',
    'modifiedAt': '2026-12-01T10:00:00+00:00',
    'before': { title: 'Hello' },
    'after': { title: 'Welcome' },
    'restoredFrom': null,
    'canRestore': true,
    ...overrides,
  }
}

const draft = { changes: { title: { now: 'Welcome back', restored: 'Welcome' } }, result: 'draft' }

async function setup(shown = entry(), answers: { preview?: unknown, restore?: unknown } = {}) {
  const fetch = vi.fn(async (_path: string, options: any = {}) => {
    const value = options.method === 'POST' ? answers.restore ?? { result: 'draft', entry: null, resource: null } : answers.preview ?? draft
    if (value instanceof Error) {
      throw value
    }
    return value
  })
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({ cwaFetch: { fetch }, events: new CwaEvents(CWA_EVENTS), resources: { findAllPublishableIris: (iri: string) => [iri] }, resourcesManager: { settleUpdates: async () => {} } }) as never)
  const wrapper = mount(ChangeHistoryLine, {
    attachTo: document.body,
    props: { entry: shown },
    global: { stubs: { NuxtLink: { props: ['to'], template: '<a :href="JSON.stringify(to)"><slot /></a>' } } },
  })
  await flushPromises()
  const find = (testId: string) => wrapper.find(`[data-testid="${testId}"]`)
  return {
    wrapper,
    find,
    posts: () => fetch.mock.calls.filter(([, options]) => options?.method === 'POST'),
    requests: () => fetch.mock.calls.map(([path, options]) => [options?.method ?? 'GET', path, options?.query]),
    click: async (testId: string) => {
      ;(find(testId).element as HTMLElement).focus()
      await find(testId).trigger('click')
      await flushPromises()
    },
  }
}

beforeEach(() => {
  process.env.TZ = 'UTC'
  confirm.mockReset().mockResolvedValue(true)
  show.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('an open History line', () => {
  test('names what changed in full, since its line cuts a long name short, and narrows the history to the person or the item', async () => {
    const { wrapper, find, click } = await setup()
    expect(find('history-entry-name').text()).toBe('Home')
    expect(find('history-entry-change').text()).toContain('Welcome')
    expect(await axe(document.body)).toHaveNoViolations()
    await click('history-filter-user')
    await click('history-filter-resource')
    expect(wrapper.emitted('filter')).toEqual([[{ user: '/users/1' }], [{ resource: '/_/pages/1' }]])
  })

  test('offers no filter by someone who has no account to filter by (#620)', async () => {
    const { find } = await setup(entry({ user: { '@id': null, 'username': 'deleted-user-0f3a9c2b7d1e5a40' } }))
    expect(find('history-filter-user').exists()).toBe(false)
  })

  test('a deletion offers no restore', async () => {
    const { find } = await setup(entry({ kind: 'delete', before: null, after: null, canRestore: false }))
    expect(find('history-entry-deleted').exists()).toBe(true)
    expect(find('history-open-restore').exists()).toBe(false)
  })
})

describe('restoring it in place', () => {
  test('shows what would change under its own heading, which takes the focus, with what changed still above it', async () => {
    const { wrapper, find, click, posts } = await setup()
    await click('history-open-restore')
    const panel = find('history-restore-panel')
    expect(document.activeElement).toBe(panel.get('h2').element)
    expect(document.activeElement!.textContent!.trim()).toBe('Restore this version?')
    expect(panel.attributes('aria-labelledby')).toBe(document.activeElement!.id)
    expect(find('history-preview-change').text()).toContain('Welcome back')
    expect(find('history-entry-change').exists()).toBe(true)
    expect(find('history-open-restore').exists()).toBe(false)
    expect(posts()).toEqual([])
    expect(await axe(document.body)).toHaveNoViolations()
    await click('history-restore')
    expect(posts()).toHaveLength(1)
    expect(wrapper.emitted('restored')).toHaveLength(1)
  })

  test.each(['Cancel', 'Escape'])('%s puts it away and gives the focus back to Restore this version, leaving the line open', async (how) => {
    const { find, click } = await setup()
    await click('history-open-restore')
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    how === 'Cancel' ? await click('history-restore-cancel') : document.activeElement!.dispatchEvent(event)
    await flushPromises()
    expect(find('history-restore-panel').exists()).toBe(false)
    expect(document.activeElement).toBe(find('history-open-restore').element)
    expect(event.defaultPrevented).toBe(how === 'Escape')
  })

  test('with no preview open, Escape is left to the list, which closes the line', async () => {
    const { find } = await setup()
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    find('history-open-restore').element.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })

  test('while it is being restored neither Cancel nor Escape puts it away, and the list is told to hold the line open', async () => {
    let answer: (value: boolean) => void = () => {}
    confirm.mockReturnValue(new Promise((resolve) => {
      answer = resolve
    }))
    const { wrapper, find, click } = await setup()
    await click('history-open-restore')
    await click('history-restore')
    expect(wrapper.emitted('update:restoring')).toEqual([[true]])
    await click('history-restore-cancel')
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    find('history-restore').element.dispatchEvent(event)
    await flushPromises()
    expect(event.defaultPrevented).toBe(true)
    expect(find('history-restore-panel').exists()).toBe(true)
    answer(false)
    await flushPromises()
    expect(wrapper.emitted('update:restoring')).toEqual([[true], [false]])
    await click('history-restore-cancel')
    expect(find('history-restore-panel').exists()).toBe(false)
  })

  test('once it can never be restored, putting the refusal away leaves the focus in the line, as Restore is gone with the View link', async () => {
    const { wrapper, find, click } = await setup(entry(), { preview: httpError(409, { reason: 'gone' }) })
    expect(find('history-entry-view').exists()).toBe(true)
    await click('history-open-restore')
    expect(find('history-restore-refused').text()).toContain('It no longer exists')
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(await axe(document.body)).toHaveNoViolations()
    await click('history-restore-cancel')
    expect(find('history-open-restore').exists()).toBe(false)
    expect(find('history-entry-view').exists()).toBe(false)
    expect(document.activeElement).toBe(find('history-line').element)
  })
})

describe('restoring the version before it (api-components-bundle#819)', () => {
  const RESTORE = '/_/change_history_entries/1/restore'

  test('beside Restore this version, it previews and restores the state before the change under its own heading, and Cancel gives the focus back to it', async () => {
    const { wrapper, find, click, requests } = await setup()
    expect(find('history-open-restore').text()).toBe('Restore this version')
    expect(find('history-open-restore-before').text()).toBe('Restore the version before this change')
    await click('history-open-restore-before')
    expect(document.activeElement!.textContent!.trim()).toBe('Restore the version before this change?')
    expect(find('history-open-restore').exists()).toBe(false)
    expect(find('history-open-restore-before').exists()).toBe(false)
    expect(await axe(document.body)).toHaveNoViolations()
    await click('history-restore-cancel')
    expect(document.activeElement).toBe(find('history-open-restore-before').element)
    await click('history-open-restore-before')
    await click('history-restore')
    expect(requests()).toEqual([['GET', RESTORE, { version: 'before' }], ['GET', RESTORE, { version: 'before' }], ['POST', RESTORE, { version: 'before' }]])
    expect(confirm.mock.calls[0]![0].title).toBe('Restore “Home” as it was before this change?')
    expect(wrapper.emitted('restored')).toHaveLength(1)
  })

  test('Restore this version still restores the state after the change, with no version sent', async () => {
    const { click, requests } = await setup()
    await click('history-open-restore')
    await click('history-restore')
    expect(requests()).toEqual([['GET', RESTORE, undefined], ['POST', RESTORE, undefined]])
  })

  test('a create has no state before it, so it offers only the version after it', async () => {
    const { find } = await setup(entry({ kind: 'create', before: null }))
    expect(find('history-open-restore').exists()).toBe(true)
    expect(find('history-open-restore-before').exists()).toBe(false)
  })

  test.each([
    [422, 'There is no version before this change, so it can\'t be restored.'],
    [400, 'The version before this change can\'t be restored.'],
  ])('a %i for the version before is said in words, never the API\'s', async (status, words) => {
    const { find, click } = await setup(entry(), { preview: httpError(status, { detail: 'version must be after or before.' }) })
    await click('history-open-restore-before')
    expect(find('history-restore-refused').text()).toBe(words)
    expect(find('history-restore').attributes('aria-disabled')).toBe('true')
  })
})
