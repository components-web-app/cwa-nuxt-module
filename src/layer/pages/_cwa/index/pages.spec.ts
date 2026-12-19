// @vitest-environment nuxt
import { describe, test, expect, vi, afterEach } from 'vitest'
import { computed, ref } from 'vue'
import { mount } from '@vue/test-utils'
import ListRow from '#cwa/templates/components/core/admin/ListRow.vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import PagesListPage from './pages.vue'
import CwaAdminList from '#cwa/templates/components/main/admin/List.vue'
import FilterToggle from '#cwa/templates/components/core/ui/FilterToggle.vue'

const cwaConfig = vi.hoisted(() => ({
  resourcesConfig: {} as Record<string, any>,
  uiConfig: {} as Record<string, any>,
  layoutsConfig: {} as Record<string, any>,
  pagesConfig: {} as Record<string, any>,
}))
const { typesModel, listRoutes } = vi.hoisted(() => ({
  typesModel: { value: [] as string[] },
  listRoutes: { routes: {} as Record<string, any>, load: (() => {}) as (...args: any[]) => void, error: undefined as unknown, retry: (() => {}) as () => void },
}))
vi.mock('#build/cwa-config', () => cwaConfig)

vi.mock('vue-router', async () => ({ ...await vi.importActual<typeof import('vue-router')>('vue-router'), useRoute: () => ({ query: {} }) }))
vi.mock('#cwa-layer/_composables/useListPage', () => ({
  useListPage: () => ({ goToAdd: vi.fn(), triggerReload: vi.fn(), computedItemLink: vi.fn(() => '/_cwa/pages/x') }),
}))
vi.mock('#cwa/composables/cwa-query-bound-model', () => ({
  useCwaQueryBoundModel: (param: string) => {
    expect(param).toBe('isTemplate[]')
    const model = ref(typesModel.value)
    return {
      model: computed({
        get: () => model.value,
        set: (value: string[]) => {
          model.value = value
          typesModel.value = value
        },
      }),
    }
  },
}))
vi.mock('#cwa-layer/_composables/useListRoutes', async () => {
  const { ref } = await import('vue')
  return {
    useListRoutes: () => ({ routes: ref(listRoutes.routes), known: ref(true), error: ref(listRoutes.error), now: ref(new Date()), load: listRoutes.load, retry: listRoutes.retry }),
  }
})

mockNuxtImport('useCwaResourceRoute', () => () => ({ getInternalResourceLink: (iri: string) => ({ name: '_cwa-resource-page', params: { cwaPage0: iri } }) }))

function setup(uiComponent: string, stored: Record<string, any> = {}, listed: Record<string, any> = {}) {
  cwaConfig.pagesConfig = {
    PrimaryPageTemplate: { name: 'Primary Page' },
  }
  const item = { '@id': '/_/pages/1', 'reference': 'Home', 'isTemplate': false, uiComponent, ...stored }
  const raw = { ...item, ...listed }
  return mount(PagesListPage, {
    shallow: true,
    global: {
      stubs: {
        CwaAdminList: false,
        ListRow: false,
        ListCell: false,
        NuxtLink: true,
        CwaUiAlert: false,
        CwaUiButton: false,
        ListContent: {
          name: 'ListContent',
          props: ['fetchUrl', 'searchFields', 'columns', 'defaultOrder'],
          setup: () => ({ item, raw }),
          template: '<div><slot name="notice" /><slot name="item" :data="item" :raw-data="raw" /></div>',
        },
        ListFilter: { name: 'ListFilter', template: '<div><slot name="filters" /></div>' },
      },
    },
  })
}

describe('/_cwa/pages columns', () => {
  afterEach(() => {
    vi.clearAllMocks()
    typesModel.value = []
    listRoutes.routes = {}
  })

  test('the Status column is only as wide as its widest badge, so the path gets the rest, and is never narrower than a badge being loaded', () => {
    const status = setup('CwaPagePrimaryPageTemplate').findComponent({ name: 'ListContent' }).props('columns').find((column: { label: string }) => column.label === 'Status')
    expect(status.width).toBe('minmax(8rem,auto)')
  })

  test('a template names no page UI under it, which its settings already show, so every row is as tall', () => {
    expect(setup('CwaPagePrimaryPageTemplate', { isTemplate: true }).findComponent(ListRow).props('sub')).toBeUndefined()
  })

  test('opens last updated first, and says so', () => {
    expect(setup('CwaPagePrimaryPageTemplate').findComponent({ name: 'ListContent' }).props('defaultOrder')).toEqual({ modifiedAt: 'desc' })
  })
})

