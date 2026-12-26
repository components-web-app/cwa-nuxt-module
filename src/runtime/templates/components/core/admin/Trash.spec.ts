// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, routerKey } from 'vue-router'
import { axe } from '../../../../../../test/utils/axe'
import Trash from './Trash.vue'
import type { BinEntry } from '#cwa/api/reports/component-bin'
import * as cwaComposable from '#cwa/composables/cwa'
import { httpError } from '../../../../../../test/utils/http-error'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const { confirm, show, chooseNewPlace } = vi.hoisted(() => ({ confirm: vi.fn(), show: vi.fn(), chooseNewPlace: vi.fn() }))
vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))
vi.mock('#cwa/admin/components/choose-new-place', () => ({ chooseNewPlace }))

enableAutoUnmount(afterEach)

const HOME = { iri: '/_/pages/1', title: 'Home', routePath: '/' }

function entry(id: string, overrides: Partial<BinEntry> = {}): BinEntry {
  return {
    position: `/_/component_positions/${id}`,
    component: `/component/texts/${id}`,
    componentType: 'ImageGallery',
    label: `Item ${id}`,
    deletedBy: { '@id': '/users/1', 'username': 'alice' },
    deletedAt: '2026-12-01T10:00:00+00:00',
    removedAt: '2026-12-31T10:00:00+00:00',
    originalPlaceExists: true,
    layout: null,
    renderedOn: [HOME],
    renderedOnCount: 1,
    ...overrides,
  }
}

async function setup(stored: BinEntry[], { refuse, total, path = '/_cwa/settings#trash' }: { refuse?: (method: string, path: string) => unknown, total?: number, path?: string } = {}) {
  let entries = [...stored]
  const writes: string[] = []
  const reads: unknown[] = []
  const fetch = vi.fn(async (requested: string, options: any = {}) => {
    const method = options.method ?? 'GET'
    const error = refuse?.(method, requested)
    if (error) {
      throw error
    }
    if (method === 'GET') {
      reads.push(options.query)
      return { totalItems: total ?? entries.length, itemsPerPage: 30, page: 1, entries }
    }
    writes.push(`${method} ${requested}`)
    entries = entries.filter(item => !requested.startsWith(item.position))
  })
  const events = new CwaEvents(CWA_EVENTS)
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({ cwaFetch: { fetch }, events }) as never)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:any(.*)', component: { render: () => null } }] })
  await router.push(path)
  const wrapper = mount(Trash, { attachTo: document.body, global: { provide: { [routerKey as symbol]: router } } })
  await flushPromises()
  const rows = () => wrapper.findAll('[data-testid="trash-row"]')
  return {
    wrapper,
    router,
    events,
    writes,
    reads,
    rows,
    actions: (index = 0) => rows()[index]!.findAll('button').map(button => button.text()),
    press: async (action: 'restore' | 'place' | 'delete', index = 0) => {
      await rows()[index]!.get(`[data-testid="trash-${action}"]`).trigger('click')
      await flushPromises()
    },
    refusal: (index = 0) => rows()[index]!.get('[data-testid="trash-refusal"]').text(),
  }
}

