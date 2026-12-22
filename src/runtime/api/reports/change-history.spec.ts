import { afterEach, describe, expect, test, vi } from 'vitest'
import { resetLocalTimeZone } from '@internationalized/date'
import { changeHistoryQuery, previewRestore, readChangeHistory, restoreRefusal, restoreVersion } from './change-history'
import { httpError } from '../../../../test/utils/http-error'

function api(answer?: unknown) {
  const fetch = vi.fn(async (..._args: any[]) => answer)
  return { fetch, $cwa: { cwaFetch: { fetch } } as never }
}

const entry = { '@id': '/_api/_/change_history_entries/0b6c1f0e-1111-4111-8111-111111111111' }

describe('the list request', () => {
  const originalTz = process.env.TZ

  afterEach(() => {
    process.env.TZ = originalTz
    resetLocalTimeZone()
  })

  test('sends each filter by the API\'s own name, with the day range as RFC 3339 instants for the editor\'s whole days', () => {
    process.env.TZ = 'Europe/London'
    resetLocalTimeZone()
    expect(changeHistoryQuery({ q: '  home ', kind: 'publish', from: '2026-07-01', to: '2026-07-02', user: '/_api/users/1', resource: '/_api/_/pages/1', page: 3 })).toEqual({
      'q': 'home',
      'kind': 'publish',
      'createdAt[after]': '2026-06-30T23:00:00.000Z',
      'createdAt[before]': '2026-07-02T22:59:59.999Z',
      'user': '/_api/users/1',
      'resource': '/_api/_/pages/1',
      'page': '3',
    })
  })

  test('leaves out what is empty, unknown or not a day, and the first page', () => {
    expect(changeHistoryQuery({ q: ' ', kind: 'undo', from: 'yesterday', to: '', page: 1 })).toEqual({})
  })

  test('one bound of the range is sent alone', () => {
    expect(Object.keys(changeHistoryQuery({ to: '2026-07-02' }))).toEqual(['createdAt[before]'])
  })

  test('reads the API\'s list as it is, never cached', async () => {
    const page = { totalItems: 1, itemsPerPage: 30, page: 1, entries: [entry] }
    const { fetch, $cwa } = api(page)
    expect(await readChangeHistory($cwa, { kind: 'move' })).toBe(page)
    expect(fetch.mock.calls).toEqual([['/_/change_history_entries', expect.objectContaining({ query: { kind: 'move' }, cache: 'no-store' })]])
  })

  test.each([undefined, '<html>', { totalItems: 1 }, { entries: [] }, { member: [], totalItems: 0 }])('an answer that is not the history is a failure: %j', async (answer) => {
    await expect(readChangeHistory(api(answer).$cwa, {})).rejects.toThrow()
  })
})

describe('restoring a version', () => {
  test('the preview is read at the entry\'s own restore address', async () => {
    const preview = { changes: { title: { now: 'B', restored: 'A' } }, result: 'draft' }
    const { fetch, $cwa } = api(preview)
    expect(await previewRestore($cwa, entry)).toBe(preview)
    expect(fetch.mock.calls[0]![0]).toBe(`${entry['@id']}/restore`)
    expect(fetch.mock.calls[0]![1].method).toBeUndefined()
  })

  test('the state before a change is previewed and restored at the same address with version=before, and the state after it with no parameter, as before', async () => {
    const { fetch, $cwa } = api({ changes: {}, result: 'draft' })
    await previewRestore($cwa, entry, 'before')
    await previewRestore($cwa, entry, 'after')
    await previewRestore($cwa, entry)
    await restoreVersion($cwa, entry, 'before')
    await restoreVersion($cwa, entry)
    expect(fetch.mock.calls.map(([path, options]) => [path, options.method ?? 'GET', options.query])).toEqual([
      [`${entry['@id']}/restore`, 'GET', { version: 'before' }],
      [`${entry['@id']}/restore`, 'GET', undefined],
      [`${entry['@id']}/restore`, 'GET', undefined],
      [`${entry['@id']}/restore`, 'POST', { version: 'before' }],
      [`${entry['@id']}/restore`, 'POST', undefined],
    ])
  })

  test.each([undefined, { changes: [], result: 'draft' }, { changes: {}, result: 'published' }])('a preview that is not one is a failure: %j', async (answer) => {
    await expect(previewRestore(api(answer).$cwa, entry)).rejects.toThrow()
  })

  test('the restore is posted there as JSON and never sent again by itself', async () => {
    const { fetch, $cwa } = api({ result: 'live', entry: null, resource: null })
    await restoreVersion($cwa, entry)
    expect(fetch.mock.calls).toEqual([[`${entry['@id']}/restore`, expect.objectContaining({ method: 'POST', body: {}, retry: 0, withoutWriteHeaders: true })]])
  })

  test.each([
    ['the resource gone', httpError(409, { status: 409, reason: 'gone', detail: 'Reworded.', current: null }), { kind: 'gone' }],
    ['the moved group gone', httpError(409, { status: 409, reason: 'group_gone', detail: 'Reworded.', current: { componentGroup: '/_/component_groups/2' } }), { kind: 'place-gone' }],
    ['a change meanwhile', httpError(409, { status: 409, reason: 'changed', detail: 'Reworded.', current: { title: 'C' } }), { kind: 'race' }],
    ['a change meanwhile that removed it', httpError(409, { status: 409, reason: 'changed', current: null }), { kind: 'race' }],
    ['the place in Trash', httpError(409, { status: 409, reason: 'binned', detail: 'Reworded.', current: null }), { kind: 'in-trash' }],
    ['another item at its address', httpError(409, { status: 409, reason: 'address_reused', detail: 'Reworded.', current: null }), { kind: 'address-reused' }],
    ['a conflict with no reason, by its words alone', httpError(409, { detail: 'The resource of this version no longer exists.', current: null }), { kind: 'conflict', detail: 'The resource of this version no longer exists.' }],
    ['a conflict with a reason not known yet', httpError(409, { reason: 'something_new', detail: 'Something new.', current: { title: 'C' } }), { kind: 'conflict', detail: 'Something new.' }],
    ['a conflict with no words', httpError(409), { kind: 'conflict', detail: undefined }],
    ['a delete', httpError(422, { detail: 'A delete has no version to restore.' }), { kind: 'not-restorable' }],
    ['a refusal of its own', httpError(403, { detail: 'You may not.' }), { kind: 'refused', detail: 'You may not.' }],
    ['a refusal with no words', httpError(500), { kind: 'refused', detail: undefined }],
    ['no answer', new Error('offline'), { kind: 'unreachable' }],
  ])('%s is read as the refusal it is', (_case, error, expected) => {
    expect(restoreRefusal(error)).toEqual(expected)
  })

  test.each([
    ['a create, which has no state before it', httpError(422, { detail: 'A create has no version before it.' }), { kind: 'nothing-before' }],
    ['a version the API does not know', httpError(400, { detail: 'version must be after or before.' }), { kind: 'before-refused' }],
  ])('asking for the state before %s is read as its own refusal, never the API\'s words', (_case, error, expected) => {
    expect(restoreRefusal(error, 'before')).toEqual(expected)
  })

  test('a 400 for the state after a change keeps the API\'s words', () => {
    expect(restoreRefusal(httpError(400, { detail: 'Send the restore as JSON.' }), 'after')).toEqual({ kind: 'refused', detail: 'Send the restore as JSON.' })
  })
})
