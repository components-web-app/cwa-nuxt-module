// @vitest-environment nuxt
import { describe, test, expect, vi, afterEach, beforeEach } from 'vitest'
import { ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import DataTypeListPage from './[type].vue'
import ListFilter from '#cwa/templates/components/core/admin/ListFilter.vue'

const { mockGetApiDocumentation, mockHead, listed } = vi.hoisted(() => ({
  mockGetApiDocumentation: vi.fn(),
  mockHead: vi.fn(),
  listed: { config: {} as Record<string, { name?: string, pluralName?: string }>, className: 'EventData', total: undefined as number | undefined },
}))

vi.mock('#build/cwa-page-data', () => ({ pageDataConfig: listed.config }))
vi.mock('#cwa-layer/_composables/useDataType', async () => {
  const { computed } = await import('vue')
  return { useDataType: () => ({ dataTypeClassName: computed(() => listed.className), dataType: computed(() => listed.className.charAt(0).toLowerCase() + listed.className.slice(1)) }) }
})
vi.mock('vue-router', async () => ({ ...await vi.importActual<typeof import('vue-router')>('vue-router'), useRoute: () => ({ query: {} }) }))
vi.mock('#cwa-layer/_composables/useListPage', () => ({
  useListPage: () => ({ goToAdd: vi.fn(), triggerReload: vi.fn(), computedItemLink: vi.fn(() => '/_cwa/data/event_data/x') }),
}))
vi.mock('#cwa-layer/_composables/useDynamicPageLoader', () => ({
  useDynamicPageLoader: () => ({ dynamicPages: ref([]), loadDynamicPageOptions: vi.fn() }),
}))
vi.mock('#cwa-layer/_composables/useDataList', () => ({ useDataList: vi.fn() }))

mockNuxtImport('useCwa', () => () => ({ getApiDocumentation: mockGetApiDocumentation }))
mockNuxtImport('useHead', () => mockHead)
mockNuxtImport('useCwaResourceRoute', () => () => ({ getInternalResourceLink: (iri: string) => ({ name: '_cwa-resource-page', params: { cwaPage0: iri } }) }))

async function setup(item: Record<string, any>) {
  mockGetApiDocumentation.mockResolvedValue({ entrypoint: { eventData: '/event_data', productPageData: '/product_page_data' } })
  const wrapper = mount(DataTypeListPage, {
    shallow: true,
    global: {
      stubs: {
        CwaAdminList: false,
        ListContent: {
          name: 'ListContent',
          props: ['fetchUrl', 'searchFields', 'columns', 'noun'],
          setup: () => ({ item, total: listed.total }),
          template: '<div><slot name="item" :data="item" /></div>',
        },
        ListRow: false,
        ListCell: false,
        PageListStatus: false,
      },
    },
  })
  await flushPromises()
  return wrapper
}

function status(wrapper: Awaited<ReturnType<typeof setup>>) {
  return wrapper.findAll('[role="cell"]')[1]!.text()
}

describe('/_cwa/data/[type]', () => {
  beforeEach(() => {
    listed.config.EventData = { name: 'Event', pluralName: 'Events' }
    listed.className = 'EventData'
    listed.total = undefined
  })

  afterEach(() => {
    vi.clearAllMocks()
    for (const key of Object.keys(listed.config)) delete listed.config[key]
  })

  test('each row offers Edit, which opens its modal, and View, which goes to the page data on the site', async () => {
    const wrapper = await setup({ '@id': '/event_data/1', 'title': 'Routed', 'route': null })

    expect(wrapper.get('[data-testid="list-row-edit"]').attributes()).toMatchObject({ 'to': '/_cwa/data/event_data/x', 'aria-label': 'Edit Routed' })
    expect(wrapper.get('[data-testid="list-row-view"]').attributes('aria-label')).toBe('View Routed')
    expect(wrapper.findComponent({ name: 'ListContent' }).props('columns').at(-1)).toMatchObject({ label: 'Actions', labelHidden: true })
  })

  test('the Status column fits the widest status badge, Inherited scheduled with its date (#461)', async () => {
    const wrapper = await setup({ '@id': '/page_data/1' })
    const status = wrapper.findComponent({ name: 'ListContent' }).props('columns').find((column: { label: string }) => column.label === 'Status')
    expect(status.width).toBe('17.5rem')
  })

  test('a page data with a route shows a loading badge until its route is read', async () => {
    const wrapper = await setup({ '@id': '/event_data/1', 'title': 'Routed', 'route': '/_/routes/r', 'isReachableWithoutRoute': false })
    expect(status(wrapper)).toBe('Loading status')
    expect(wrapper.find('[data-testid="page-status-no-route"]').exists()).toBe(false)
  })

  test('a routeless page data public without a route says so, as it is publicly loadable', async () => {
    const wrapper = await setup({ '@id': '/event_data/1', 'title': 'Flagged', 'route': null, 'isReachableWithoutRoute': true })
    expect(wrapper.find('[data-testid="page-status-public"]').exists()).toBe(true)
    expect(status(wrapper)).toBe('Public without a route')
  })

  test('a routeless page data not flagged says it has no route', async () => {
    const wrapper = await setup({ '@id': '/event_data/1', 'title': 'Private', 'route': null, 'isReachableWithoutRoute': false })
    expect(wrapper.find('[data-testid="page-status-no-route"]').exists()).toBe(true)
    expect(status(wrapper)).toBe('No route')
  })

  test('the create button is named by one item of the type, never the list\'s plural title (#461)', async () => {
    const wrapper = await setup({ '@id': '/event_data/1', 'title': 'Private', 'route': null })
    expect(wrapper.findComponent(ListFilter).props('createNoun')).toBe('event')
    expect(wrapper.findComponent(ListFilter).props('searchLabel')).toBe('Search events')
  })

  test('its title, search, list and count use the type\'s plural, and one item the singular', async () => {
    listed.total = 1
    const wrapper = await setup({ '@id': '/event_data/1', 'title': 'Private', 'route': null })
    expect(wrapper.findComponent({ name: 'ListHeading' }).props('title')).toBe('Events')
    expect(wrapper.findComponent({ name: 'ListContent' }).props('noun')).toBe('events')
    expect(wrapper.findComponent(ListFilter).props('count')).toBe('1 event')
    expect(mockHead.mock.calls[0]![0].title()).toBe('Events - Page Data')
  })

  test('a search matches a page data\'s title, in the type\'s own collection', async () => {
    const wrapper = await setup({ '@id': '/event_data/1', 'title': 'Private', 'route': null })
    expect(wrapper.findComponent({ name: 'ListContent' }).props()).toMatchObject({ fetchUrl: '/event_data', searchFields: ['title'] })
  })

  test('with several items, the count is in the plural', async () => {
    listed.total = 2
    const wrapper = await setup({ '@id': '/event_data/1', 'title': 'Private', 'route': null })
    expect(wrapper.findComponent(ListFilter).props('count')).toBe('2 events')
  })

  test('a type the app does not name reads as words from its class, never its class name', async () => {
    listed.className = 'ProductPageData'
    listed.total = 1
    const wrapper = await setup({ '@id': '/product_page_data/1', 'title': 'Private', 'route': null })
    expect(wrapper.findComponent({ name: 'ListHeading' }).props('title')).toBe('Product page data')
    expect(wrapper.findComponent(ListFilter).props('searchLabel')).toBe('Search product page data')
    expect(wrapper.findComponent(ListFilter).props('createNoun')).toBe('product page data')
    expect(wrapper.findComponent(ListFilter).props('count')).toBe('1 product page data')
  })
})
