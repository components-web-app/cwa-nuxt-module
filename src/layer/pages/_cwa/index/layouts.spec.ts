// @vitest-environment nuxt
import { describe, test, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import ListRow from '#cwa/templates/components/core/admin/ListRow.vue'
import LayoutsListPage from './layouts.vue'

vi.mock('vue-router', async () => ({ ...await vi.importActual<typeof import('vue-router')>('vue-router'), useRoute: () => ({ query: {} }) }))
vi.mock('#cwa-layer/_composables/useListPage', () => ({
  useListPage: () => ({ goToAdd: vi.fn(), triggerReload: vi.fn(), computedItemLink: vi.fn(() => '/_cwa/layouts/x') }),
}))

function setup(uiComponent: string) {
  const item = { '@id': '/_/layouts/1', 'reference': 'Main', uiComponent }
  return mount(LayoutsListPage, {
    shallow: true,
    global: {
      stubs: {
        CwaAdminList: false,
        ListContent: {
          name: 'ListContent',
          props: ['fetchUrl', 'searchFields', 'columns'],
          setup: () => ({ item }),
          template: '<div><slot name="item" :data="item" /></div>',
        },
      },
    },
  })
}

describe('/_cwa/layouts', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  test('a layout names no UI under it, which its settings already show, as a page doesn\'t', () => {
    expect(setup('CwaLayoutPrimary').findComponent(ListRow).props('sub')).toBeUndefined()
  })

  test('a layout row offers Edit only, as a layout has no page of its own to view', () => {
    const wrapper = setup('CwaLayoutPrimary')

    expect(wrapper.findComponent(ListRow).props()).toMatchObject({ actions: true, to: '/_cwa/layouts/x', view: undefined })
    expect(wrapper.findComponent({ name: 'ListContent' }).props('columns').at(-1)).toMatchObject({ label: 'Actions', labelHidden: true })
  })

  test('a search matches a layout\'s reference or UI', () => {
    expect(setup('CwaLayoutPrimary').findComponent({ name: 'ListContent' }).props('searchFields')).toEqual(['reference', 'uiComponent'])
  })
})
