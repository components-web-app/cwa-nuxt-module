// @vitest-environment nuxt
import { afterEach, describe, expect, test } from 'vitest'
import { changedFields, describeHistoryValue, entryAuthor, entryByline, entryTitle, fieldLabel, htmlText, sizeText } from './change-history-values'

describe('a recorded value is shown as something readable', () => {
  const originalTz = process.env.TZ

  afterEach(() => {
    process.env.TZ = originalTz
  })

  test.each([
    [null, { kind: 'empty' }],
    ['', { kind: 'empty' }],
    [true, { kind: 'text', text: 'On' }],
    [false, { kind: 'text', text: 'Off' }],
    [0, { kind: 'text', text: '0' }],
    [12.5, { kind: 'text', text: '12.5' }],
    ['Home', { kind: 'text', text: 'Home' }],
    ['/_api/component/html_contents/abc', { kind: 'iri', iri: '/_api/component/html_contents/abc' }],
    ['/about us', { kind: 'text', text: '/about us' }],
    [{ '@omitted': { bytes: 300000, sha256: 'x' } }, { kind: 'omitted', bytes: 300000 }],
    [{ '@omitted': {} }, { kind: 'omitted', bytes: undefined }],
    [{ a: 1 }, { kind: 'json', text: '{\n  "a": 1\n}' }],
    [{ '@omitted': {}, 'a': 1 }, { kind: 'json', text: '{\n  "@omitted": {},\n  "a": 1\n}' }],
  ])('%j', (value, expected) => {
    expect(describeHistoryValue(value)).toEqual(expected)
  })

  test('a date and time is shown on the editor\'s clock, keeping the value', () => {
    process.env.TZ = 'Europe/London'
    expect(describeHistoryValue('2026-07-01T09:00:00+00:00')).toEqual({ kind: 'date', text: '1 Jul 2026, 10:00', value: '2026-07-01T09:00:00+00:00' })
  })

  test('a list of positions keeps their order', () => {
    expect(describeHistoryValue(['/_/component_positions/2', null, '/_/component_positions/1'])).toEqual({ kind: 'list', items: [{ kind: 'iri', iri: '/_/component_positions/2' }, { kind: 'empty' }, { kind: 'iri', iri: '/_/component_positions/1' }] })
  })

  test('HTML is shown as its text, a line per block, and never as markup', () => {
    expect(describeHistoryValue('<h2>Title</h2><p>One <strong>bold</strong>   word<br>next</p><ul><li>a</li><li>b</li></ul><script>alert(1)</script>')).toEqual({ kind: 'text', text: 'Title\nOne bold word\nnext\na\nb\nalert(1)', html: true })
  })

  test('reading HTML as text runs none of it', () => {
    let ran = false
    ;(window as unknown as { ranHistory: () => void }).ranHistory = () => {
      ran = true
    }
    htmlText('<img src="x" onerror="ranHistory()"><p>Text</p>')
    expect(ran).toBe(false)
  })
})

describe('names', () => {
  test.each([
    ['title', 'Title'],
    ['publishedAt', 'Published at'],
    ['isReachableWithoutRoute', 'Is reachable without route'],
    ['uiClassNames', 'Ui class names'],
    ['componentPositions', 'Order'],
  ])('the field %s is called %s', (field, label) => {
    expect(fieldLabel(field)).toBe(label)
  })

  test('an entry is called by its label', () => {
    expect(entryTitle({ label: ' Home ', resourceType: 'Page', resource: '/_/pages/1' })).toBe('Home')
  })

  test.each([
    ['a page', '/_/pages/1', 'Page', 'Page'],
    ['a layout', '/_/layouts/1', 'Layout', 'Layout'],
    ['a position', '/_/component_positions/1', 'ComponentPosition', 'Component position'],
    ['page data, by the name its config gives', '/page_data/blog_article_datas/1', 'BlogArticleData', 'Page data (Blog article)'],
    ['page data with no config, by its class', '/page_data/event_datas/1', 'EventData', 'Page data (Event data)'],
    ['a component, by its display name', '/component/html_contents/1', 'HtmlContent', 'Component (Body Text)'],
    ['a component with no config, by its class', '/component/hero_banners/1', 'HeroBanner', 'Component (Hero banner)'],
  ])('with no label, %s is called by what it is', (_case, resource, resourceType, title) => {
    expect(entryTitle({ label: null, resourceType, resource })).toBe(title)
    expect(entryTitle({ label: ' ', resourceType, resource })).toBe(title)
  })

  test.each([
    [undefined, 'Too large to keep in the history'],
    [300000, 'Too large to keep in the history (293 KB)'],
    [3 * 1024 * 1024, 'Too large to keep in the history (3.0 MB)'],
  ])('a value of %j bytes not kept says so', (bytes, text) => {
    expect(sizeText(bytes)).toBe(text)
  })
})

