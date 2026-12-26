// @vitest-environment nuxt
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref } from 'vue'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import List from './List.vue'
import { accountStatusChoice, roleLevelChoice } from '#cwa/templates/components/core/admin/list-choices'
import Select from '#cwa/templates/components/ui/Select.vue'
import { axe } from '../../../../../../test/utils/axe'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  head: vi.fn(),
  route: null as any,
}))

vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  mocks.route = reactive({ name: '_cwa-ecommerce-orders', params: {} as Record<string, string>, query: {} as Record<string, any> })
  const mod = await vi.importActual<typeof import('vue-router')>('vue-router')
  return { ...mod, useRoute: () => mocks.route, useRouter: () => ({ push: mocks.push, replace: mocks.replace }) }
})

vi.mock('#cwa/composables/cwa', () => ({
  useCwa: () => ({
    fetch: mocks.fetch,
    resources: { getResource: () => ref(null) },
  }),
}))

mockNuxtImport('useHead', () => mocks.head)

const orders = [
  { '@id': '/_ecommerce/orders/1', 'number': 'ORD-1' },
  { '@id': '/_ecommerce/orders/2', 'number': 'ORD-2' },
]

function respondWith(member: Record<string, unknown>[]) {
  mocks.fetch.mockImplementation(() => ({ response: Promise.resolve({ _data: { member, totalItems: member.length } }) }))
}

const itemSlot = `<template #item="{ data, link }"><div role="row" class="order-row" :data-link="JSON.stringify(link)"><span role="cell">{{ data.number }}</span></div></template>`

function mountList(props: Record<string, unknown> = {}, slots: Record<string, string> = {}) {
  return mount(List, {
    props: {
      title: 'Orders',
      fetchUrl: '/_ecommerce/orders',
      noun: 'orders',
      columns: [{ label: 'Order' }],
      searchLabel: 'Search orders',
      ...props,
    },
    slots: { item: itemSlot, ...slots },
    attachTo: document.body,
  })
}

