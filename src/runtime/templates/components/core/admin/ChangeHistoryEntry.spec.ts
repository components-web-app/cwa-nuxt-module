// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { axe } from '../../../../../../test/utils/axe'
import ChangeHistoryEntry from './ChangeHistoryEntry.vue'
import type { ChangeHistoryEntry as Entry } from '#cwa/api/reports/change-history'
import * as cwaComposable from '#cwa/composables/cwa'
import { httpError } from '../../../../../../test/utils/http-error'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const { confirm, show } = vi.hoisted(() => ({ confirm: vi.fn(), show: vi.fn() }))
vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))

enableAutoUnmount(afterEach)

const ID = '0b6c1f0e-1111-4111-8111-111111111111'
const ENTRY_IRI = `/_/change_history_entries/${ID}`

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    '@id': ENTRY_IRI,
    'id': ID,
    'resource': '/component/html_contents/abc',
    'resourceType': 'HtmlContent',
    'kind': 'update',
    'label': 'Welcome',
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

const draftPreview = { changes: { title: { now: 'Welcome back', restored: 'Welcome' } }, result: 'draft' }
const goneDetail = { status: 409, reason: 'gone', detail: 'The API\'s own words.', current: null }
const placeGoneDetail = { status: 409, reason: 'group_gone', detail: 'The API\'s own words.', current: { componentGroup: '/_/component_groups/2' } }
const raceDetail = { status: 409, reason: 'changed', detail: 'The API\'s own words.', current: { title: 'Someone else' } }
const reusedDetail = { status: 409, reason: 'address_reused', detail: 'The API\'s own words.', current: null }

async function setup(shown: Entry = entry(), answers: { preview?: unknown[], restore?: unknown[] } = {}) {
  const previews = [...(answers.preview ?? [draftPreview])]
  const restores = [...(answers.restore ?? [{ result: 'draft', entry: null, resource: null }])]
  const fetch = vi.fn(async (_path: string, options: any = {}) => {
    const left = options.method === 'POST' ? restores : previews
    const value = left.length > 1 ? left.shift() : left[0]
    if (value instanceof Error) {
      throw value
    }
    return value
  })
  const events = new CwaEvents(CWA_EVENTS)
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({ cwaFetch: { fetch }, events, resources: { findAllPublishableIris: (iri: string) => [iri] }, resourcesManager: { settleUpdates: async () => {} } }) as never)
  const wrapper = mount(ChangeHistoryEntry, {
    attachTo: document.body,
    props: { entry: shown },
    global: { stubs: { NuxtLink: { props: ['to'], template: '<a :href="JSON.stringify(to)" data-link><slot /></a>' } } },
  })
  await flushPromises()
  return {
    wrapper,
    fetch,
    events,
    previews: () => fetch.mock.calls.filter(([, options]) => !options?.method).map(([path]) => path),
    posts: () => fetch.mock.calls.filter(([, options]) => options?.method === 'POST').map(([path, options]) => [path, options.body]),
  }
}

