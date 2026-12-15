// @vitest-environment nuxt
import { describe, test, expect, vi, afterEach } from 'vitest'
import { computed, effectScope, reactive } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { useHeldBackByParent, useRouteDefaults } from './route-defaults'
import * as cwaComposable from '#cwa/composables/public/cwa'

const announcementsIri = '/_/page_data/announcement_datas/a1'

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

async function defaults(page: Record<string, any>, className?: string) {
  const scope = effectScope()
  const result = scope.run(() => useRouteDefaults(() => page, className === undefined ? undefined : () => className))!
  await flushPromises()
  return result
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useRouteDefaults, a route starts with its nearest routed ancestor\'s path and its class prefix (api-components-bundle#601)', () => {
  test('a page data class with a routePrefix locks it in front of a new route and recommends the title under it', async () => {
    const { getApiDocumentation } = mockCwa([{ title: 'AnnouncementData', routePrefix: '/announcements' }])
    const result = await defaults({ title: 'Summer Fair' }, 'App\\Entity\\AnnouncementData')
    expect(getApiDocumentation).toHaveBeenCalled()
    expect(result.lockedPrefix.value).toBe('/announcements')
    expect(result.recommendedPath.value).toBe('/announcements/summer-fair')
  })

  test('the class is the page data\'s own @type when none is given', async () => {
    mockCwa([{ title: 'AnnouncementData', routePrefix: '/announcements' }])
    const result = await defaults({ '@type': 'AnnouncementData', 'title': 'Summer Fair' })
    expect(result.lockedPrefix.value).toBe('/announcements')
  })

  test('nested page data puts its class prefix after its routed parent\'s path', async () => {
    mockCwa([
      { title: 'AnnouncementData', routePrefix: '/announcements' },
      { title: 'UpdateData', routePrefix: '/updates' },
    ], {
      [announcementsIri]: { data: { '@id': announcementsIri, 'route': '/_/routes//announcements/summer-fair' } },
    })
    const result = await defaults({ title: 'Gates Open', parentPageData: announcementsIri }, 'UpdateData')
    expect(result.lockedPrefix.value).toBe('/announcements/summer-fair/updates')
    expect(result.recommendedPath.value).toBe('/announcements/summer-fair/updates/gates-open')
  })

  test('a class without a routePrefix still locks its routed parent\'s path', async () => {
    mockCwa([{ title: 'AnnouncementData' }], {
      [announcementsIri]: { data: { '@id': announcementsIri, 'route': '/_/routes//announcements/summer-fair' } },
    })
    const result = await defaults({ title: 'Gates Open', parentPageData: announcementsIri }, 'UpdateData')
    expect(result.lockedPrefix.value).toBe('/announcements/summer-fair')
    expect(result.recommendedPath.value).toBe('/announcements/summer-fair/gates-open')
  })

  test.each([
    ['/a%20b', '/a%2520b'],
    ['/a%25b', '/a%2525b'],
    ['/50%%20off', '/50%%2520off'],
    ['/50%-off', '/50%-off'],
  ])('a parent at %s locks its stored path, not the escaped one in its IRI (api-components-bundle#635)', async (path, inIri) => {
    mockCwa([], {
      '/_/pages/about': { data: { '@id': '/_/pages/about', 'route': `/_/routes/${inIri}` } },
    })
    const result = await defaults({ '@type': 'Page', 'title': 'Our Team', 'parentPage': '/_/pages/about' })
    expect(result.lockedPrefix.value).toBe(path)
  })

  test('a page under a routed parent page locks the parent\'s path, without reading the API docs', async () => {
    const { getApiDocumentation } = mockCwa([], {
      '/_/pages/about': { data: { '@id': '/_/pages/about', 'route': '/_/routes//about' } },
    })
    const result = await defaults({ '@type': 'Page', 'title': 'Our Team', 'parentPage': '/_/pages/about' })
    expect(result.lockedPrefix.value).toBe('/about')
    expect(result.recommendedPath.value).toBe('/about/our-team')
    expect(getApiDocumentation).not.toHaveBeenCalled()
  })

  test('an unrouted parent is skipped for the nearest routed ancestor, loading each one it needs', async () => {
    const { fetchResource, store } = mockCwa([], {
      '/_/pages/team': { data: { '@id': '/_/pages/team', 'parentPage': '/_/pages/about' } },
    })
    const result = await defaults({ '@type': 'Page', 'title': 'Jo', 'parentPage': '/_/pages/team' })
    expect(fetchResource).toHaveBeenCalledWith({ path: '/_/pages/about', shallowFetch: true })
    expect(result.lockedPrefix.value).toBeUndefined()

    store['/_/pages/about'] = { data: { '@id': '/_/pages/about', 'route': '/_/routes//about' } }
    await flushPromises()
    expect(result.lockedPrefix.value).toBe('/about')
    expect(result.parentHasNoRoute.value).toBe(true)
  })

  test('with no routed ancestor and no prefix, nothing is locked', async () => {
    mockCwa([], {
      '/_/pages/team': { data: { '@id': '/_/pages/team', 'parentPage': null, 'parentPageData': null } },
    })
    const result = await defaults({ '@type': 'Page', 'title': 'Jo', 'parentPage': '/_/pages/team' })
    expect(result.lockedPrefix.value).toBeUndefined()
    expect(result.recommendedPath.value).toBe('/jo')
  })

  test('a parent chain that loops ends without locking anything', async () => {
    mockCwa([], {
      '/_/pages/a': { data: { '@id': '/_/pages/a', 'parentPage': '/_/pages/b' } },
      '/_/pages/b': { data: { '@id': '/_/pages/b', 'parentPage': '/_/pages/a' } },
    })
    const result = await defaults({ '@type': 'Page', 'title': 'Jo', 'parentPage': '/_/pages/a' })
    expect(result.lockedPrefix.value).toBeUndefined()
  })

  test.each([[''], ['/'], ['announcements'], ['/announcements/'], [42]])('a routePrefix of %j is invalid configuration and locks nothing', async (routePrefix) => {
    mockCwa([{ title: 'AnnouncementData', routePrefix }])
    const result = await defaults({ title: 'Summer Fair' }, 'AnnouncementData')
    expect(result.lockedPrefix.value).toBeUndefined()
    expect(result.recommendedPath.value).toBe('/summer-fair')
  })

  test('an unloaded parent is fetched once, although the fetch reads the store at once and writes it later, as the real fetch does', async () => {
    const { fetchResource, store } = mockCwa([])
    store.fetches = 0
    fetchResource.mockImplementation(async () => {
      const fetches = store.fetches
      await Promise.resolve()
      fetches < 5 && (store.fetches = fetches + 1)
    })
    await defaults({ title: 'Child', parentPage: '/_/pages/parent' }, 'Page')
    await flushPromises()
    expect(fetchResource).toHaveBeenCalledTimes(1)
    expect(fetchResource).toHaveBeenCalledWith({ path: '/_/pages/parent', shallowFetch: true })
  })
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
