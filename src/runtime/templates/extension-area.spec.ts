// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { defineComponent, h, onScopeDispose, ref } from 'vue'
import ExtensionArea from './extension-area.vue'
import { axe } from '../../../test/utils/axe'

const mocks = vi.hoisted(() => ({ route: null as any, push: vi.fn(), roles: [] as string[], load: vi.fn(), warn: vi.fn() }))

vi.mock('vue-router', async (importOriginal) => {
  const { reactive } = await import('vue')
  mocks.route = reactive({ name: '', matched: [] as { name: string }[] })
  const mod = await importOriginal<typeof import('vue-router')>()
  return { ...mod, useRoute: () => mocks.route, useRouter: () => ({ push: mocks.push }) }
})
vi.mock('#cwa/composables/cwa', () => ({
  useCwa: () => ({ auth: { hasRole: (role: string) => mocks.roles.includes(role) } }),
}))
vi.mock('#app/nuxt', () => ({ useNuxtApp: () => ({ runWithContext: (run: () => unknown) => run() }) }))
vi.mock('consola', () => ({ consola: { warn: mocks.warn } }))
vi.mock('#build/cwa-extension-areas', () => ({
  extensionCounts: { books: () => mocks.load() },
  extensionAreas: [{
    segment: 'books',
    label: 'Books',
    pages: [
      { path: 'website', label: 'Website', role: 'ROLE_ADMIN', group: 'Sales' },
      { path: 'costs', label: 'Costs', role: 'ROLE_COSTS', group: 'Costs' },
      { path: 'reports', label: 'Reports', role: 'ROLE_ADMIN' },
      { path: 'invoices', label: 'Invoices', role: 'ROLE_INVOICES', group: 'Sales' },
      { path: 'bills', label: 'Bills', role: 'ROLE_ADMIN', group: 'Costs' },
    ],
  }, {
    segment: 'ecommerce',
    label: 'E-commerce',
    pages: [
      { path: 'orders', label: 'Orders', role: 'ROLE_ADMIN' },
      { path: 'products', label: 'Products', role: 'ROLE_SHOP_PRODUCTS' },
      { path: 'payments', label: 'Payments', role: 'ROLE_ADMIN' },
    ],
  }],
}))

const LinkStub = defineComponent({
  props: { to: { type: Object, required: true } },
  setup(props, { slots }) {
    return () => h('a', { 'href': `#${props.to.name}`, 'data-to': props.to.name }, slots.default?.())
  },
})

function at(...names: string[]) {
  mocks.route.name = names.at(-1)
  mocks.route.matched = [{ name: undefined }, ...names.map(name => ({ name }))]
}

let mounted: VueWrapper | undefined

function mountArea() {
  mounted?.unmount()
  return mounted = mount(ExtensionArea, {
    attachTo: document.body,
    global: { stubs: { NuxtLink: LinkStub, NuxtPage: { template: '<p>page</p>' } } },
  })
}

function tabs() {
  return [...document.querySelectorAll<HTMLElement>('[role="tab"]')]
}

const originalMatchMedia = window.matchMedia

function links() {
  return [...document.querySelectorAll<HTMLElement>('[data-testid="side-nav-link"]')]
}

const text = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim()

const everyBooksRole = ['ROLE_ADMIN', 'ROLE_COSTS', 'ROLE_INVOICES']

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  document.body.innerHTML = ''
  mocks.push.mockReset()
  mocks.roles = []
  mocks.load.mockReset()
  mocks.warn.mockReset()
  window.matchMedia = originalMatchMedia
})