const q = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(`[data-testid="dialog"] ${selector}`)
const qa = (selector: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="dialog"] ${selector}`)]
function words(element?: Element | null) {
  if (!element) {
    return undefined
  }
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const parts: string[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const part = node.textContent?.replace(/\s+/g, ' ').trim()
    part && parts.push(part)
  }
  return parts.join(' ')
}
const text = (selector: string) => words(q(selector))

async function click(selector: string) {
  q(selector)!.click()
  await flushPromises()
}

beforeEach(() => {
  process.env.TZ = 'UTC'
  confirm.mockReset().mockResolvedValue(true)
  show.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('what an entry shows', () => {
  test('a right slide-over titled by the label, with what was done, when, by whom, the resource\'s ID to copy, and each field before and after', async () => {
    await setup()
    expect(q('[data-placement="right"]')).toBeNull()
    expect(document.querySelector('[data-testid="dialog"]')!.getAttribute('data-placement')).toBe('right')
    expect(text('h2')).toBe('Welcome')
    expect(text('[data-testid="history-entry-details"]')).toContain('Change Edited')
    expect(text('[data-testid="history-entry-details"]')).toContain('When 1 Dec 2026, 10:00')
    expect(text('[data-testid="history-entry-author"]')).toContain('alice')
    expect(q('[data-testid="history-entry-assistant"]')).toBeNull()
    expect(text('[data-testid="history-entry-resource"]')).toContain('/component/html_contents/abc')
    expect(q('button[aria-label="Copy ID /component/html_contents/abc"]')).not.toBeNull()
    expect(q('[data-testid="history-entry-view"]')).toBeNull()
    expect(q('[data-testid^="history-filter-"]')).toBeNull()
    expect(qa('[data-testid="history-entry-change"]').map(item => words(item))).toEqual(['Title Before Hello After Welcome'])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an assistant\'s change says which assistant made it for whom, marked as an assistant', async () => {
    await setup(entry({ agent: { id: 'c1', name: 'Claude' } }))
    expect(text('[data-testid="history-entry-author"]')).toContain('Claude, alice\'s assistant')
    expect(text('[data-testid="history-entry-assistant"]')).toBe('Assistant')
  })

  test('a change by a deleted user, named by the API\'s pseudonym, says Deleted user (#620)', async () => {
    await setup(entry({ user: { '@id': null, 'username': 'deleted-user-0f3a9c2b7d1e5a40' } }))
    expect(text('[data-testid="history-entry-author"]')).toBe('Deleted user')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a user forgotten by name alone is a deleted user too (#620)', async () => {
    await setup(entry({ user: { '@id': null, 'username': 'forgotten-user' } }))
    expect(text('[data-testid="history-entry-author"]')).toBe('Deleted user')
  })

  test('a deleted user\'s assistant\'s change says so, marked as an assistant (#620)', async () => {
    await setup(entry({ user: { '@id': null, 'username': 'deleted-user-0f3a9c2b7d1e5a40' }, agent: { id: 'c1', name: null } }))
    expect(text('[data-testid="history-entry-author"]')).toBe('a deleted user\'s assistant Assistant')
  })

  test('a change with no user, as a console write has, is Not recorded (#620)', async () => {
    await setup(entry({ user: null }))
    expect(text('[data-testid="history-entry-author"]')).toBe('Not recorded')
  })

  test('a restore says which version it restored, and that it may have changed nothing', async () => {
    await setup(entry({ kind: 'restore', before: {}, after: {}, restoredFrom: { id: 'x', createdAt: '2026-11-30T09:15:00+00:00' } }))
    expect(text('[data-testid="history-entry-restored-from"]')).toBe('The version of 30 Nov 2026, 09:15')
    expect(text('[data-testid="history-entry-no-fields"]')).toBe('Nothing needed to change: it already matched that version.')
    expect(q('[data-testid="history-open-restore"]')).not.toBeNull()
  })

  test('a restore of the state before a change names it as the version from before that change', async () => {
    await setup(entry({ kind: 'restore', before: {}, after: {}, restoredFrom: { id: 'x', createdAt: '2026-11-30T09:15:00+00:00', version: 'before' } }))
    expect(text('[data-testid="history-entry-restored-from"]')).toBe('The version from before 30 Nov 2026, 09:15')
  })

  test('a restore\'s own changes show the state before it and the state it restored', async () => {
    await setup(entry({ kind: 'restore', before: { title: 'Broken' }, after: { title: 'Hello' }, restoredFrom: { id: 'x', createdAt: '2026-11-30T09:15:00+00:00' } }))
    expect(text('[data-testid="history-entry-change"]')).toBe('Title Before Broken After Hello')
  })

  test('long HTML is its text, cut short until Show all', async () => {
    const paragraph = `<p>${'word '.repeat(80)}</p>`
    await setup(entry({ before: { html: '<p>Short</p>' }, after: { html: paragraph } }))
    const values = qa('[data-testid="history-value-text"]')
    expect(values[0]!.textContent).toBe('Short')
    expect(values[1]!.textContent!.endsWith('…')).toBe(true)
    expect(values[1]!.textContent!.length).toBeLessThanOrEqual(241)
    expect(q('[data-testid="history-entry-changes"] p')).toBeNull()
    const more = q<HTMLButtonElement>('[data-testid="history-value-more"]')!
    expect(more.getAttribute('aria-expanded')).toBe('false')
    await click('[data-testid="history-value-more"]')
    expect(qa('[data-testid="history-value-text"]')[1]!.textContent).toBe('word '.repeat(80).trim())
    expect(more.textContent!.trim()).toBe('Show less')
  })

  test('a reorder shows the positions in each order, with their IDs to copy', async () => {
    await setup(entry({ kind: 'reorder', resourceType: 'ComponentGroup', label: 'primary', before: { componentPositions: ['/_/component_positions/1', '/_/component_positions/2'] }, after: { componentPositions: ['/_/component_positions/2', '/_/component_positions/1'] } }))
    const lists = qa('[data-testid="history-value-list"]')
    expect(lists.map(list => list.querySelector('span')!.textContent)).toEqual(['2 positions', '2 positions'])
    expect([...lists[1]!.querySelectorAll('li')].map(item => item.textContent!.trim())).toEqual(['/_/component_positions/2', '/_/component_positions/1'])
    expect(q('button[aria-label="Copy ID /_/component_positions/2"]')).not.toBeNull()
  })

  test('a create lists what it was created with, a value too large to keep says so, and dates read on the clock', async () => {
    await setup(entry({ kind: 'create', before: null, after: { title: 'New', html: { '@omitted': { bytes: 300000, sha256: 'x' } }, publishedAt: '2026-12-02T08:00:00+00:00' } }))
    expect(qa('[data-testid="history-entry-change"]').map(item => words(item))).toEqual([
      'Html Too large to keep in the history (293 KB)',
      'Published at 2 Dec 2026, 08:00',
      'Title New',
    ])
  })

  test('a deletion has no version to restore', async () => {
    await setup(entry({ kind: 'delete', before: null, after: null, canRestore: false }))
    expect(text('[data-testid="history-entry-deleted"]')).toBe('It was deleted. A deletion has no version to restore.')
    expect(q('[data-testid="history-open-restore"]')).toBeNull()
    expect(q('[data-testid="history-entry-view"]')).toBeNull()
  })

  test.each([
    ['a page', '/_/pages/1', 'Page', { name: '_cwa-resource-page', params: { cwaPage0: '/_/pages/1' } }],
    ['page data', '/page_data/blog_article_datas/1', 'BlogArticleData', { name: '_cwa-resource-page', params: { cwaPage0: '/page_data/blog_article_datas/1' } }],
    ['a layout', '/_/layouts/1', 'Layout', { name: '_cwa-layouts-iri', params: { iri: '/_/layouts/1' } }],
  ])('%s can be viewed', async (_case, resource, resourceType, to) => {
    await setup(entry({ resource, resourceType }))
    expect(JSON.parse(q('[data-testid="history-entry-view"]')!.getAttribute('href')!)).toEqual(to)
    expect(text('[data-testid="history-entry-view"]')).toBe('View Welcome')
  })
})

describe('restoring this version', () => {
  test('first shows what would change now, field by field, and whether it comes back as a draft', async () => {
    const { previews, posts } = await setup(entry(), { preview: [{ changes: {
      body: { now: 'x', restored: null, restorable: false, reason: 'omitted' },
      legacy: { now: null, restored: null, restorable: false, reason: 'removed' },
      file: { now: 'new.jpg', restored: null, restorable: false, reason: 'not_kept' },
      title: { now: 'Welcome back', restored: 'Welcome' },
    }, result: 'draft' }] })
    await click('[data-testid="history-open-restore"]')
    expect(previews()).toEqual([`${ENTRY_IRI}/restore`])
    expect(posts()).toEqual([])
    expect(text('[data-testid="sub-view-title"]')).toBe('Restore this version?')
    expect(text('[data-testid="history-preview-result"]')).toBe('It comes back as a draft. Visitors see it only once it is published.')
    const rows = qa('[data-testid="history-preview-change"]')
    expect(rows.map(row => row.getAttribute('data-restorable'))).toEqual(['false', 'false', 'false', 'true'])
    expect(rows[2]!.querySelector('[data-testid="history-preview-unrestorable"]')!.textContent!.trim()).toBe('Can\'t be restored: earlier files aren\'t kept.')
    expect(rows[0]!.querySelector('[data-testid="history-preview-unrestorable"]')!.textContent!.trim()).toBe('Can\'t be restored: the old value was too large to keep in the history.')
    expect(rows[1]!.querySelector('[data-testid="history-preview-unrestorable"]')!.textContent!.trim()).toBe('Can\'t be restored: this field no longer exists.')
    expect(words(rows[3])).toBe('Title Now Welcome back Restored Welcome')
    expect(q<HTMLButtonElement>('[data-testid="history-restore"]')!.disabled).toBe(false)
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('with no label, it is called by what it is, in the title, the View link\'s place and the toast', async () => {
    await setup(entry({ label: null, resource: '/page_data/blog_article_datas/1', resourceType: 'BlogArticleData' }))
    expect(text('h2')).toBe('Page data (Blog article)')
    expect(text('[data-testid="history-entry-view"]')).toBe('View Page data (Blog article)')
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="history-restore"]')
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Restore this version of “Page data (Blog article)”?' }))
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ title: '“Page data (Blog article)” restored' }))
  })

  test('a live result says visitors see it straight away', async () => {
    await setup(entry(), { preview: [{ changes: { title: { now: 'B', restored: 'A' } }, result: 'live' }] })
    await click('[data-testid="history-open-restore"]')
    expect(text('[data-testid="history-preview-result"]')).toBe('This changes the live site. Visitors see it straight away.')
  })

  test('nothing restorable leaves nothing to press', async () => {
    await setup(entry(), { preview: [{ changes: { body: { now: 'x', restored: null, restorable: false, reason: 'omitted' } }, result: 'draft' }] })
    await click('[data-testid="history-open-restore"]')
    expect(text('[data-testid="history-preview-nothing"]')).toBe('Nothing else differs, so restoring would change nothing.')
    expect(q('[data-testid="history-restore"]')!.getAttribute('aria-disabled') === 'true' || q<HTMLButtonElement>('[data-testid="history-restore"]')!.disabled).toBe(true)
  })

  test('asks before restoring, and restores nothing when kept', async () => {
    confirm.mockResolvedValue(false)
    const { posts, wrapper } = await setup()
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="history-restore"]')
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Restore this version of “Welcome”?', keep: 'Don\'t restore', go: 'Restore this version', tone: 'accent' }))
    expect(posts()).toEqual([])
    expect(wrapper.emitted('restored')).toBeUndefined()
  })

  test('a live restore is confirmed as a danger', async () => {
    await setup(entry(), { preview: [{ changes: { title: { now: 'B', restored: 'A' } }, result: 'live' }] })
    confirm.mockResolvedValue(false)
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="history-restore"]')
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ tone: 'danger', lines: expect.arrayContaining([{ text: 'Visitors see it straight away.', emphasis: 'strong' }]) }))
  })

  test.each([
    [['file'], 'Files aren\'t restored. File keeps its current file. Upload earlier files again if you need them.'],
    [['image', 'file'], 'Files aren\'t restored. Image and File keep their current files. Upload earlier files again if you need them.'],
    [['image', 'file', 'logoFile'], 'Files aren\'t restored. Image, File and Logo file keep their current files. Upload earlier files again if you need them.'],
  ])('the confirm says the files in %j aren\'t restored, and the preview does not', async (fields, line) => {
    await setup(entry(), { preview: [{ ...draftPreview, files: { restorable: false, reason: 'not_kept', fields } }] })
    confirm.mockResolvedValue(false)
    await click('[data-testid="history-open-restore"]')
    expect(text('[data-testid="history-preview"]')).not.toContain('Files aren\'t restored')
    await click('[data-testid="history-restore"]')
    expect(confirm.mock.calls[0]![0].lines).toEqual([
      { text: 'It comes back as a draft. Visitors see it only once it is published.' },
      { text: line, emphasis: 'strong' },
      { text: 'It becomes the newest version in the history, so you can restore another version afterwards.', emphasis: 'muted' },
    ])
  })

  test('a resource without files is confirmed without the files line', async () => {
    await setup()
    confirm.mockResolvedValue(false)
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="history-restore"]')
    expect(confirm.mock.calls[0]![0].lines.map((line: { text: string }) => line.text).join(' ')).not.toContain('Files')
  })

  test('when only its files could differ, nothing would change and there is nothing to press', async () => {
    const { posts } = await setup(entry(), { preview: [{ changes: {}, result: 'draft', files: { restorable: false, reason: 'not_kept', fields: ['file'] } }] })
    await click('[data-testid="history-open-restore"]')
    expect(text('[data-testid="history-preview-nothing"]')).toBe('It already matches this version, so restoring would change nothing.')
    expect(q('[data-testid="history-restore"]')!.getAttribute('aria-disabled') === 'true' || q<HTMLButtonElement>('[data-testid="history-restore"]')!.disabled).toBe(true)
    await click('[data-testid="history-restore"]')
    expect(confirm).not.toHaveBeenCalled()
    expect(posts()).toEqual([])
  })

  test('a confirmed restore runs through the restore wrappers and is told as one from history; a kept one calls no wrapper', async () => {
    const { events, posts } = await setup()
    const seen: unknown[] = []
    events.wrap('restore', async (action, next) => {
      seen.push({ ...action, sent: posts().length })
      await next()
    })
    events.on('cwa:resource:restored', payload => seen.push(['told', payload, posts().length]))
    confirm.mockResolvedValueOnce(false)
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="history-restore"]')
    const afterKeep = [...seen]
    await click('[data-testid="history-restore"]')
    expect([afterKeep, seen]).toEqual([[], [
      { name: 'restore', iri: '/component/html_contents/abc', targetIri: '/component/html_contents/abc', from: 'history', sent: 0 },
      ['told', { iri: '/component/html_contents/abc', targetIri: '/component/html_contents/abc', from: 'history' }, 1],
    ]])
  })

  test('a restore a wrapper stops posts nothing and says nothing was restored', async () => {
    const { events, posts, wrapper } = await setup()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    events.wrap('restore', async () => undefined)
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="history-restore"]')
    expect([posts(), show.mock.calls.length, wrapper.emitted('restored'), q('[data-testid="history-restore-refused"]')]).toEqual([[], 0, undefined, null])
    expect(warn).toHaveBeenCalledExactlyOnceWith('[CWA] A \'restore\' wrapper stopped the action.')
  })

  test('once confirmed, posts the restore once, says so and hands back to the list', async () => {
    const { posts, wrapper } = await setup()
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="history-restore"]')
    expect(posts()).toEqual([[`${ENTRY_IRI}/restore`, {}]])
    expect(show).toHaveBeenCalledWith({ tone: 'success', title: '“Welcome” restored', description: 'It is a draft now. Publish it to show it to visitors.' })
    expect(wrapper.emitted('restored')).toHaveLength(1)
  })

  test.each([
    ['gone', httpError(409, goneDetail), 'It no longer exists, so this version can\'t be restored.'],
    ['its group gone', httpError(409, placeGoneDetail), 'The component group this version puts it back in no longer exists, so it can\'t be restored.'],
    ['at an address another route now has', httpError(409, reusedDetail), 'Another route now uses this address, so this version can\'t be restored.'],
  ])('a restore refused because it is %s says so, leaves nothing to press and has the list read again', async (_case, error, title) => {
    const { wrapper, posts } = await setup(entry({ resource: '/_/routes/about', resourceType: 'Route', label: '/about' }), { restore: [error] })
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="history-restore"]')
    expect(text('[data-testid="history-restore-refused"]')).toContain(title)
    expect(q<HTMLButtonElement>('[data-testid="history-restore"]')!.disabled || q('[data-testid="history-restore"]')!.getAttribute('aria-disabled') === 'true').toBe(true)
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(wrapper.emitted('restored')).toBeUndefined()
    expect(show).not.toHaveBeenCalled()
    expect(posts()).toHaveLength(1)
  })

  test('a restore that lost a race says someone changed it, reads what would change again and can be restored again', async () => {
    const changed = { changes: { title: { now: 'Someone else', restored: 'Welcome' } }, result: 'draft' }
    const { wrapper, previews, posts } = await setup(entry(), { preview: [draftPreview, changed], restore: [httpError(409, raceDetail), { result: 'draft', entry: null, resource: null }] })
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="history-restore"]')
    expect(text('[data-testid="history-restore-refused"]')).toBe('Someone changed it while this version was being restored. Nothing was restored. Check what would change now, then restore again.')
    expect(previews()).toHaveLength(2)
    expect(text('[data-testid="history-preview-change"]')).toBe('Title Now Someone else Restored Welcome')
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(await axe(document.body)).toHaveNoViolations()
    await click('[data-testid="history-restore"]')
    expect(posts()).toHaveLength(2)
    expect(wrapper.emitted('restored')).toHaveLength(1)
  })

  test.each([
    ['gone', goneDetail],
    ['at an address another item now has', reusedDetail],
  ])('once the preview says it is %s, its View link goes with Restore', async (_case, detail) => {
    await setup(entry({ resource: '/_/pages/1', resourceType: 'Page' }), { preview: [httpError(409, detail)] })
    expect(q('[data-testid="history-entry-view"]')).not.toBeNull()
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="sub-view-back"]')
    expect(q('[data-testid="history-entry-view"]')).toBeNull()
    expect(q('[data-testid="history-open-restore"]')).toBeNull()
  })

  test('a change that could still be restored keeps its View link after a race', async () => {
    await setup(entry({ resource: '/_/pages/1', resourceType: 'Page' }), { restore: [httpError(409, raceDetail)] })
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="history-restore"]')
    await click('[data-testid="sub-view-back"]')
    expect(q('[data-testid="history-entry-view"]')).not.toBeNull()
  })

  test('an entry the API says can\'t be restored has no View link or Restore', async () => {
    await setup(entry({ resource: '/_/pages/1', resourceType: 'Page', canRestore: false }))
    expect(q('[data-testid="history-entry-view"]')).toBeNull()
    expect(q('[data-testid="history-open-restore"]')).toBeNull()
  })

  test('a preview refused because it is gone says so before anything is pressed', async () => {
    const { wrapper } = await setup(entry(), { preview: [httpError(409, goneDetail)] })
    await click('[data-testid="history-open-restore"]')
    expect(text('[data-testid="history-restore-refused"]')).toContain('It no longer exists')
    expect(q('[data-testid="history-preview-failed"]')).toBeNull()
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  test('a conflict the module has no words for says what the API said, has the list read again and leaves Restore to try again', async () => {
    const { wrapper, posts } = await setup(entry(), { restore: [httpError(409, { status: 409, reason: 'something_new', detail: 'Something new happened.', current: null })] })
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="history-restore"]')
    expect(text('[data-testid="history-restore-refused"]')).toBe('This version wasn\'t restored. Something new happened.')
    expect(wrapper.emitted('changed')).toHaveLength(1)
    await click('[data-testid="history-restore"]')
    expect(posts()).toHaveLength(2)
  })

  test('a preview refused by a conflict with no reason says what the API said, not that it couldn\'t be loaded', async () => {
    const { wrapper } = await setup(entry(), { preview: [httpError(409, { status: 409, detail: 'Something new happened.', current: null })] })
    await click('[data-testid="history-open-restore"]')
    expect(text('[data-testid="history-restore-refused"]')).toBe('This version wasn\'t restored. Something new happened.')
    expect(q('[data-testid="history-preview-failed"]')).toBeNull()
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  test('a 422 says this change has no version to restore', async () => {
    await setup(entry(), { preview: [httpError(422, { detail: 'A delete has no version to restore.' })] })
    await click('[data-testid="history-open-restore"]')
    expect(text('[data-testid="history-restore-refused"]')).toBe('This change has no version to restore.')
  })

  test('a refusal of its own keeps its words and Restore, to try again', async () => {
    const { posts } = await setup(entry(), { restore: [httpError(403, { detail: 'You may not change this.' })] })
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="history-restore"]')
    expect(text('[data-testid="history-restore-refused"]')).toBe('This version wasn\'t restored. You may not change this.')
    await click('[data-testid="history-restore"]')
    expect(posts()).toHaveLength(2)
  })

  test('a preview that couldn\'t be read can be tried again', async () => {
    const { previews } = await setup(entry(), { preview: [new Error('offline'), draftPreview] })
    await click('[data-testid="history-open-restore"]')
    expect(text('[data-testid="history-preview-failed"]')).toContain('What restoring would change couldn\'t be loaded.')
    await click('[data-testid="history-preview-retry"]')
    expect(previews()).toHaveLength(2)
    expect(q('[data-testid="history-preview-change"]')).not.toBeNull()
  })

  test('Back returns to the change', async () => {
    await setup()
    await click('[data-testid="history-open-restore"]')
    await click('[data-testid="sub-view-back"]')
    expect(q('[data-testid="sub-view"]')).toBeNull()
    expect(q('[data-testid="history-open-restore"]')).not.toBeNull()
  })
})
