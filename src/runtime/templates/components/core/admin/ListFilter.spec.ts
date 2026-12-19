// @vitest-environment happy-dom
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import ListFilter from './ListFilter.vue'
import Select from '#cwa/templates/components/ui/Select.vue'
import { accountStatusChoice, roleLevelChoice, routeStatusChoice } from './list-choices'
import { nextTick } from 'vue'
import { shownFill } from '../../../../../../test/utils/kit-css'
import { axe } from '../../../../../../test/utils/axe'

// eslint-disable-next-line no-var
var mockRoute: { query: Record<string, any> }
const routerReplace = vi.fn()
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  mockRoute = reactive({ query: {} as Record<string, any> })
  const mod = await vi.importActual<typeof import('vue-router')>('vue-router')
  return { ...mod, useRoute: () => mockRoute, useRouter: () => ({ replace: routerReplace }) }
})

enableAutoUnmount(afterEach)

const columns = [{ label: 'Page', sort: 'reference' }, { label: 'Status' }]

function mountComponent(props: Record<string, unknown> = {}, slots: Record<string, string> = {}) {
  return mount(ListFilter, {
    props: { columns, searchLabel: 'Search pages', ...props },
    slots,
    attachTo: document.body,
  })
}

describe('ListFilter', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRoute.query = {}
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('typing a search value puts only the search parameter in the browser url', async () => {
    const wrapper = mountComponent()
    await wrapper.get('input[type="search"]').setValue('my search')
    vi.advanceTimersByTime(250)
    await flushPromises()
    expect(routerReplace).toHaveBeenCalledWith({ query: { search: 'my search' } })
  })

  test('a search value already in the url is shown in the input', async () => {
    mockRoute.query = { search: 'from the url' }
    const wrapper = mountComponent()
    await flushPromises()
    expect((wrapper.get('input[type="search"]').element as HTMLInputElement).value).toBe('from the url')
  })

  test('changing the sort keeps the search parameter in the browser url', async () => {
    mockRoute.query = { search: 'my search' }
    const wrapper = mountComponent()
    await flushPromises()
    wrapper.findComponent(Select).vm.$emit('update:modelValue', 'reference:asc')
    await flushPromises()
    vi.advanceTimersByTime(250)
    await flushPromises()
    expect(routerReplace).toHaveBeenCalledWith({ query: { 'search': 'my search', 'order[reference]': 'asc' } })
  })

  describe('the kit toolbar (#461)', () => {
    test('the search field is named by the list it searches', () => {
      expect(mountComponent().get('input[type="search"]').attributes('aria-label')).toBe('Search pages')
    })

    test('the sort menu is for phones only, which have no column headers to press, and is built from the sortable columns', async () => {
      mockRoute.query = { 'order[reference]': 'asc' }
      const select = mountComponent().findComponent(Select)

      expect(select.props()).toMatchObject({ label: 'Sort', modelValue: 'reference:asc' })
      expect(select.props('options').map((option: { label: string }) => option.label)).toEqual(['Default order', 'Page, ascending', 'Page, descending'])
      expect(select.classes()).toContain('cwa:md:hidden')
    })

    test('a list with nothing to sort by has no sort menu', () => {
      expect(mountComponent({ columns: [{ label: 'Page' }] }).findComponent(Select).exists()).toBe(false)
    })

    test('"+ Page" is named Create page and asks its page to add one', async () => {
      const wrapper = mountComponent({ createNoun: 'page' })
      const create = wrapper.get('[data-testid="list-create"]')
      expect(create.classes()).toEqual(expect.arrayContaining(['cwa:md:order-last', 'cwa:md:ms-auto']))

      expect(create.text()).toBe('Page')
      expect(create.attributes('aria-label')).toBe('Create page')
      await create.trigger('click')
      expect(wrapper.emitted('add')).toHaveLength(1)
    })

    test('a list with nothing to create has no create button', () => {
      expect(mountComponent().find('[data-testid="list-create"]').exists()).toBe(false)
    })

    test('shows the filters its page puts in', () => {
      expect(mountComponent({}, { filters: '<button type="button" class="filter-stub">Static</button>' }).find('.filter-stub').exists()).toBe(true)
    })

    test('the filter row wraps onto more lines on a narrow screen instead of scrolling sideways (#659)', () => {
      const wrapper = mountComponent({}, { filters: '<button type="button" class="filter-stub">Static</button>' })
      const row = wrapper.get('.filter-stub').element.parentElement!

      expect(row.classList).toContain('cwa:flex-wrap')
      expect([...row.classList].filter(name => /overflow-x|-mx-|scrollbar/.test(name))).toEqual([])
    })

    test('has no axe violations', async () => {
      vi.useRealTimers()
      mountComponent({ createNoun: 'page' })

      expect(await axe(document.body)).toHaveNoViolations()
    })
  })

  describe('single-choice filters', () => {
    const choices = [routeStatusChoice]
    const trigger = (wrapper: ReturnType<typeof mountComponent>) => wrapper.get('[data-testid="select-trigger"]')
    const clear = (wrapper: ReturnType<typeof mountComponent>) => wrapper.find('[data-testid="list-clear-choices"]')

    test('a dropdown shows for a filter the API lists, and not for one it does not', async () => {
      const wrapper = mountComponent({ columns: [{ label: 'User' }], choices: [accountStatusChoice, roleLevelChoice], parameters: ['search', 'roleLevel'] })
      expect(wrapper.findAllComponents(Select).map(select => select.props('label'))).toEqual(['Role'])
      expect(trigger(wrapper).text()).toBe('Any role')
      vi.useRealTimers()
      expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()

      await wrapper.setProps({ parameters: ['accountStatus', 'roleLevel'] })
      expect(wrapper.findAllComponents(Select).map(select => select.props('label'))).toEqual(['Status', 'Role'])
    })

    test('choosing a value puts it in the address and goes back to page 1, keeping the search and order; Any status takes it out', async () => {
      mockRoute.query = { 'search': 'shaker', 'page': '3', 'order[title]': 'asc' }
      const wrapper = mountComponent({ columns: [{ label: 'Page' }], choices })
      wrapper.getComponent(Select).vm.$emit('update:modelValue', 'scheduled')
      expect(routerReplace).toHaveBeenLastCalledWith({ query: { 'search': 'shaker', 'order[title]': 'asc', 'routeStatus': 'scheduled' } })

      mockRoute.query = { search: 'shaker', routeStatus: 'scheduled', page: '2' }
      wrapper.getComponent(Select).vm.$emit('update:modelValue', null)
      expect(routerReplace).toHaveBeenLastCalledWith({ query: { search: 'shaker' } })
    })

    test('a value in the address is shown in blue, and one the API does not know reads as any status', async () => {
      mockRoute.query = { routeStatus: 'not_live' }
      const wrapper = mountComponent({ columns: [{ label: 'Page' }], choices })
      expect(trigger(wrapper).text()).toBe('Not live')
      expect(shownFill(trigger(wrapper).element)).toBe('accent')

      for (const unknown of ['sleeping', ['live', 'ended'], '']) {
        mockRoute.query = { routeStatus: unknown }
        await nextTick()
        expect(trigger(wrapper).text()).toBe('Any status')
        expect(shownFill(trigger(wrapper).element)).toBe('field')
        expect(clear(wrapper).exists()).toBe(false)
      }
    })

    test('Clear filters shows only while something is filtered, and clears every filter but the search, order and page size', async () => {
      mockRoute.query = { search: 'shaker' }
      const wrapper = mountComponent({ columns: [{ label: 'Page' }], choices })
      expect(clear(wrapper).exists()).toBe(false)

      mockRoute.query = { 'search': 'shaker', 'routeStatus': 'live', 'isTemplate[]': ['false'], 'order[title]': 'asc', 'perPage': '50', 'page': '2' }
      await nextTick()
      await clear(wrapper).trigger('click')
      expect(routerReplace).toHaveBeenLastCalledWith({ query: { 'search': 'shaker', 'order[title]': 'asc', 'perPage': '50' } })
    })

    test('a list with no such filters never offers Clear filters', () => {
      mockRoute.query = { state: 'paid' }
      expect(clear(mountComponent()).exists()).toBe(false)
    })
  })
})