describe('Trash', () => {
  beforeEach(() => {
    confirm.mockReset().mockResolvedValue(true)
    show.mockReset()
    chooseNewPlace.mockReset().mockResolvedValue(true)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('says what each item is, where it came from, who deleted it and when it goes for good', async () => {
    const { wrapper, rows, actions } = await setup([entry('1'), entry('2', { label: null, deletedBy: null, removedAt: null, layout: { iri: '/_/layouts/1', reference: 'main' } })])
    expect(wrapper.get('[data-testid="trash-count"]').text()).toBe('2 components')
    expect(rows()[0]!.text()).toMatch(/Item 1.*Image gallery · From Home \(\/\).*Deleted by alice on .*2026.*Will be permanently deleted from .*2026/s)
    expect(rows()[1]!.text()).toMatch(/Image gallery.*From the layout main.*Deleted on /s)
    expect(rows()[1]!.get('[data-testid="trash-origin"]').text()).toBe('From the layout main')
    expect(rows()[1]!.text()).not.toContain('Will be deleted')
    expect(actions()).toEqual(['Restore', 'Permanently delete'])
    expect(rows()[0]!.findAll('button').map(button => button.attributes('aria-label'))).toEqual(['Restore Item 1', 'Permanently delete Item 1'])
    expect(await axe(wrapper.element)).toHaveNoViolations()
  })

  test('a deleted user\'s pseudonym is never shown', async () => {
    const { rows } = await setup([entry('1', { deletedBy: { '@id': null, 'username': 'deleted-user-0123456789abcdef' } })])
    expect(rows()[0]!.text()).toContain('Deleted by a deleted user on')
  })

  test('says which deletes never come here, and when it is empty', async () => {
    const { wrapper } = await setup([])
    expect(wrapper.text()).toContain('Pages, page data and any component that page data holds are permanently deleted straight away.')
    expect(wrapper.get('[data-testid="trash-empty"]').text()).toBe('Trash is empty.')
    expect(wrapper.find('[data-testid="trash-count"]').exists()).toBe(false)
  })

  test('Restore is told as a restore from Trash of its component at its position, after its POST', async () => {
    const { events, writes, press } = await setup([entry('1')])
    const told: unknown[] = []
    events.on('cwa:resource:restored', payload => told.push([payload, writes.length]))
    await press('restore')
    expect(told).toEqual([[{ iri: '/component/texts/1', targetIri: '/_/component_positions/1', from: 'trash' }, 1]])
  })

  test('a Restore a wrapper stops sends nothing and shows no refusal, as a cancel would', async () => {
    const { events, writes, press, rows } = await setup([entry('1')])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    events.wrap('restore', async () => undefined)
    await press('restore')
    expect([writes, rows()[0]!.get('[data-testid="trash-refusal"]').text(), show.mock.calls.length, warn.mock.calls.length]).toEqual([[], '', 0, 1])
  })

  test('Restore puts it back, reads the list again, moves focus to the next item and links to its page', async () => {
    const { router, writes, reads, rows, press } = await setup([entry('1'), entry('2')])
    await press('restore')
    expect(writes).toEqual(['POST /_/component_positions/1/restore'])
    expect(reads).toHaveLength(2)
    expect(rows()).toHaveLength(1)
    expect(document.activeElement).toBe(rows()[0]!.element)
    const toast = show.mock.calls[0]![0]
    expect(toast).toMatchObject({ tone: 'success', title: '“Item 1” restored' })
    toast.actions[0].onClick()
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/')
  })

  test('restoring the last item leaves focus in the tab', async () => {
    const { wrapper, press } = await setup([entry('1', { renderedOn: [] })])
    await press('restore')
    expect(document.activeElement).toBe(wrapper.element)
    expect(show.mock.calls[0]![0].actions).toBeUndefined()
  })

  test.each([
    ['group_gone', 'Its old place no longer exists.'],
    ['inside_itself', 'Its old place is now inside the component itself.'],
    ['component_not_allowed', 'Its old place no longer allows this component.'],
    ['ui_not_allowed', 'Its old place no longer allows its UI or style.'],
    ['group_full', 'Its old place is full.'],
  ])('a restore refused with %s says why and offers a new place instead', async (reason, text) => {
    const { actions, press, refusal, rows } = await setup([entry('1')], { refuse: method => method === 'POST' ? httpError(409, { reason }) : undefined })
    await press('restore')
    expect(refusal()).toBe(text)
    expect(actions()).toEqual(['Choose a new place', 'Permanently delete'])
    await press('place')
    expect(chooseNewPlace).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ position: '/_/component_positions/1' }), 'Item 1')
    expect(rows()).toHaveLength(1)
    expect(show).not.toHaveBeenCalled()
  })

  test.each([
    ['its content gone', httpError(409, { reason: 'component_gone' }), 'Its content no longer exists.'],
    ['someone who can\'t publish', httpError(403, { reason: 'publish_permission_live_change' }), 'This would change the live site straight away. Someone who can publish needs to do this.'],
    ['no connection', httpError(), 'Check your connection, then try again.'],
  ])('a restore refused for %s says why, offers no new place and can be tried again', async (_name, error, text) => {
    const { actions, press, refusal } = await setup([entry('1')], { refuse: method => method === 'POST' ? error : undefined })
    await press('restore')
    expect(refusal()).toBe(text)
    expect(actions()).toEqual(['Restore', 'Permanently delete'])
  })

  test('one someone else has already taken out of Trash leaves the list', async () => {
    let taken = false
    const { press, reads } = await setup([entry('1'), entry('2')], { refuse: (method) => {
      if (method === 'POST' && !taken) {
        taken = true
        return httpError(409, { reason: 'not_binned' })
      }
    } })
    await press('restore')
    expect(show.mock.calls).toEqual([[{ tone: 'info', title: '“Item 1” isn\'t in Trash any more' }]])
    expect(reads).toHaveLength(2)
  })

  test('when the old place is known to be gone, offers a new place straight away', async () => {
    const { actions, rows } = await setup([entry('1', { originalPlaceExists: false, renderedOn: [] })])
    expect(actions()).toEqual(['Choose a new place', 'Permanently delete'])
    expect(rows()[0]!.get('[data-testid="trash-note"]').text()).toBe('Its old place no longer exists.')
  })

  test('when its old place is itself not on a page, says where Restore would put it', async () => {
    const { actions, rows } = await setup([entry('1', { renderedOn: [], renderedOnCount: 0 })])
    expect(actions()).toEqual(['Restore', 'Permanently delete'])
    expect(rows()[0]!.get('[data-testid="trash-note"]').text()).toContain('such as another component in Trash. Restoring puts it back there.')
  })

  test('with its content gone, can only be deleted for good', async () => {
    const { actions } = await setup([entry('1', { component: null, componentType: null, label: null })])
    expect(actions()).toEqual(['Permanently delete'])
  })

  test('a new place that can\'t be started says so and stays on offer', async () => {
    chooseNewPlace.mockResolvedValue(false)
    const { press, refusal, actions } = await setup([entry('1', { originalPlaceExists: false })])
    await press('place')
    expect(refusal()).toBe('It couldn\'t be loaded. Try again.')
    expect(actions()).toContain('Choose a new place')
  })

  test('Permanently delete asks first, saying it can\'t be undone, and Keep in Trash sends nothing', async () => {
    const { press, writes, rows } = await setup([entry('1')])
    confirm.mockResolvedValue(false)
    await press('delete')
    expect(confirm).toHaveBeenCalledWith({
      title: 'Permanently delete “Item 1”?',
      lines: [{ text: 'It will be removed from Trash.' }, { text: 'This can\'t be undone.', emphasis: 'danger' }],
      keep: 'Keep in Trash',
      go: 'Permanently delete',
    })
    expect(writes).toEqual([])
    confirm.mockResolvedValue(true)
    await press('delete')
    expect(writes).toEqual(['DELETE /_/component_positions/1'])
    expect(rows()).toHaveLength(0)
    expect(show.mock.calls[0]![0].title).toBe('“Item 1” permanently deleted')
  })

  test('a failed read offers Retry and keeps nothing hidden', async () => {
    let fails = true
    const { wrapper, rows } = await setup([entry('1')], { refuse: () => fails ? httpError(500) : undefined })
    expect(wrapper.get('[data-testid="trash-failed"]').text()).toContain('The server answered 500.')
    fails = false
    await wrapper.get('[data-testid="trash-retry"]').trigger('click')
    await flushPromises()
    expect(rows()).toHaveLength(1)
    expect(wrapper.find('[data-testid="trash-failed"]').exists()).toBe(false)
  })

  test('someone the API refuses is told so', async () => {
    const { wrapper } = await setup([], { refuse: () => httpError(403) })
    expect(wrapper.get('[data-testid="trash-unavailable"]').text()).toContain('Your account can\'t see Trash.')
  })

  test('its page is kept in the URL beside the tab\'s hash', async () => {
    const { wrapper, reads, router } = await setup([entry('1')], { total: 61, path: '/_cwa/settings?page=2#trash' })
    expect(reads).toEqual([{ page: '2' }])
    expect(wrapper.find('nav[aria-label="Trash pages"]').exists()).toBe(true)
    expect(router.currentRoute.value.hash).toBe('#trash')
  })
})