describe('CwaAdminList', () => {
  beforeEach(() => {
    mocks.route.query = {}
    mocks.route.params = {}
    respondWith(orders)
  })

  afterEach(() => {
    mocks.fetch.mockReset()
  })

  test('an extension list loads its own collection, with the page query, when it mounts', async () => {
    mocks.route.query = { status: 'paid' }
    mountList()
    await flushPromises()
    expect(mocks.fetch).toHaveBeenCalledWith({ path: '/_ecommerce/orders?status=paid&perPage=20', noQuery: true })
  })

  test('each item renders through the extension\'s slot with a link to the list\'s own item dialog route', async () => {
    const wrapper = mountList()
    await flushPromises()
    const rows = wrapper.findAll('.order-row')
    expect(rows.map(row => row.text())).toEqual(['ORD-1', 'ORD-2'])
    expect(JSON.parse(rows[1]!.attributes('data-link')!)).toEqual({ name: '_cwa-ecommerce-orders-iri', params: { iri: '/_ecommerce/orders/2' }, query: {} })
  })

  test('the total is under the list, beside the pages, never in the toolbar', async () => {
    const wrapper = mountList({ createNoun: 'order' })
    await flushPromises()
    expect(wrapper.get('[data-testid="list-toolbar"]').text()).not.toContain('2 orders')
    expect(wrapper.get('[data-testid="list-content"]').text()).toContain('1–2 of 2')
  })

  test('a list that cannot create still announces one item in the singular, from singularNoun, and offers no Create', async () => {
    respondWith(orders.slice(0, 1))
    const wrapper = mountList({ singularNoun: 'order' })
    await flushPromises()
    expect(wrapper.get('[data-testid="list-announcer"]').text()).toBe('1 order')
    expect(wrapper.find('[data-testid="list-create"]').exists()).toBe(false)
  })

  test('Create in the toolbar and in the empty state goes to the add dialog, only when createNoun is given', async () => {
    respondWith([])
    const withoutCreate = mountList()
    await flushPromises()
    expect(withoutCreate.find('[data-testid="list-create"]').exists()).toBe(false)
    expect(withoutCreate.find('[data-testid="list-empty-create"]').exists()).toBe(false)
    withoutCreate.unmount()

    const wrapper = mountList({ createNoun: 'order' })
    await flushPromises()
    await wrapper.get('[data-testid="list-create"]').trigger('click')
    await wrapper.get('[data-testid="list-empty-create"]').trigger('click')
    expect(mocks.push).toHaveBeenCalledTimes(2)
    expect(mocks.push).toHaveBeenNthCalledWith(1, { name: '_cwa-ecommerce-orders-iri', params: { iri: 'add' }, query: {} })
    expect(mocks.push).toHaveBeenNthCalledWith(2, { name: '_cwa-ecommerce-orders-iri', params: { iri: 'add' }, query: {} })
  })

  test('an empty slot replaces the default Create button in the empty state', async () => {
    respondWith([])
    const wrapper = mountList({ createNoun: 'order' }, { empty: '<p data-testid="own-empty">Import orders</p>' })
    await flushPromises()
    expect(wrapper.find('[data-testid="own-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="list-empty-create"]').exists()).toBe(false)
  })

  test('the extension\'s filters and notice render in the toolbar and above the list', async () => {
    const wrapper = mountList({}, {
      filters: '<button type="button" data-testid="own-filter">Paid only</button>',
      notice: '<p data-testid="own-notice">Orders sync hourly.</p>',
    })
    await flushPromises()
    expect(wrapper.get('[data-testid="list-toolbar"]').find('[data-testid="own-filter"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="list-content"]').find('[data-testid="own-notice"]').exists()).toBe(true)
  })

  test('the phone sort menu offers only what the API says it can sort by', async () => {
    mocks.fetch.mockImplementation(() => ({ response: Promise.resolve({ _data: { member: orders, totalItems: 2, search: { mapping: [{ variable: 'order[total]' }] } } }) }))
    const wrapper = mountList({ columns: [{ label: 'Order', sort: 'number' }, { label: 'Total', sort: 'total' }] })
    await flushPromises()
    expect(wrapper.getComponent(Select).props('options').map((option: { label: string }) => option.label)).toEqual(['Default order', 'Total, ascending', 'Total, descending'])
  })

  test('reload fetches the list again, so a page can refresh it after its own action', async () => {
    const wrapper = mountList()
    await flushPromises()
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
    await (wrapper.vm as unknown as { reload: () => Promise<void> }).reload()
    expect(mocks.fetch).toHaveBeenCalledTimes(2)
    expect((wrapper.vm as unknown as { total: number }).total).toBe(2)
  })

  test('the page title is the list title', () => {
    mountList()
    expect(mocks.head).toHaveBeenCalledTimes(1)
    expect(mocks.head.mock.calls[0]![0].title()).toBe('Orders')
  })

  test('a search is sent under each of searchFields too, for APIs not yet reading search alone (#328)', async () => {
    mocks.route.query = { search: 'ORD' }
    mountList({ searchFields: ['number', 'email'] })
    await flushPromises()
    expect(mocks.fetch).toHaveBeenCalledWith({ path: '/_ecommerce/orders?search=ORD&perPage=20&number=ORD&email=ORD', noQuery: true })
  })

  test('the list announces one loaded item in the singular, as its count does', async () => {
    respondWith(orders.slice(0, 1))
    const wrapper = mountList({ singularNoun: 'order' })
    await flushPromises()
    expect(wrapper.get('[data-testid="list-content"]').text()).toContain('1 order')
    expect(wrapper.get('[data-testid="list-content"]').text()).not.toContain('1 orders')
  })

  test('the loaded items are handed to the page, which reads what the list needs beside them', async () => {
    const wrapper = mountList()
    await flushPromises()
    expect(wrapper.emitted('loaded')).toEqual([[orders]])
  })

  test('with no collection yet the list waits, keeping its heading and toolbar, and loads once it is given one', async () => {
    const wrapper = mountList({ fetchUrl: undefined })
    await flushPromises()
    expect(mocks.fetch).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="list-heading"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="list-toolbar"]').exists()).toBe(true)

    await wrapper.setProps({ fetchUrl: '/_ecommerce/orders' })
    await flushPromises()
    expect(mocks.fetch).toHaveBeenCalledWith({ path: '/_ecommerce/orders?perPage=20', noQuery: true })
  })

  test('outside an area the back link sits above the list\'s own heading', async () => {
    const wrapper = mountList({}, { back: '<a href="/back" data-testid="own-back">Back</a>' })
    await flushPromises()
    expect(wrapper.get('[data-testid="list-heading"]').find('[data-testid="own-back"]').exists()).toBe(true)
  })

  test('the page title can differ from the heading', () => {
    mountList({ headTitle: 'Orders - Shop' })
    expect(mocks.head.mock.calls[0]![0].title()).toBe('Orders - Shop')
  })

  test('has no axe violations with rows and with an empty list', async () => {
    const wrapper = mountList({ createNoun: 'order' }, { filters: '<button type="button">Paid only</button>' })
    await flushPromises()
    expect(wrapper.findAll('.order-row')).toHaveLength(2)
    expect(await axe(document.body)).toHaveNoViolations()
    wrapper.unmount()

    respondWith([])
    const empty = mountList({ createNoun: 'order' })
    await flushPromises()
    expect(empty.find('[data-testid="list-empty-create"]').exists()).toBe(true)
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('once the list has loaded, a filter the API does not list is gone and one it lists stays', async () => {
    mocks.fetch.mockImplementation(() => ({ response: Promise.resolve({ _data: { member: orders, totalItems: 2, search: { mapping: [{ variable: 'roleLevel' }] } } }) }))
    const wrapper = mountList({ choices: [accountStatusChoice, roleLevelChoice] })
    await flushPromises()

    expect(wrapper.findAll('[data-testid^="list-choice-"]').map(choice => choice.attributes('data-testid'))).toEqual(['list-choice-roleLevel'])
  })
})
