// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, effectScope, reactive, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { usePageDepths } from './page-depths'
import * as cwaComposable from '#cwa/composables/public/cwa'

function setup(stored: Record<string, Record<string, any> | null>, opts: { root?: string, confirmDiscard?: () => boolean | Promise<boolean> } = {}) {
  const store = reactive<Record<string, any>>(Object.fromEntries(Object.entries(stored).map(([iri, data]) => [iri, data ? { data } : {}])))
  const fetchResource = vi.fn(async () => undefined)
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    resources: { getResource: (iri: string) => computed(() => store[iri]) },
    fetchResource,
  }) as unknown as ReturnType<typeof cwaComposable.useCwa>)
  const rootIri = ref<string | undefined>(opts.root ?? '/_/pages/child')
  const confirmDiscard = vi.fn(opts.confirmDiscard ?? (() => true))
  const scope = effectScope()
  const depths = scope.run(() => usePageDepths({ rootIri, confirmDiscard }))!
  return { depths, rootIri, confirmDiscard, fetchResource, store, scope }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('usePageDepths, the pages a nested page sits under', () => {
  test('the chain runs from the shallowest ancestor to the page, through parent pages and parent page data, named by reference, then title, then IRI', () => {
    const { depths } = setup({
      '/_/pages/child': { reference: 'Child', parentPageData: '/page_data/middle' },
      '/page_data/middle': { title: 'Middle', parentPage: '/_/pages/top' },
      '/_/pages/top': {},
    })
    expect(depths.depthOptions.value).toEqual([
      { label: '/_/pages/top', value: '/_/pages/top' },
      { label: 'Middle', value: '/page_data/middle' },
      { label: 'Child', value: '/_/pages/child' },
    ])
  })

  test('an ancestor not in the store is fetched shallowly, once, and the one on screen never is', async () => {
    const { fetchResource, store } = setup({ '/_/pages/child': { parentPage: '/_/pages/parent' } })
    await flushPromises()
    expect(fetchResource).toHaveBeenCalledTimes(1)
    expect(fetchResource).toHaveBeenCalledWith({ path: '/_/pages/parent', shallowFetch: true })
    store['/_/pages/child'] = { data: { parentPage: '/_/pages/parent', reference: 'Renamed' } }
    await flushPromises()
    expect(fetchResource).toHaveBeenCalledTimes(1)
  })

  test('an ancestor already in the store, even still loading, is not fetched', async () => {
    const { fetchResource } = setup({ '/_/pages/child': { parentPage: '/_/pages/parent' }, '/_/pages/parent': null })
    await flushPromises()
    expect(fetchResource).not.toHaveBeenCalled()
  })

  test('a new page is never fetched', async () => {
    const { fetchResource } = setup({}, { root: 'add' })
    await flushPromises()
    expect(fetchResource).not.toHaveBeenCalled()
  })

  test('choosing another depth asks to discard first and switches only when allowed', async () => {
    const answers = [false, true]
    const { depths, confirmDiscard } = setup({ '/_/pages/child': { parentPage: '/_/pages/parent' }, '/_/pages/parent': {} }, { confirmDiscard: () => answers.shift()! })
    depths.displayIriModel.value = '/_/pages/parent'
    await flushPromises()
    expect(depths.displayIri.value).toBe('/_/pages/child')
    depths.displayIriModel.value = '/_/pages/parent'
    await flushPromises()
    expect(depths.displayIri.value).toBe('/_/pages/parent')
    expect(confirmDiscard).toHaveBeenCalledTimes(2)
  })

  test('choosing the depth already shown asks nothing', async () => {
    const { depths, confirmDiscard } = setup({ '/_/pages/child': {} })
    depths.displayIriModel.value = '/_/pages/child'
    await flushPromises()
    expect(confirmDiscard).not.toHaveBeenCalled()
  })

  test('a new root page shows that page again', async () => {
    const { depths, rootIri } = setup({ '/_/pages/child': {}, '/_/pages/other': {} })
    rootIri.value = '/_/pages/other'
    await flushPromises()
    expect(depths.displayIri.value).toBe('/_/pages/other')
  })

  test('isDepth answers only for a page in the chain', () => {
    const { depths } = setup({ '/_/pages/child': { parentPage: '/_/pages/parent' }, '/_/pages/parent': {} })
    expect(depths.isDepth('/_/pages/parent')).toBe(true)
    expect(depths.isDepth('/_/pages/elsewhere')).toBe(false)
  })
})
