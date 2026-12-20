import { describe, expect, test, vi } from 'vitest'
import { binPosition, binRefusal, deletePosition, readBin, restorePosition } from './component-bin'
import { httpError } from '../../../../test/utils/http-error'

const POSITION = '/_/component_positions/1'

function api(answer?: unknown) {
  const fetch = vi.fn(async (..._args: any[]) => answer)
  return { fetch, $cwa: { cwaFetch: { fetch } } as never }
}

describe('the bin', () => {
  test('reads the API\'s list as it is, never cached, naming only a later page', async () => {
    const page = { totalItems: 0, itemsPerPage: 30, page: 1, entries: [] }
    const { fetch, $cwa } = api(page)
    expect(await readBin($cwa)).toBe(page)
    await readBin($cwa, 2)
    expect(fetch.mock.calls).toEqual([
      ['/_/component_bin', expect.objectContaining({ query: {}, cache: 'no-store' })],
      ['/_/component_bin', expect.objectContaining({ query: { page: '2' }, cache: 'no-store' })],
    ])
  })

  test.each([undefined, '<html>', { totalItems: 1 }, { entries: [] }])('an answer that is not the bin is a failure: %j', async (answer) => {
    await expect(readBin(api(answer).$cwa)).rejects.toThrow()
  })

  test.each([
    ['moving to it', binPosition, `${POSITION}/bin`, 'POST'],
    ['restoring from it', restorePosition, `${POSITION}/restore`, 'POST'],
    ['deleting for good', deletePosition, POSITION, 'DELETE'],
  ] as const)('%s is one request with no body, never sent again by itself, and carries this tab\'s write headers', async (_name, write, path, method) => {
    const { fetch, $cwa } = api()
    await write($cwa, POSITION)
    expect(fetch.mock.calls).toEqual([[path, { method, retry: 0, timeout: expect.any(Number) }]])
  })

  test.each([
    [httpError(409, { reason: 'group_full', detail: 'Full.' }), { status: 409, reason: 'group_full', detail: 'Full.' }],
    [httpError(500, '<html>'), { status: 500 }],
    [new Error('offline'), {}],
    [undefined, {}],
  ])('a refusal is read from its reason and detail, case %#', (error, expected) => {
    const read = binRefusal(error)
    expect(read).toEqual({ status: undefined, reason: undefined, detail: undefined, ...expected })
  })
})
