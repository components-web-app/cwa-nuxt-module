// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { nextSort, sortableFields, useListSort } from './list-sort'

// eslint-disable-next-line no-var
var route: { query: Record<string, any> }
const replace = vi.hoisted(() => vi.fn())
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  route = reactive({ query: {} as Record<string, any> })
  return { useRoute: () => route, useRouter: () => ({ replace }) }
})

const columns = [{ label: 'Order', sort: 'number' }, { label: 'Placed', sort: 'createdAt' }, { label: 'State' }]
const list = (order?: Record<string, 'asc' | 'desc'>, fields?: string[]) => useListSort(() => columns, () => order, () => fields)

describe('list sort', () => {
  beforeEach(() => {
    replace.mockReset()
    route.query = {}
  })

  test('a column sorts ascending, then descending, then gives the list its own order back', () => {
    const own = { property: 'createdAt', direction: 'desc' } as const
    expect(nextSort('number', own, own)).toEqual({ property: 'number', direction: 'asc' })
    expect(nextSort('number', { property: 'number', direction: 'asc' }, own)).toEqual({ property: 'number', direction: 'desc' })
    expect(nextSort('number', { property: 'number', direction: 'desc' }, own)).toBeUndefined()
  })

  test('the column a list is already sorted by, descending, turns ascending on its first press instead of doing nothing', () => {
    const own = { property: 'createdAt', direction: 'desc' } as const
    expect(nextSort('createdAt', own, own)).toEqual({ property: 'createdAt', direction: 'asc' })
  })

  test('sorting keeps the search and filters, and replaces any earlier order', () => {
    route.query = { 'search': 'smith', 'state[]': ['paid'], 'order[total]': 'desc' }
    list().toggle('number')
    expect(replace).toHaveBeenCalledWith({ query: { 'search': 'smith', 'state[]': ['paid'], 'order[number]': 'asc' } })
  })

  test('sorting from a later page goes to page 1 in one step, so that page of the new order is never loaded first', () => {
    route.query = { perPage: '20', page: '3' }
    list().toggle('number')
    expect(replace).toHaveBeenCalledExactlyOnceWith({ query: { 'perPage': '20', 'order[number]': 'asc' } })
  })

  test('the list\'s own order is asked for, so the rows match the header that says it is sorted, and the first press reverses it', () => {
    const sort = list({ number: 'asc' })
    expect(sort.withOrder({ perPage: '20' })).toEqual({ 'perPage': '20', 'order[number]': 'asc' })
    sort.toggle('number')
    expect(replace).toHaveBeenLastCalledWith({ query: { 'order[number]': 'desc' } })
  })

  test('a chosen order is never joined by the list\'s own, and a list with none asks for none', () => {
    expect(list().withOrder({ perPage: '20' })).toEqual({ perPage: '20' })
    route.query = { 'order[total]': 'asc' }
    expect(list({ number: 'asc' }).withOrder({ 'order[total]': 'asc' })).toEqual({ 'order[total]': 'asc' })
  })

  test('going back to the list\'s own order leaves no order in the address', () => {
    route.query = { 'search': 'smith', 'order[createdAt]': 'asc' }
    list({ createdAt: 'desc' }).toggle('createdAt')
    expect(replace).toHaveBeenCalledWith({ query: { search: 'smith' } })
  })

  test('only the column in use says how it is sorted, the list\'s own order included', () => {
    expect(columns.map(list({ createdAt: 'desc' }).ariaSort)).toEqual([undefined, 'descending', undefined])
    route.query = { 'order[number]': 'asc' }
    const sort = list({ createdAt: 'desc' })
    expect(columns.map(sort.ariaSort)).toEqual(['ascending', undefined, undefined])
    expect(sort.description.value).toBe('sorted by Order, ascending')
  })

  test('a list counts as sorted only in an order that is not its own', () => {
    expect(list({ createdAt: 'desc' }).sorted.value).toBe(false)
    route.query = { 'order[createdAt]': 'desc' }
    expect(list({ createdAt: 'desc' }).sorted.value).toBe(false)
    route.query = { 'order[createdAt]': 'asc' }
    expect(list({ createdAt: 'desc' }).sorted.value).toBe(true)
    expect(list().sorted.value).toBe(true)
  })

  test('the phone menu offers each sortable column both ways, and Default order only when no column is the list\'s own order', () => {
    expect(list({ createdAt: 'desc' }).options.value.map(option => option.label)).toEqual(['Order, ascending', 'Order, descending', 'Placed, ascending', 'Placed, descending'])
    expect(list({ createdAt: 'desc' }).option.value).toBe('createdAt:desc')
    expect(list().options.value[0]).toEqual({ label: 'Default order', value: 'default' })
    expect(list().option.value).toBe('default')
  })

  test('the fields a collection can sort by are the order parameters its answer lists', () => {
    expect(sortableFields({ search: { mapping: [{ variable: 'isTemplate' }, { variable: 'order[createdAt]' }, { variable: 'order[route.path]' }] } })).toEqual(['createdAt', 'route.path'])
    expect(sortableFields({})).toEqual([])
  })

  test('a column whose field the API does not list cannot be sorted, as the API would ignore it', () => {
    const sort = list(undefined, ['createdAt'])
    expect(columns.map(sort.canSort)).toEqual([false, true, false])
    expect(sort.options.value.map(option => option.label)).toEqual(['Default order', 'Placed, ascending', 'Placed, descending'])
    route.query = { 'order[number]': 'asc' }
    expect(sort.ariaSort(columns[0]!)).toBeUndefined()
  })

  test('choosing in the phone menu sorts as the headers do', () => {
    const sort = list({ createdAt: 'desc' })
    sort.option.value = 'number:desc'
    expect(replace).toHaveBeenLastCalledWith({ query: { 'order[number]': 'desc' } })
    sort.option.value = 'createdAt:desc'
    expect(replace).toHaveBeenLastCalledWith({ query: {} })
    list().option.value = 'default'
    expect(replace).toHaveBeenLastCalledWith({ query: {} })
  })
})