describe('who made a change, a deleted user named by the API\'s pseudonym (#620)', () => {
  const alice = { '@id': '/_api/users/1', 'username': 'alice' }

  test.each([
    [alice, null, 'alice'],
    [null, null, undefined],
    [{ '@id': null, 'username': 'deleted-user-0f3a9c2b7d1e5a40' }, null, 'a deleted user'],
    [{ '@id': null, 'username': 'forgotten-user' }, null, 'a deleted user'],
    [{ '@id': null, 'username': 'deleted-user-of-the-month' }, null, 'deleted-user-of-the-month'],
    [{ '@id': null, 'username': 'a-deleted-user-0f3a9c2b7d1e5a40' }, null, 'a-deleted-user-0f3a9c2b7d1e5a40'],
    [alice, { id: 'c1', name: 'Claude' }, 'Claude, alice\'s assistant'],
    [alice, { id: 'c1', name: null }, 'alice\'s assistant'],
    [null, { id: 'c1', name: 'Claude' }, 'Claude, an assistant'],
    [{ '@id': null, 'username': 'deleted-user-0f3a9c2b7d1e5a40' }, { id: 'c1', name: null }, 'a deleted user\'s assistant'],
    [{ '@id': null, 'username': null }, { id: 'c1', name: null }, 'an assistant'],
  ])('%j with %j is %j', (user, agent, author) => {
    expect(entryAuthor({ user, agent })).toBe(author)
  })

  test('the byline says what was done and by whom, and a restore which version it came from', () => {
    process.env.TZ = 'UTC'
    expect(entryByline({ kind: 'publish', user: alice, agent: null, restoredFrom: null })).toBe('Published by alice')
    expect(entryByline({ kind: 'update', user: null, agent: null, restoredFrom: null })).toBe('Edited')
    expect(entryByline({ kind: 'update', user: { '@id': null, 'username': 'deleted-user-0f3a9c2b7d1e5a40' }, agent: null, restoredFrom: null })).toBe('Edited by a deleted user')
    expect(entryByline({ kind: 'restore', user: alice, agent: null, restoredFrom: { id: 'x', createdAt: '2026-12-01T10:00:00+00:00' } })).toBe('Restored from 1 Dec 2026, 10:00 by alice')
  })

  test('a restore of the state before a change says so, and one whose version is not named restored the state after it', () => {
    process.env.TZ = 'UTC'
    const restore = { kind: 'restore' as const, user: alice, agent: null }
    expect(entryByline({ ...restore, restoredFrom: { id: 'x', createdAt: '2026-12-01T10:00:00+00:00', version: 'before' } })).toBe('Restored from before 1 Dec 2026, 10:00 by alice')
    expect(entryByline({ ...restore, restoredFrom: { id: 'x', createdAt: '2026-12-01T10:00:00+00:00', version: 'after' } })).toBe('Restored from 1 Dec 2026, 10:00 by alice')
  })
})

test('the changed fields are every field before or after, by name', () => {
  expect(changedFields({ before: { title: 'A', body: 'x' }, after: { title: 'B', alt: 'y' } })).toEqual(['alt', 'body', 'title'])
  expect(changedFields({ before: null, after: null })).toEqual([])
})
