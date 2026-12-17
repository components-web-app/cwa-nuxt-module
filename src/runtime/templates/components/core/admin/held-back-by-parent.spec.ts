// @vitest-environment nuxt
import { describe, test, expect, vi, afterEach } from 'vitest'
import { computed, effectScope, reactive } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { useHeldBackByParent } from './held-back-by-parent'
import * as cwaComposable from '#cwa/composables/cwa'

function mockCwa(supportedClass: Record<string, any>[], initial: Record<string, any> = {}) {
  const store = reactive<Record<string, any>>(initial)
  const getApiDocumentation = vi.fn().mockResolvedValue({ docs: { supportedClass } })
  const fetchResource = vi.fn()
  // @ts-expect-error
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    resources: { getResource: vi.fn((iri: string) => computed(() => store[iri])) },
    fetchResource,
    getApiDocumentation,
  }))
  return { getApiDocumentation, fetchResource, store }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useHeldBackByParent, as the API decides who can view a page that is public without a route', () => {
  const past = '2020-01-01T00:00:00Z'
  const future = '2999-01-01T00:00:00Z'
  const parent = '/_/pages/parent'
  const top = '/_/pages/top'
  const other = '/_/pages/other'
  const live = { liveAt: past, _metadata: { effectiveLiveAt: past } }

  async function heldBack(page: Record<string, any>, resources: Record<string, any>, api: Record<string, any>) {
    const { store, fetchResource } = mockCwa([], Object.fromEntries(Object.entries(resources).map(([iri, data]) => [iri, { data }])))
    fetchResource.mockImplementation(async ({ path }: { path: string }) => {
      api[path] && (store[path] = { data: api[path] })
      return api[path]
    })
    const current = reactive<Record<string, any>>({ isReachableWithoutRoute: true, parentPage: parent, ...page })
    const result = effectScope().run(() => useHeldBackByParent(() => current))!
    await flushPromises()
    return { result, current, store, fetchResource }
  }

  test.each([
    ['live', live, false],
    ['a draft', { _metadata: {} }, 'not-live'],
    ['scheduled', { liveAt: future, _metadata: { effectiveLiveAt: future } }, 'not-live'],
    ['held back by its own parent\'s schedule', { liveAt: past, _metadata: { effectiveLiveAt: future } }, 'not-live'],
    ['held back by its own parent\'s draft', { liveAt: past, _metadata: {} }, 'not-live'],
    ['live with an end still to come', { liveAt: past, liveUntil: future, _metadata: { effectiveLiveAt: past, effectiveLiveUntil: future } }, false],
    ['ended (api-components-bundle#656)', { liveAt: past, liveUntil: '2021-01-01T00:00:00Z', _metadata: { effectiveLiveAt: past, effectiveLiveUntil: '2021-01-01T00:00:00Z' } }, 'ended'],
    ['taken down by its own parent\'s end', { liveAt: past, _metadata: { effectiveLiveAt: past, effectiveLiveUntil: '2021-01-01T00:00:00Z' } }, 'ended'],
  ])('a parent whose route is %s', async (_name, route, expected) => {
    const { result } = await heldBack({}, { [parent]: { route: '/_/routes//parent' } }, { '/_/routes//parent': route })
    expect(result.value).toBe(expected)
  })

  test('only the nearest ancestor with a route counts, past those without one', async () => {
    const draftAboveLive = await heldBack({}, { [parent]: { route: '/_/routes//parent', parentPage: top }, [top]: { route: '/_/routes//top' } }, { '/_/routes//parent': live, '/_/routes//top': {} })
    expect(draftAboveLive.result.value).toBe(false)

    const draftAboveUnrouted = await heldBack({}, { [parent]: { parentPageData: top }, [top]: { route: '/_/routes//top' } }, { '/_/routes//top': {} })
    expect(draftAboveUnrouted.result.value).toBe('not-live')
  })

  test('no ancestor with a route, a route that can\'t be loaded, or a parent that can\'t be loaded, says nothing', async () => {
    expect((await heldBack({}, { [parent]: {} }, {})).result.value).toBe(false)
    expect((await heldBack({}, {}, {})).result.value).toBe(false)
    const stale = await heldBack({}, { [parent]: { route: '/_/routes//parent' }, '/_/routes//parent': {} }, {})
    expect(stale.fetchResource).toHaveBeenCalledWith({ path: '/_/routes//parent', shallowFetch: true })
    expect(stale.result.value).toBe(false)
  })

  test('follows the unsaved switch, a changed parent and the parent\'s go-live, and loads no route while the switch is off', async () => {
    const { result, current, store, fetchResource } = await heldBack({ isReachableWithoutRoute: false }, { [parent]: { route: '/_/routes//parent' }, [other]: { route: '/_/routes//other' } }, { '/_/routes//parent': {}, '/_/routes//other': live })
    expect(fetchResource).not.toHaveBeenCalled()
    expect(result.value).toBe(false)

    current.isReachableWithoutRoute = true
    await flushPromises()
    expect(result.value).toBe('not-live')

    current.parentPage = other
    await flushPromises()
    expect(result.value).toBe(false)

    current.parentPage = parent
    await flushPromises()
    expect(result.value).toBe('not-live')
    store['/_/routes//parent'] = { data: live }
    expect(result.value).toBe(false)
  })

  test('a page with its own route is not held back this way', async () => {
    expect((await heldBack({ route: '/_/routes//own' }, { [parent]: { route: '/_/routes//parent' } }, { '/_/routes//parent': {} })).result.value).toBe(false)
  })
})