describe('/_cwa/pages list (#461)', () => {
  afterEach(() => {
    typesModel.value = []
    listRoutes.routes = {}
    listRoutes.load = () => {}
    listRoutes.error = undefined
    listRoutes.retry = () => {}
  })

  test('a template\'s count comes from the list\'s own answer, never the stored copy, which nothing refreshes when page data is added', () => {
    const wrapper = setup('CwaPagePrimaryPageTemplate', { isTemplate: true, _metadata: { pageDataCount: 0 } }, { _metadata: { pageDataCount: 14 } })

    const statuses = wrapper.findAllComponents({ name: 'PageListStatus' })
    expect(statuses.length).toBeGreaterThan(0)
    statuses.forEach(status => expect(status.props('pageDataCount')).toBe(14))
  })

  test('routes that could not be read mark every status unavailable and offer Retry, which reads them again', async () => {
    const retry = vi.fn()
    listRoutes.retry = retry
    listRoutes.error = new Error('offline')
    const wrapper = setup('CwaPagePrimaryPageTemplate', { route: '/_/routes//home' })

    const statuses = wrapper.findAllComponents({ name: 'PageListStatus' })
    expect(statuses.length).toBeGreaterThan(0)
    statuses.forEach(status => expect(status.props('failed')).toBe(true))
    expect(wrapper.get('[data-testid="list-routes-error"]').text()).toContain('Route statuses couldn\'t be loaded.')
    await wrapper.get('[data-testid="list-routes-retry"]').trigger('click')
    expect(retry).toHaveBeenCalledOnce()
  })

  test('routes that were read show no alert', () => {
    const wrapper = setup('CwaPagePrimaryPageTemplate')

    expect(wrapper.find('[data-testid="list-routes-error"]').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'PageListStatus' }).props('failed')).toBe(false)
  })

  test('a routed page\'s path has its own column on a wide screen, so its name has no second line there', () => {
    listRoutes.routes = { '/_/pages/1': { path: '/kitchens' } }
    const wrapper = setup('CwaPagePrimaryPageTemplate')
    expect(wrapper.findComponent({ name: 'ListContent' }).props('columns').map((column: { label: string, wide?: boolean }) => [column.label, !!column.wide])).toEqual([['Page', false], ['Path', true], ['Status', false], ['Updated', false], ['Actions', false]])
    expect(wrapper.findComponent(ListRow).props('sub')).toBeUndefined()
    expect(wrapper.findAll('[role="cell"]')[1]!.text()).toBe('/kitchens')
    expect(wrapper.get('[data-testid="list-row-narrow"]').text()).toBe('/kitchens')
  })

  test('the page, path and updated columns name the field they sort by, and no other column does', () => {
    const columns = setup('CwaPagePrimaryPageTemplate').findComponent({ name: 'ListContent' }).props('columns')
    expect(columns.filter((column: { sort?: string }) => column.sort)).toEqual([
      expect.objectContaining({ label: 'Page', sort: 'reference' }),
      expect.objectContaining({ label: 'Path', sort: 'route.path' }),
      expect.objectContaining({ sort: 'modifiedAt' }),
    ])
  })

  test('the loaded pages are handed over to read their routes', () => {
    const load = vi.fn()
    listRoutes.load = load
    const wrapper = setup('CwaPagePrimaryPageTemplate')
    wrapper.findComponent({ name: 'ListContent' }).vm.$emit('loaded', [{ '@id': '/_/pages/1' }])
    expect(load).toHaveBeenCalledWith([{ '@id': '/_/pages/1' }])
  })

  test('with neither type pressed every page is listed, and pressing one filters to it', async () => {
    const wrapper = setup('CwaPagePrimaryPageTemplate')
    const [staticToggle, dynamicToggle] = wrapper.findAllComponents(FilterToggle)
    expect(staticToggle!.props('modelValue')).toBe(false)
    expect(dynamicToggle!.props('modelValue')).toBe(false)

    staticToggle!.vm.$emit('update:modelValue', true)
    expect(typesModel.value).toEqual(['false'])
    dynamicToggle!.vm.$emit('update:modelValue', true)
    expect(typesModel.value).toEqual(['false', 'true'])
  })

  test('releasing a pressed type removes only that type', () => {
    typesModel.value = ['false', 'true']
    const wrapper = setup('CwaPagePrimaryPageTemplate')
    wrapper.findAllComponents(FilterToggle)[0]!.vm.$emit('update:modelValue', false)
    expect(typesModel.value).toEqual(['true'])
  })

  test('a search matches a page\'s reference, title or UI', () => {
    expect(setup('CwaPagePrimaryPageTemplate').findComponent({ name: 'ListContent' }).props('searchFields')).toEqual(['reference', 'title', 'uiComponent'])
  })

  test('a page row is marked Static page', () => {
    const wrapper = setup('CwaPagePrimaryPageTemplate')
    expect(wrapper.findComponent(ListRow).props('type')).toEqual({ label: 'Static page', colour: 'static' })
  })

  test('a template row is marked Template', () => {
    const wrapper = setup('CwaPagePrimaryPageTemplate', { isTemplate: true })
    expect(wrapper.findComponent(ListRow).props('type')).toEqual({ label: 'Template', colour: 'dynamic' })
  })

  test('each row offers Edit, which opens its modal, and View, which goes to the page on the site, under a hidden Actions column', () => {
    const wrapper = setup('CwaPagePrimaryPageTemplate')
    const row = wrapper.findComponent(ListRow)

    expect(row.props()).toMatchObject({ actions: true, to: '/_cwa/pages/x', view: { name: '_cwa-resource-page', params: { cwaPage0: '/_/pages/1' } } })
    expect(wrapper.findComponent({ name: 'ListContent' }).props('columns').at(-1)).toMatchObject({ label: 'Actions', labelHidden: true })
  })

  test('pages filter by the status of their route, beside the Static and Template buttons', () => {
    const wrapper = setup('CwaPagePrimaryPageTemplate')
    const choices = wrapper.getComponent(CwaAdminList).props('choices')!
    expect(choices.map(choice => choice.key)).toEqual(['routeStatus'])
    expect(choices[0]!.options.map(option => option.value)).toEqual(['live', 'scheduled', 'not_live', 'ended', 'no_route', 'public_without_route'])
    expect(wrapper.findAllComponents(FilterToggle).map(toggle => toggle.props('label'))).toEqual(['Static', 'Template'])
  })
})
