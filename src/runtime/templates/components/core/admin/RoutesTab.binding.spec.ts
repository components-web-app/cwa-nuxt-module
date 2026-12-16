// @vitest-environment nuxt
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { computed, reactive } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import RoutesTab from './RoutesTab.vue'
import RoutesTabView from './RoutesTabView.vue'
import RoutesTabManage from './RoutesTabManage.vue'
import * as cwaComposable from '#cwa/composables/public/cwa'

const { mockPush } = vi.hoisted(() => ({ mockPush: vi.fn() }))

vi.mock('vue-router', async (importOriginal) => {
  const mod = await importOriginal<typeof import('vue-router')>()
  return {
    ...mod,
    useRoute: () => ({ name: '_cwa-resource-page', params: {}, query: {}, hash: '' }),
    useRouter: () => ({ push: mockPush }),
  }
})

vi.mock('vuejs-confirm-dialog', () => ({
  install: vi.fn(),
  createConfirmDialog: vi.fn(() => ({ reveal: vi.fn().mockResolvedValue({ isCanceled: true }) })),
}))

const childPageIri = '/_/pages/overview-uuid'
const conferenceIri = '/_/page_data/conference_datas/conference-uuid'

const childPage = {
  '@id': childPageIri,
  '@type': 'Page',
  'reference': '2027-overview',
  'parentPage': null,
  'parentPageData': conferenceIri,
}

const conference = {
  '@id': conferenceIri,
  '@type': 'ConferenceData',
  'title': '2027 Annual SRNT-E Conference',
  'parentPage': null,
  'parentPageData': null,
}

function mockCwa(extra: Record<string, any> = {}) {
  const store = reactive<Record<string, any>>({
    [childPageIri]: { data: childPage, apiState: { status: 'SUCCESS' } },
    [conferenceIri]: { data: conference, apiState: { status: 'SUCCESS' } },
    ...extra,
  })
  const createResource = vi.fn().mockResolvedValue({ '@id': '/_/routes//2027', 'path': '/2027' })
  const updateResource = vi.fn().mockResolvedValue({ '@id': '/_/routes//2027', 'path': '/2027' })
  const fetchResource = vi.fn()
  // @ts-expect-error
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    resources: {
      getResource: vi.fn((iri: string) => computed(() => store[iri])),
      isDataPage: computed(() => false),
      pageDataIri: computed(() => undefined),
      pageIri: computed(() => undefined),
    },
    resourcesManager: { createResource, updateResource, deleteResource: vi.fn(), addError: vi.fn() },
    fetchResource,
    fetch: vi.fn(() => ({ response: Promise.resolve({ _data: { children: [] } }) })),
    getApiDocumentation: vi.fn().mockResolvedValue(undefined),
  }))
  return { createResource, updateResource }
}

const subViewStub = { template: '<div><slot name="main" /><slot /></div>' }

function saveButton(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAllComponents({ name: 'CwaUiButton' }).find(button => ['Save route', 'Add route'].includes(button.props('label')))!
}

async function openRoute(wrapper: ReturnType<typeof mount>) {
  await wrapper.findComponent(RoutesTabView).vm.$emit('open', 'route')
  await flushPromises()
}

async function save(wrapper: ReturnType<typeof mount>) {
  await saveButton(wrapper).vm.$emit('click')
  await flushPromises()
}

