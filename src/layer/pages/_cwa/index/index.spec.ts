// @vitest-environment nuxt
import { describe, test, expect, vi, afterEach } from 'vitest'
import { computed, defineComponent, h } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useRouter } from '#app/composables/router'
import { useNuxtApp } from '#app/nuxt'
import CwaAdminParentPage from '../index.vue'
import DashboardPage from './index.vue'
import { axe } from '../../../../../test/utils/axe'
import * as cwaComposable from '#cwa/composables/cwa'
import IconLayouts from '#cwa/templates/components/core/assets/IconLayouts.vue'
import IconUsers from '#cwa/templates/components/core/assets/IconUsers.vue'
import IconComponents from '#cwa/templates/components/core/assets/IconComponents.vue'
import IconAccount from '#cwa/templates/components/core/assets/IconAccount.vue'
import IconSignOut from '#cwa/templates/components/core/assets/IconSignOut.vue'
import CogIcon from '#cwa/templates/components/ui/icon/CogIcon.vue'
import { contrastRatio, resolveKitColour } from '../../../../tailwind/kit-tokens'
import type { KitColour } from '../../../../tailwind/kit-tokens'
import { failingInk, shownColour, shownFill } from '../../../../../test/utils/kit-css'
import { adminShellRoles } from '#build/cwa-extension-menu'

const { mockNavigateTo, mockCwaAdminMiddleware, mockUseHead, mockHasPageDataTypes } = vi.hoisted(() => ({
  mockNavigateTo: vi.fn(),
  mockCwaAdminMiddleware: vi.fn(),
  mockUseHead: vi.fn(),
  mockHasPageDataTypes: vi.fn(),
}))

vi.mock('#cwa-layer/middleware/cwa-admin', () => ({ default: mockCwaAdminMiddleware }))
vi.mock('#cwa/admin/page-data-presence', () => ({ hasPageDataTypes: mockHasPageDataTypes }))
vi.mock('#build/cwa-extension-areas', () => ({
  extensionAreas: [
    { segment: 'ecommerce', label: 'E-commerce', description: 'Orders, products and payments', icon: '<svg data-testid="cart"></svg>', pages: [
      { path: 'orders', label: 'Orders', role: 'ROLE_SHOP_ORDERS' },
      { path: 'payments', label: 'Payments', role: 'ROLE_SHOP_PAYMENTS' },
    ] },
    { segment: 'reports', label: 'Reports', description: 'Sales reports', pages: [{ path: 'sales', label: 'Sales', role: 'ROLE_ADMIN' }] },
    { segment: 'badges', label: 'Badges', description: 'Trust badges for the footer', pages: [] },
  ],
}))

mockNuxtImport('navigateTo', () => mockNavigateTo)
mockNuxtImport('useHead', () => mockUseHead)

enableAutoUnmount(afterEach)

const NuxtLink = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object], required: true } },
  setup(props, { slots }) {
    return () => h('a', { href: typeof props.to === 'string' ? props.to : '#' }, slots.default?.())
  },
})

const CONTENT_ADMIN = ['ROLE_ADMIN', 'ROLE_CMS_ADMIN', 'ROLE_USER_ADMIN', 'ROLE_USER']

function stubCwa(roles: string[], navigationDisabled = false) {
  const signOut = vi.fn(async () => {})
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    navigationDisabled,
    auth: {
      hasRole: (role: string) => roles.includes(role),
      isAdmin: computed(() => roles.includes('ROLE_CMS_ADMIN')),
      signOut,
    },
  }) as never)
  return signOut
}

async function mountAs(roles: string[], { hasPageData = true, navigationDisabled = false } = {}) {
  mockHasPageDataTypes.mockImplementation(async () => hasPageData)
  const signOut = stubCwa(roles, navigationDisabled)
  const wrapper = mount(DashboardPage, { attachTo: document.body, global: { stubs: { NuxtLink } } })
  await flushPromises()
  return { wrapper, signOut }
}

type Dashboard = ReturnType<typeof mount>

