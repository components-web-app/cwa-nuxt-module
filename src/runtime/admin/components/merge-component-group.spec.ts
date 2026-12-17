import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, reactive } from 'vue'
import { mergeComponentGroup } from './merge-component-group'

type StoredResource = { data: Record<string, any> }

const store = reactive<Record<string, StoredResource>>({})
const updateResource = vi.fn()
const refreshComponentGroupOrder = vi.fn()
const deleteResource = vi.fn()

function orderedPositions(groupIri: string) {
  const positions: string[] | undefined = store[groupIri]?.data.componentPositions
  return positions
    ?.filter(iri => store[iri])
    .sort((a, b) => (store[a]!.data.sortValue ?? 0) - (store[b]!.data.sortValue ?? 0))
}

const $cwa = {
  resources: {
    getResource: (iri: string) => computed(() => store[iri]),
    getOrderedPositionsForGroup: vi.fn((iri: string, _includeNew?: boolean) => orderedPositions(iri)),
  },
  resourcesManager: { updateResource, deleteResource, refreshComponentGroupOrder },
}

function put(iri: string, data: Record<string, any> = {}) {
  store[iri] = { data: { '@id': iri, '_metadata': { persisted: true }, ...data } }
}

function group(iri: string, reference: string, location: string, positions: string[] = []) {
  put(iri, { '@type': 'ComponentGroup', 'reference': `${reference}_${location}`, location, 'componentPositions': positions })
}

function position(iri: string, groupIri: string, sortValue: number, component?: string) {
  put(iri, { '@type': 'ComponentPosition', 'componentGroup': groupIri, sortValue, component })
}

describe('mergeComponentGroup', () => {
  beforeEach(() => {
    updateResource.mockImplementation(async ({ endpoint }: { endpoint: string }) => ({ '@id': endpoint }))
    deleteResource.mockImplementation(async ({ endpoint }: { endpoint: string }) => {
      delete store[endpoint]
    })
  })

  afterEach(() => {
    for (const key of Object.keys(store)) {
      delete store[key]
    }
    updateResource.mockReset()
    deleteResource.mockReset()
    refreshComponentGroupOrder.mockReset()
  })

  function sourceAndTarget(targetSortValues: number[]) {
    const targetPositions = targetSortValues.map((_, index) => `/_/component_positions/t${index}`)
    group('/_/component_groups/hero', 'hero', '/_/pages/home', targetPositions)
    targetSortValues.forEach((sortValue, index) => position(`/_/component_positions/t${index}`, '/_/component_groups/hero', sortValue, `/component/x/t${index}`))
    group('/_/component_groups/top', 'top', '/_/pages/home', ['/_/component_positions/s-late', '/_/component_positions/s-early'])
    position('/_/component_positions/s-late', '/_/component_groups/top', 7, '/component/x/late')
    position('/_/component_positions/s-early', '/_/component_groups/top', 2, '/component/x/early')
  }

  test('moves every position to the end of the target in the source order, then deletes the emptied source without asking again', async () => {
    sourceAndTarget([0, 1, 2])
    const result = await mergeComponentGroup($cwa as any, '/_/component_groups/top', '/_/component_groups/hero')
    expect(updateResource.mock.calls.map(([event]) => [event.endpoint, event.data])).toEqual([
      ['/_/component_positions/s-early', { componentGroup: '/_/component_groups/hero', after: '/_/component_positions/t2' }],
      ['/_/component_positions/s-late', { componentGroup: '/_/component_groups/hero', after: '/_/component_positions/s-early' }],
    ])
    expect(updateResource.mock.calls[0]![0].refreshEndpoints).toEqual(['/_/component_groups/hero', '/_/component_groups/top'])
    expect(deleteResource).toHaveBeenCalledTimes(1)
    expect(deleteResource).toHaveBeenCalledWith({ endpoint: '/_/component_groups/top' }, true)
    expect(deleteResource.mock.invocationCallOrder[0]).toBeGreaterThan(updateResource.mock.invocationCallOrder[1]!)
    expect(result).toEqual({ failed: [], sourceDeleted: true })
  })

  test('re-reads the target\'s order once after the moves, since a move can renumber its other positions (#400)', async () => {
    sourceAndTarget([0, 1, 2])
    await mergeComponentGroup($cwa as any, '/_/component_groups/top', '/_/component_groups/hero')
    expect(refreshComponentGroupOrder).toHaveBeenCalledTimes(1)
    expect(refreshComponentGroupOrder).toHaveBeenCalledWith('/_/component_groups/hero')
    expect(refreshComponentGroupOrder.mock.invocationCallOrder[0]).toBeGreaterThan(updateResource.mock.invocationCallOrder[1]!)
  })

  test('moves into an empty target with no anchor first, so it goes to the end', async () => {
    sourceAndTarget([])
    await mergeComponentGroup($cwa as any, '/_/component_groups/top', '/_/component_groups/hero')
    expect(updateResource.mock.calls.map(([event]) => event.data)).toEqual([
      { componentGroup: '/_/component_groups/hero' },
      { componentGroup: '/_/component_groups/hero', after: '/_/component_positions/s-early' },
    ])
  })

  test('keeps the source group and reports the position when a move fails, still moving the rest in order', async () => {
    sourceAndTarget([0])
    updateResource.mockImplementationOnce(async () => undefined)
    const result = await mergeComponentGroup($cwa as any, '/_/component_groups/top', '/_/component_groups/hero')
    expect(updateResource.mock.calls.map(([event]) => [event.endpoint, event.data.after])).toEqual([
      ['/_/component_positions/s-early', '/_/component_positions/t0'],
      ['/_/component_positions/s-late', '/_/component_positions/t0'],
    ])
    expect(deleteResource).not.toHaveBeenCalled()
    expect(result).toEqual({ failed: ['/_/component_positions/s-early'], sourceDeleted: false })
  })

  test('reports the source as not deleted when its DELETE fails', async () => {
    sourceAndTarget([0])
    deleteResource.mockImplementationOnce(async () => undefined)
    const result = await mergeComponentGroup($cwa as any, '/_/component_groups/top', '/_/component_groups/hero')
    expect(result).toEqual({ failed: [], sourceDeleted: false })
  })

  test('never merges a group into itself', async () => {
    sourceAndTarget([0])
    const result = await mergeComponentGroup($cwa as any, '/_/component_groups/top', '/_/component_groups/top')
    expect(updateResource).not.toHaveBeenCalled()
    expect(deleteResource).not.toHaveBeenCalled()
    expect(result).toEqual({ failed: [], sourceDeleted: false })
  })
})