describe('RoutesTab route binding', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('nested child under a data page: a route created after switching the modal to the parent is bound to the parent page data', async () => {
    const { createResource } = mockCwa()
    const wrapper = mount(RoutesTab, {
      props: { pageResource: childPage as any },
      shallow: true,
      global: { stubs: { CwaUiSubView: subViewStub } },
    })
    await flushPromises()

    await wrapper.setProps({ pageResource: conference as any })
    await flushPromises()

    await openRoute(wrapper)
    await wrapper.findComponent(RoutesTabManage).vm.$emit('update:modelValue', '/2027')
    await save(wrapper)

    expect(createResource).toHaveBeenCalledOnce()
    const { endpoint, data } = createResource.mock.calls[0]![0]
    expect(endpoint).toBe('/_/routes')
    expect(data.path).toBe('/2027')
    expect(data.pageData).toBe(conferenceIri)
    expect(data.page).toBeUndefined()
  })

  test('the unsaved page decides whether a parent that is not live holds it back', async () => {
    const draftRoute = { '@id': '/_/routes//2027', '_metadata': {} }
    mockCwa({ [conferenceIri]: { data: { ...conference, route: draftRoute['@id'] } }, [draftRoute['@id']]: { data: draftRoute } })
    vi.mocked(cwaComposable.useCwa().fetchResource).mockResolvedValue(draftRoute as any)
    const wrapper = mount(RoutesTab, {
      props: { pageResource: childPage as any, draft: { ...childPage } },
      shallow: true,
      global: { stubs: { CwaUiSubView: subViewStub } },
    })
    await flushPromises()
    expect(wrapper.findComponent(RoutesTabView).props('heldBackByParent')).toBe(false)

    await wrapper.setProps({ draft: { ...childPage, isReachableWithoutRoute: true } })
    await flushPromises()
    expect(wrapper.findComponent(RoutesTabView).props('heldBackByParent')).toBe('not-live')
  })

  test('the loading state clears once the parent page takes up the route it was given', async () => {
    mockCwa()
    const wrapper = mount(RoutesTab, {
      props: { pageResource: conference as any },
      shallow: true,
      global: { stubs: { CwaUiSubView: subViewStub } },
    })
    await flushPromises()

    await openRoute(wrapper)
    await wrapper.findComponent(RoutesTabManage).vm.$emit('update:modelValue', '/2027')
    await save(wrapper)
    expect(wrapper.findComponent(RoutesTabView).props('isLoading')).toBe(true)

    await wrapper.setProps({ pageResource: { ...conference, route: '/_/routes//2027' } as any })
    await flushPromises()
    expect(wrapper.findComponent(RoutesTabView).props('isLoading')).toBe(false)
  })

  test('saving the go-live date on a parent route that redirects to a child does not send the child\'s borrowed page', async () => {
    const parentRouteIri = '/_/routes//2027'
    const { updateResource } = mockCwa({
      [parentRouteIri]: {
        data: {
          '@id': parentRouteIri,
          '@type': 'Route',
          'name': '/2027',
          'path': '/2027',
          'pageData': conferenceIri,
          'page': childPageIri,
          'redirect': '/_/routes//2027/overview',
        },
        apiState: { status: 'SUCCESS', path: '/_/route_redirects//2027' },
      },
    })
    const wrapper = mount(RoutesTab, {
      props: { pageResource: { ...conference, route: parentRouteIri } as any },
      shallow: true,
      global: { stubs: { CwaUiSubView: subViewStub } },
    })
    await flushPromises()

    await openRoute(wrapper)
    await wrapper.findComponent(RoutesTabManage).vm.$emit('update:liveAt', '2027-03-01T09:00:00+00:00')
    await save(wrapper)

    expect(updateResource).toHaveBeenCalledOnce()
    expect(updateResource.mock.calls[0]![0]).toEqual({
      endpoint: parentRouteIri,
      data: { liveAt: '2027-03-01T09:00:00+00:00' },
      onRequest: expect.any(Function),
    })
  })

  test('saving a live route the editor left untouched sends no request at all', async () => {
    const routeIri = '/_/routes//2027'
    const { updateResource } = mockCwa({
      [routeIri]: {
        data: {
          '@id': routeIri,
          '@type': 'Route',
          'name': '/2027',
          'path': '/2027',
          'pageData': conferenceIri,
          'liveAt': '2020-01-01T00:00:00+00:00',
        },
        apiState: { status: 'SUCCESS', path: '/_/route_redirects//2027' },
      },
    })
    const wrapper = mount(RoutesTab, {
      props: { pageResource: { ...conference, route: routeIri } as any },
      shallow: true,
      global: { stubs: { CwaUiSubView: subViewStub } },
    })
    await flushPromises()

    await openRoute(wrapper)
    expect(saveButton(wrapper).props('disabled')).toBe(true)
    await save(wrapper)

    expect(updateResource).not.toHaveBeenCalled()
  })

  function scheduledParentRoute(liveAt: string) {
    const routeIri = '/_/routes//2027'
    return {
      routeIri,
      store: {
        [routeIri]: {
          data: {
            '@id': routeIri,
            '@type': 'Route',
            'name': '/2027',
            'path': '/2027',
            'pageData': conferenceIri,
            'page': childPageIri,
            'liveAt': liveAt,
            '_metadata': { persisted: true, effectiveLiveAt: liveAt },
          },
          apiState: { status: 'SUCCESS', path: '/_/route_redirects//2027' },
        },
      },
    }
  }

  test('setting a scheduled route live, its path untouched, sends the new go-live date alone: no path, name, page or page data', async () => {
    const { routeIri, store } = scheduledParentRoute('2099-01-01T09:00:00+00:00')
    const { updateResource } = mockCwa(store)
    const wrapper = mount(RoutesTab, {
      props: { pageResource: { ...conference, route: routeIri } as any },
      shallow: true,
      global: { stubs: { CwaUiSubView: subViewStub } },
    })
    await flushPromises()

    await openRoute(wrapper)
    await wrapper.findComponent(RoutesTabManage).vm.$emit('update:liveAt', '2026-11-18T04:00:00.000Z')
    await flushPromises()
    expect(saveButton(wrapper).props('disabled')).toBe(false)
    await save(wrapper)

    expect(updateResource).toHaveBeenCalledOnce()
    expect(updateResource.mock.calls[0]![0]).toEqual({
      endpoint: routeIri,
      data: { liveAt: '2026-11-18T04:00:00.000Z' },
      onRequest: expect.any(Function),
    })
  })

  test('a go-live date set back to the stored one is not sent with a new path', async () => {
    const { routeIri, store } = scheduledParentRoute('2099-01-01T09:00:00+00:00')
    const { updateResource } = mockCwa(store)
    const wrapper = mount(RoutesTab, {
      props: { pageResource: { ...conference, route: routeIri } as any },
      shallow: true,
      global: { stubs: { CwaUiSubView: subViewStub } },
    })
    await flushPromises()

    await openRoute(wrapper)
    const manage = wrapper.findComponent(RoutesTabManage)
    await manage.vm.$emit('update:liveAt', null)
    await manage.vm.$emit('update:liveAt', '2099-01-01T09:00:00+00:00')
    await manage.vm.$emit('update:modelValue', '/2028')
    await flushPromises()
    await save(wrapper)

    expect(updateResource).toHaveBeenCalledOnce()
    const { data } = updateResource.mock.calls[0]![0]
    expect(data).toEqual({ path: '/2028', name: '/2028' })
  })

  describe('when the route stops being live (api-components-bundle#656)', () => {
    function liveRoute(liveUntil?: string) {
      const routeIri = '/_/routes//2027'
      return {
        routeIri,
        store: {
          [routeIri]: {
            data: {
              '@id': routeIri,
              '@type': 'Route',
              'name': '/2027',
              'path': '/2027',
              'pageData': conferenceIri,
              'liveAt': '2020-01-01T00:00:00+00:00',
              ...(liveUntil && { liveUntil }),
              '_metadata': { persisted: true, effectiveLiveAt: '2020-01-01T00:00:00+00:00', ...(liveUntil && { effectiveLiveUntil: liveUntil }) },
            },
            apiState: { status: 'SUCCESS', path: '/_/route_redirects//2027' },
          },
        },
      }
    }

    async function mountRoute(store: Record<string, any>, routeIri: string) {
      const mocks = mockCwa(store)
      const wrapper = mount(RoutesTab, {
        props: { pageResource: { ...conference, route: routeIri } as any },
        shallow: true,
        global: { stubs: { CwaUiSubView: subViewStub } },
      })
      await flushPromises()
      await openRoute(wrapper)
      return { wrapper, ...mocks }
    }

    test('the route\'s end is handed to the form, and a new one is saved alone', async () => {
      const { routeIri, store } = liveRoute()
      const { wrapper, updateResource } = await mountRoute(store, routeIri)

      await wrapper.findComponent(RoutesTabManage).vm.$emit('update:liveUntil', '2027-03-01T09:00:00.000Z')
      await flushPromises()
      expect(saveButton(wrapper).props('disabled')).toBe(false)
      await save(wrapper)

      expect(updateResource.mock.calls[0]![0]).toEqual({ endpoint: routeIri, data: { liveUntil: '2027-03-01T09:00:00.000Z' }, onRequest: expect.any(Function) })
    })

    test('turning Ends off sends no end, so the route stays live', async () => {
      const { routeIri, store } = liveRoute('2099-01-01T09:00:00+00:00')
      const { wrapper, updateResource } = await mountRoute(store, routeIri)
      const manage = wrapper.findComponent(RoutesTabManage)
      expect(manage.props('liveUntil')).toBe('2099-01-01T09:00:00+00:00')
      expect(manage.props('routePublication')).toMatchObject({ liveUntil: '2099-01-01T09:00:00+00:00', effectiveLiveUntil: '2099-01-01T09:00:00+00:00' })

      await manage.vm.$emit('update:liveUntil', null)
      await save(wrapper)

      expect(updateResource.mock.calls[0]![0]).toEqual({ endpoint: routeIri, data: { liveUntil: null }, onRequest: expect.any(Function) })
    })

    test('a new route is created with its end', async () => {
      const { createResource } = mockCwa()
      const wrapper = mount(RoutesTab, {
        props: { pageResource: conference as any },
        shallow: true,
        global: { stubs: { CwaUiSubView: subViewStub } },
      })
      await flushPromises()
      await openRoute(wrapper)
      const manage = wrapper.findComponent(RoutesTabManage)
      await manage.vm.$emit('update:modelValue', '/2027')
      await manage.vm.$emit('update:liveUntil', '2027-03-01T09:00:00.000Z')
      await save(wrapper)

      expect(createResource.mock.calls[0]![0].data).toMatchObject({ path: '/2027', liveUntil: '2027-03-01T09:00:00.000Z' })
    })
  })

  test('creating a route for a page still sends the full body including the page', async () => {
    const page = { '@id': '/_/pages/standalone-uuid', '@type': 'Page', 'reference': 'standalone', 'parentPage': null, 'parentPageData': null }
    const { createResource } = mockCwa({ [page['@id']]: { data: page, apiState: { status: 'SUCCESS' } } })
    const wrapper = mount(RoutesTab, {
      props: { pageResource: page as any },
      shallow: true,
      global: { stubs: { CwaUiSubView: subViewStub } },
    })
    await flushPromises()

    await openRoute(wrapper)
    await wrapper.findComponent(RoutesTabManage).vm.$emit('update:modelValue', '/standalone')
    await save(wrapper)

    expect(createResource).toHaveBeenCalledOnce()
    expect(createResource.mock.calls[0]![0].data).toEqual({
      '@type': 'Route',
      'path': '/standalone',
      'name': '/standalone',
      'page': page['@id'],
    })
  })
})