function groups(wrapper: Dashboard) {
  return wrapper.findAll('h2').map(heading => heading.text())
}

function group(wrapper: Dashboard, name: string) {
  const heading = wrapper.findAll('h2').find(found => found.text() === name)
  if (!heading) {
    throw new Error(`No ${name} group`)
  }
  return wrapper.get(`ul[aria-labelledby="${heading.attributes('id')}"]`)
}

function rows(section: ReturnType<typeof group>) {
  return section.findAll('li').map((item) => {
    const link = item.findComponent({ name: 'NuxtLink' })
    return {
      label: item.find('a, button, [data-testid="dashboard-card-label"]').text(),
      to: link.exists() ? link.props('to') : undefined,
    }
  })
}

describe('/_cwa', () => {
  afterEach(async () => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
    await useRouter().replace('/')
    await flushPromises()
    await useNuxtApp().callHook('page:loading:end')
    await new Promise(resolve => requestAnimationFrame(resolve))
  })

  test('visiting /_cwa opens the Dashboard beneath the guarded /_cwa parent, so the parent\'s guard still runs', async () => {
    const router = useRouter()
    await router.push('/_cwa')
    expect(router.currentRoute.value.path).toBe('/_cwa')
    expect(router.currentRoute.value.matched).toHaveLength(2)
    expect(router.currentRoute.value.matched[0]!.meta.cwa).toEqual({ admin: true })
    expect(mockCwaAdminMiddleware).toHaveBeenCalledTimes(1)
    expect(mockCwaAdminMiddleware.mock.calls[0]![0].fullPath).toBe('/_cwa')
  })

  test('the Dashboard opens for everyone the admin header shows for, so a user with only an extension page\'s role is let in rather than sent home', () => {
    expect(useRouter().resolve('/_cwa').meta.cwaAdminRole).toEqual(adminShellRoles)
  })

  test('the Extensions page is gone: the Dashboard lists the extensions', () => {
    expect(useRouter().hasRoute('_cwa-extensions')).toBe(false)
  })

  test('runs the admin guard again on a move between two admin pages, so a page with a narrower role is never reached from one that allows more', async () => {
    const router = useRouter()
    await router.push('/_cwa/pages')
    mockCwaAdminMiddleware.mockClear()

    await router.push('/_cwa/routes')

    expect(mockCwaAdminMiddleware).toHaveBeenCalledTimes(1)
    expect(mockCwaAdminMiddleware.mock.calls[0]![0].fullPath).toBe('/_cwa/routes')
  })

  test('leaves who gets in to the cwa-admin guard, so a user the guard let in for an extension page\'s role is not sent home', async () => {
    mount(CwaAdminParentPage, { shallow: true })
    await flushPromises()
    expect(mockNavigateTo).not.toHaveBeenCalled()
  })
})

