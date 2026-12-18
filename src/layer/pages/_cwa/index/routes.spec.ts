// @vitest-environment nuxt
import { describe, expect, test, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import RoutesListPage from './routes.vue'

vi.mock('#cwa-layer/_composables/useListPage', () => ({
  useListPage: () => ({ triggerReload: vi.fn(), computedItemLink: vi.fn() }),
}))

mockNuxtImport('useCwa', () => () => ({ resourcesManager: { deleteResource: vi.fn() } }))

describe('/_cwa/routes', () => {
  test('opens a route\'s page in the kit dialog without the old overlay around it', () => {
    const wrapper = mount(RoutesListPage, { shallow: true })

    expect(wrapper.findComponent({ name: 'ResourceModalOverlay' }).props('overlay')).toBe(false)
  })

  test('the Status column is only as wide as its widest badge, so the path gets the rest', () => {
    const wrapper = mount(RoutesListPage, { shallow: true })
    const status = wrapper.findComponent({ name: 'ListContent' }).props('columns').find((column: { label: string }) => column.label === 'Status')
    expect(status.width).toBeUndefined()
  })

  test('opens A to Z by path, and says so', () => {
    expect(mount(RoutesListPage, { shallow: true }).findComponent({ name: 'ListContent' }).props('defaultOrder')).toEqual({ path: 'asc' })
  })
})