describe('an extension area', () => {
  test('has the extension\'s label as its heading, and a tab for each page the user can open, in declared order', async () => {
    mocks.roles = ['ROLE_ADMIN']
    at('_cwa-ecommerce', '_cwa-ecommerce-orders')
    const wrapper = mountArea()

    expect(wrapper.get('h1').text()).toBe('E-commerce')
    expect(wrapper.get('[role="tablist"]').attributes('aria-label')).toBe('E-commerce')
    expect(tabs().map(tab => tab.textContent?.trim())).toEqual(['Orders', 'Payments'])
    expect(tabs().map(tab => tab.dataset.to)).toEqual(['_cwa-ecommerce-orders', '_cwa-ecommerce-payments'])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('lists every page for a user with every role', () => {
    mocks.roles = ['ROLE_ADMIN', 'ROLE_SHOP_PRODUCTS']
    at('_cwa-ecommerce', '_cwa-ecommerce-orders')
    mountArea()

    expect(tabs().map(tab => tab.textContent?.trim())).toEqual(['Orders', 'Products', 'Payments'])
  })

  test('selects the current page\'s tab, also while its item dialog is open, and labels the page panel by it', async () => {
    mocks.roles = ['ROLE_ADMIN', 'ROLE_SHOP_PRODUCTS']
    at('_cwa-ecommerce', '_cwa-ecommerce-payments')
    const wrapper = mountArea()

    expect(tabs().map(tab => tab.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true'])
    expect(tabs().map(tab => tab.getAttribute('tabindex'))).toEqual(['-1', '-1', '0'])
    expect(wrapper.get('[role="tabpanel"]').attributes('aria-labelledby')).toBe(tabs()[2]!.id)

    at('_cwa-ecommerce', '_cwa-ecommerce-orders', '_cwa-ecommerce-orders-iri')
    await flushPromises()
    expect(tabs().map(tab => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false'])
  })

  test('the arrow keys, Home and End move to another tab, opening its page and focusing it, wrapping at the ends', async () => {
    mocks.roles = ['ROLE_ADMIN', 'ROLE_SHOP_PRODUCTS']
    at('_cwa-ecommerce', '_cwa-ecommerce-orders')
    mountArea()

    tabs()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await flushPromises()
    expect(mocks.push).toHaveBeenLastCalledWith({ name: '_cwa-ecommerce-products' })
    expect(document.activeElement).toBe(tabs()[1])

    tabs()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    await flushPromises()
    expect(mocks.push).toHaveBeenLastCalledWith({ name: '_cwa-ecommerce-payments' })
    expect(document.activeElement).toBe(tabs()[2])

    tabs()[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    await flushPromises()
    expect(mocks.push).toHaveBeenLastCalledWith({ name: '_cwa-ecommerce-orders' })

    mocks.push.mockClear()
    tabs()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    await flushPromises()
    expect(mocks.push).not.toHaveBeenCalled()
  })
})

describe('an extension area whose pages are grouped', () => {
  test('lists each group, and a page with none, down the left in the order each first appears, linked to its first page, with the open group\'s pages as tabs', async () => {
    mocks.roles = everyBooksRole
    at('_cwa-books', '_cwa-books-invoices')
    const wrapper = mountArea()

    expect(links().map(link => [text(link), link.dataset.to])).toEqual([['Sales', '_cwa-books-website'], ['Costs', '_cwa-books-costs'], ['Reports', '_cwa-books-reports']])
    expect(links().map(link => link.getAttribute('aria-current'))).toEqual(['true', null, null])
    expect(tabs().map(tab => [text(tab), tab.dataset.to, tab.getAttribute('aria-selected')])).toEqual([['Website', '_cwa-books-website', 'false'], ['Invoices', '_cwa-books-invoices', 'true']])
    expect(wrapper.get('[role="tablist"]').attributes('aria-label')).toBe('Sales')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an open item keeps its group and tab marked', async () => {
    mocks.roles = everyBooksRole
    at('_cwa-books', '_cwa-books-bills', '_cwa-books-bills-iri')
    mountArea()

    expect(links().map(link => link.getAttribute('aria-current'))).toEqual([null, 'true', null])
    expect(tabs().map(tab => tab.getAttribute('aria-selected'))).toEqual(['false', 'true'])
  })

  test('a section with one page has no tab row and no tab panel role', async () => {
    mocks.roles = everyBooksRole
    at('_cwa-books', '_cwa-books-reports')
    const wrapper = mountArea()

    expect(tabs()).toHaveLength(0)
    expect(wrapper.find('[role="tablist"], [role="tabpanel"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('page')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('only pages the user can open count: a group links to its first such page, one left with a single page has no tabs, and an empty one is gone', async () => {
    mocks.roles = ['ROLE_ADMIN']
    at('_cwa-books', '_cwa-books-bills')
    mountArea()
    expect(links().map(link => [text(link), link.dataset.to])).toEqual([['Sales', '_cwa-books-website'], ['Reports', '_cwa-books-reports'], ['Costs', '_cwa-books-bills']])
    expect(tabs()).toHaveLength(0)

    mocks.roles = ['ROLE_INVOICES', 'ROLE_COSTS']
    at('_cwa-books', '_cwa-books-invoices')
    mountArea()
    expect(links().map(text)).toEqual(['Costs', 'Sales'])
  })

  test('with only one section left there is no menu', () => {
    mocks.roles = ['ROLE_COSTS']
    at('_cwa-books', '_cwa-books-costs')
    const wrapper = mountArea()

    expect(links()).toHaveLength(0)
    expect(wrapper.find('[data-testid="side-nav-picker"]').exists()).toBe(false)
  })

  test('an area with no groups has tabs alone and no menu', () => {
    mocks.roles = ['ROLE_ADMIN']
    at('_cwa-ecommerce', '_cwa-ecommerce-orders')
    const wrapper = mountArea()

    expect(links()).toHaveLength(0)
    expect(wrapper.find('[data-testid="side-nav-picker"]').exists()).toBe(false)
    expect(tabs()).toHaveLength(2)
  })

  test('on a phone the section picker names the open section and opens a sheet of them all, the open one marked, and choosing one goes to it', async () => {
    mocks.load.mockResolvedValue({ default: () => ({ website: 2, invoices: 3 }) })
    window.matchMedia = vi.fn(() => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList)
    mocks.roles = everyBooksRole
    at('_cwa-books', '_cwa-books-costs')
    const wrapper = mountArea()
    const picker = wrapper.get('[data-testid="side-nav-picker"]')
    expect(text(picker.element)).toBe('Section: Costs')

    await picker.trigger('click')
    await flushPromises()
    const choices = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    expect(choices.map(text)).toEqual(['Sales 5', 'Costs', 'Reports'])
    expect(choices.map(choice => choice.getAttribute('aria-current'))).toEqual([null, 'true', null])
    choices[2]!.click()
    await flushPromises()
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith({ name: '_cwa-books-reports' })
  })
})

describe('the counts of an extension\'s pages', () => {
  test('show on a tab and, added up, on its group and in the picker, read with the name, and follow the extension\'s ref, with nothing for 0 or no count', async () => {
    const counts = ref<Record<string, number | undefined>>({ website: 2, invoices: 3, reports: 0 })
    mocks.load.mockResolvedValue({ default: () => counts })
    mocks.roles = everyBooksRole
    at('_cwa-books', '_cwa-books-website')
    const wrapper = mountArea()
    expect(links().map(text)).toEqual(['Sales', 'Costs', 'Reports'])
    await flushPromises()

    expect(links().map(text)).toEqual(['Sales 5', 'Costs', 'Reports'])
    expect(tabs().map(text)).toEqual(['Website 2', 'Invoices 3'])
    expect(text(wrapper.get('[data-testid="side-nav-picker"]').element)).toBe('Section: Sales 5')

    counts.value = { website: 0, invoices: 4, costs: 12 }
    await flushPromises()
    expect(links().map(text)).toEqual(['Sales 4', 'Costs 12', 'Reports'])
    expect(tabs().map(text)).toEqual(['Website', 'Invoices 4'])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('leave out a page the user cannot open', async () => {
    mocks.load.mockResolvedValue({ default: () => () => ({ website: 2, invoices: 3 }) })
    mocks.roles = ['ROLE_ADMIN']
    at('_cwa-books', '_cwa-books-website')
    mountArea()
    await flushPromises()

    expect(links().map(text)).toEqual(['Sales 2', 'Reports', 'Costs'])
  })

  test.each([
    ['cannot be loaded', () => Promise.reject(new Error('gone'))],
    ['throws', () => Promise.resolve({ default: () => {
      throw new Error('broken')
    } })],
  ])('a counts file that %s leaves the menu working with no counts, and warns', async (_name, load) => {
    mocks.load.mockImplementation(load)
    mocks.roles = everyBooksRole
    at('_cwa-books', '_cwa-books-website')
    mountArea()
    await flushPromises()

    expect(links().map(text)).toEqual(['Sales', 'Costs', 'Reports'])
    expect(mocks.warn).toHaveBeenCalledOnce()
  })

  test('stop when the area is left, and never start if it is left while they load', async () => {
    const stopped = vi.fn()
    const start = vi.fn(() => {
      onScopeDispose(stopped)
      return { website: 1 }
    })
    mocks.load.mockResolvedValue({ default: start })
    mocks.roles = everyBooksRole
    at('_cwa-books', '_cwa-books-website')
    const wrapper = mountArea()
    await flushPromises()
    expect(stopped).not.toHaveBeenCalled()
    wrapper.unmount()
    mounted = undefined
    expect(stopped).toHaveBeenCalledOnce()

    mountArea().unmount()
    mounted = undefined
    await flushPromises()
    expect(mocks.load).toHaveBeenCalledTimes(2)
    expect(start).toHaveBeenCalledOnce()
  })
})