describe('the Dashboard', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  test('has one Dashboard heading and title, and a heading for each group', async () => {
    const { wrapper } = await mountAs(CONTENT_ADMIN)

    expect(wrapper.findAll('h1').map(heading => heading.text())).toEqual(['Dashboard'])
    expect(mockUseHead).toHaveBeenCalledWith({ title: 'Dashboard' })
    expect(groups(wrapper)).toEqual(['Areas', 'Extensions', 'Site', 'Account'])
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('adds no landmarks of its own, so the admin page\'s main is the one landmark around its content', async () => {
    const { wrapper } = await mountAs(CONTENT_ADMIN)

    expect(wrapper.findAll('section, [role="region"], main, nav, aside').length).toBe(0)
  })

  test('lists Pages, Data, Routes, Layouts and Users as areas and the extensions with pages in their own section, each with its link and description', async () => {
    const { wrapper } = await mountAs(CONTENT_ADMIN)

    expect(rows(group(wrapper, 'Areas'))).toEqual([
      { label: 'Pages', to: '/_cwa/pages' },
      { label: 'Data', to: '/_cwa/data' },
      { label: 'Routes', to: '/_cwa/routes' },
      { label: 'Layouts', to: '/_cwa/layouts' },
      { label: 'Users', to: '/_cwa/users' },
    ])
    expect(group(wrapper, 'Areas').text()).toContain('The shared layouts around your pages.')
    expect(rows(group(wrapper, 'Extensions'))).toEqual([{ label: 'Reports', to: { name: '_cwa-reports' } }])
    expect(group(wrapper, 'Extensions').text()).toContain('Sales reports')
  })

  test('ties each description to its link without putting it in the link\'s name, and makes the whole card the link\'s target', async () => {
    const { wrapper } = await mountAs(CONTENT_ADMIN)

    const row = group(wrapper, 'Areas').findAll('li').find(found => found.find('a').text() === 'Layouts')!
    const link = row.find('a')
    const description = row.find(`#${link.attributes('aria-describedby')}`)
    expect(description.text()).toBe('The shared layouts around your pages.')
    expect(link.element.contains(description.element)).toBe(false)
    expect(row.classes()).toContain('cwa:relative')
    expect(link.classes()).toContain('cwa:after:inset-0')
  })

  test('shows a built-in area with the header\'s icon, an extension with its own SVG, and one without an icon with a generic one, all hidden from assistive technology', async () => {
    const { wrapper } = await mountAs([...CONTENT_ADMIN, 'ROLE_SHOP_ORDERS'])

    const areaRows = [...group(wrapper, 'Areas').findAll('li'), ...group(wrapper, 'Extensions').findAll('li')]
    expect(areaRows.find(row => row.text().includes('Layouts'))!.findComponent(IconLayouts).exists()).toBe(true)
    expect(areaRows.find(row => row.text().includes('Users'))!.findComponent(IconUsers).exists()).toBe(true)
    const ecommerce = areaRows.find(row => row.text().includes('E-commerce'))!
    expect(ecommerce.find('[data-testid="cart"]').exists()).toBe(true)
    const reports = areaRows.find(row => row.text().includes('Reports'))!
    expect(reports.findComponent(IconComponents).exists()).toBe(true)
    for (const row of areaRows) {
      expect(row.find('[data-testid="dashboard-card-icon"]').attributes('aria-hidden')).toBe('true')
    }
  })

  test('leaves Data out until the API docs show page data types', async () => {
    let answer: (found: boolean) => void = () => {}
    mockHasPageDataTypes.mockImplementation(() => new Promise<boolean>((resolve) => {
      answer = resolve
    }))
    stubCwa(CONTENT_ADMIN)
    const wrapper = mount(DashboardPage, { attachTo: document.body, global: { stubs: { NuxtLink } } })
    await flushPromises()

    expect(rows(group(wrapper, 'Areas')).map(row => row.label)).not.toContain('Data')
    expect(mockHasPageDataTypes).toHaveBeenCalledTimes(1)

    answer(true)
    await flushPromises()
    expect(rows(group(wrapper, 'Areas')).map(row => row.label)).toContain('Data')
  })

  test('never shows Data when there are no page data types', async () => {
    const { wrapper } = await mountAs(CONTENT_ADMIN, { hasPageData: false })

    expect(rows(group(wrapper, 'Areas')).map(row => row.label)).not.toContain('Data')
  })

  test('an extension with no pages is not on the Dashboard, even for ROLE_ADMIN, since there is nothing to open', async () => {
    const { wrapper } = await mountAs(CONTENT_ADMIN)

    expect(wrapper.text()).not.toContain('Badges')
    expect(wrapper.text()).not.toContain('Trust badges for the footer')
  })

  test('every card has an icon, so every label starts at the same edge', async () => {
    const { wrapper } = await mountAs([...CONTENT_ADMIN, 'ROLE_SHOP_ORDERS'])

    const all = wrapper.findAll('li')
    expect(all.length).toBeGreaterThan(0)
    for (const row of all) {
      expect(row.find('[data-testid="dashboard-card-icon"] svg').exists()).toBe(true)
    }
    const iconOf = (label: string) => all.find(row => row.find('a, button').text() === label)!
    expect(iconOf('Site settings').findComponent(CogIcon).exists()).toBe(true)
    expect(iconOf('My profile').findComponent(IconAccount).exists()).toBe(true)
    expect(iconOf('Sign out').findComponent(IconSignOut).exists()).toBe(true)
  })

  test('every card has its own fill and another on hover, and its name, description and icon read on both, in both themes', async () => {
    const { wrapper } = await mountAs(CONTENT_ADMIN)

    const cards = wrapper.findAll('li')
    expect(cards.length).toBeGreaterThan(0)
    for (const card of cards) {
      const hovered = (kind: 'bg' | 'text') => card.classes().find(name => name.startsWith(`cwa:hover:${kind}-`))?.replace(`cwa:hover:${kind}-`, '')
      const rest = { fill: shownFill(card.element), text: shownColour(card.get('[data-testid="dashboard-card-icon"]').element), name: shownColour(card.get('a, button').element) }
      const hover = { fill: hovered('bg'), text: hovered('text'), name: rest.name }
      expect(hover.fill).not.toBe(rest.fill)
      expect(failingInk(card.element)).toEqual([])
      for (const { fill, text, name } of [rest, hover]) {
        for (const theme of ['dark', 'light'] as const) {
          for (const colour of [text, name]) {
            expect(contrastRatio(resolveKitColour(colour as KitColour, theme), resolveKitColour(fill as KitColour, theme))).toBeGreaterThanOrEqual(4.5)
          }
        }
      }
    }
  })

  test('a card draws its focus ring around the whole card, not the label', async () => {
    const { wrapper } = await mountAs(CONTENT_ADMIN)

    for (const control of wrapper.findAll('li a, li button')) {
      const classes = control.classes()
      expect(classes).not.toContain('cwa:focus-visible:outline-2')
      expect(classes).toEqual(expect.arrayContaining(['cwa:after:inset-0', 'cwa:focus-visible:after:outline-2', 'cwa:focus-visible:after:outline-offset-2', 'cwa:focus-visible:after:outline-accent-fg']))
    }
  })

  test('a user with only an extension page\'s role sees only that area and Account, and is not sent to Pages', async () => {
    const { wrapper } = await mountAs(['ROLE_SHOP_PAYMENTS', 'ROLE_USER'])

    expect(groups(wrapper)).toEqual(['Extensions', 'Account'])
    expect(rows(group(wrapper, 'Extensions'))).toEqual([{ label: 'E-commerce', to: { name: '_cwa-ecommerce' } }])
    expect(mockNavigateTo).not.toHaveBeenCalled()
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('Site links to Site settings for a content admin', async () => {
    const { wrapper } = await mountAs(CONTENT_ADMIN)

    expect(rows(group(wrapper, 'Site'))).toEqual([{ label: 'Site settings', to: { name: '_cwa-settings' } }])
    const link = group(wrapper, 'Site').get('a')
    expect(group(wrapper, 'Site').get(`#${link.attributes('aria-describedby')}`).text()).toBe('Site name, search engines, maintenance and cache.')
  })

  test('Account is for phones only, where admin pages have no menu: it links to My profile and signs out with a button', async () => {
    const { wrapper, signOut } = await mountAs(CONTENT_ADMIN)

    expect(rows(group(wrapper, 'Account'))).toEqual([
      { label: 'My profile', to: { name: '_cwa-account' } },
      { label: 'Sign out', to: undefined },
    ])
    const hidden = wrapper.findAll('h2').filter(heading => heading.element.parentElement!.classList.contains('cwa:sm:hidden'))
    expect(hidden.map(heading => heading.text())).toEqual(['Account'])
    const button = group(wrapper, 'Account').find('button')
    expect(button.text()).toBe('Sign out')
    expect(button.attributes('type')).toBe('button')
    await button.trigger('click')
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  test('signs out with edit mode still on, as when the browser\'s Back led here from a page being edited (#539)', async () => {
    const { wrapper, signOut } = await mountAs(CONTENT_ADMIN, { navigationDisabled: true })

    await group(wrapper, 'Account').find('button').trigger('click')
    expect(signOut).toHaveBeenCalledTimes(1)
  })
})
