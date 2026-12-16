// @vitest-environment nuxt
import { describe, expect, test, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import ErrorPage from './ErrorPage.vue'
import { drawsFocusRing } from '../../../../../test/utils/focus-ring'

vi.mock('#build/cwa-login-path', () => ({ loginPath: '/sign-in' }))

const mockRoute = reactive({ path: '/' })

mockNuxtImport('useRoute', () => () => mockRoute)
mockNuxtImport('useHead', () => () => {})
const { clearError, navigateTo } = vi.hoisted(() => ({ clearError: vi.fn(), navigateTo: vi.fn() }))
mockNuxtImport('clearError', () => clearError)
mockNuxtImport('navigateTo', () => navigateTo)

const roles = vi.hoisted(() => ({ list: [] as string[] }))
vi.mock('#cwa/composables/public/cwa', async () => {
  const { computed } = await import('vue')
  return {
    useCwa: () => ({ auth: { hasRole: (role: string) => roles.list.includes(role), isAdmin: computed(() => roles.list.includes('ROLE_CMS_ADMIN')) } }),
  }
})

function createWrapper(error: Record<string, unknown>, path = '/') {
  mockRoute.path = path
  return mount(ErrorPage, {
    props: { error: error as never },
    global: {
      stubs: {
        CwaLogo: true,
        BackgroundParticles: true,
        NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
        ClientOnly: { template: '<div><slot /></div>' },
        CwaLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
      },
    },
  })
}

const actions = (wrapper: ReturnType<typeof createWrapper>) => wrapper.find('[data-testid="error-actions"]')

describe('ErrorPage', () => {
  beforeEach(() => {
    roles.list = []
    mockRoute.path = '/'
  })

  test('a long unbroken address in the message wraps, so the page is never wider than the screen', () => {
    const address = `https://localhost/${'long'.repeat(100)}`
    const message = createWrapper({ statusCode: 500, message: address }, '/missing').findAll('p').find(p => p.text() === address)!
    expect(message.classes()).toContain('cwa:wrap-anywhere')
  })

  test('Go back home and Sign in draw a visible focus ring without hiding the outline for forced colours', () => {
    mockRoute.path = '/missing'
    const wrapper = createWrapper({ statusCode: 401 }, '/missing')
    const controls = actions(wrapper).findAll('button, a')
    expect(controls.map(control => control.text())).toEqual(['Go back home', 'Sign in'])
    for (const control of controls) {
      expect(drawsFocusRing([...control.element.classList])).toBe(true)
    }
  })

  test('Go back home leaves the error standing while it navigates, or edit mode refuses it on a page already blank', async () => {
    await actions(createWrapper({ statusCode: 404 }, '/missing')).find('button').trigger('click')
    expect(clearError).not.toHaveBeenCalled()
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith('/')
  })

  test('a 404 at the site root says there is no page yet and offers a way in', () => {
    const wrapper = createWrapper({ statusCode: 404 })

    expect(wrapper.text()).toContain('No page here yet')
    expect(actions(wrapper).find('a[href="/sign-in"]').exists()).toBe(true)
  })

  test('a 404 elsewhere does not offer a way in', () => {
    const wrapper = createWrapper({ statusCode: 404 }, '/typo')

    expect(wrapper.text()).toContain('This Page Doesn’t Exist')
    expect(actions(wrapper).find('a[href="/sign-in"]').exists()).toBe(false)
    expect(actions(wrapper).text()).toContain('Go back home')
  })

  test('the owner footer link is not what the sign in assertions are reading', () => {
    const wrapper = createWrapper({ statusCode: 404 }, '/typo')

    expect(wrapper.html()).toContain('/sign-in')
    expect(actions(wrapper).html()).not.toContain('/sign-in')
  })

  test('a 401 still offers a way in', () => {
    const wrapper = createWrapper({ statusCode: 401 }, '/private')

    expect(actions(wrapper).find('a[href="/sign-in"]').exists()).toBe(true)
  })

  test('an API that did not respond says so', () => {
    const wrapper = createWrapper({ statusCode: 504, data: { apiUnreachable: true } }, '/about')

    expect(wrapper.text()).toContain('isn’t responding yet')
  })

  test('a network failure arrives as a 500 and still says the API is not responding', () => {
    const wrapper = createWrapper({ statusCode: 500, message: '', data: { apiUnreachable: true } }, '/about')

    expect(wrapper.text()).toContain('isn’t responding yet')
    expect(wrapper.text()).not.toContain('Internal Server Error')
  })

  test('an unreachable API at the site root does not offer a way in, because signing in needs the API', () => {
    const wrapper = createWrapper({ statusCode: 500, data: { apiUnreachable: true } })

    expect(wrapper.text()).toContain('isn’t responding yet')
    expect(actions(wrapper).find('a[href="/sign-in"]').exists()).toBe(false)
  })

  test('a maintenance 503 is not reported as an API failure', () => {
    const wrapper = createWrapper({
      statusCode: 503,
      statusMessage: 'Website under maintenance',
      message: 'We will be back up and running as soon as possible',
    }, '/about')

    expect(wrapper.text()).not.toContain('isn’t responding yet')
    expect(wrapper.text()).toContain('We will be back up and running as soon as possible')
  })

  test('error data that arrives as a json string is understood', () => {
    const wrapper = createWrapper({ statusCode: 502, data: '{"apiUnreachable":true}' }, '/about')

    expect(wrapper.text()).toContain('isn’t responding yet')
  })
})

describe('ErrorPage owner link for the narrow admin roles (bundle #611)', () => {
  const ownerLink = (wrapper: ReturnType<typeof createWrapper>) => wrapper.findAll('a').find(link => link.text().startsWith('Go to admin'))

  test.each([
    ['a content admin', ['ROLE_CMS_ADMIN', 'ROLE_USER'], '/_cwa/layouts'],
    ['a super admin', ['ROLE_SUPER_ADMIN', 'ROLE_ADMIN', 'ROLE_USER_ADMIN', 'ROLE_CMS_ADMIN', 'ROLE_USER'], '/_cwa/layouts'],
    ['a user admin who cannot edit content', ['ROLE_USER_ADMIN', 'ROLE_USER'], '/_cwa/users'],
  ])('takes %s to the admin they can open', (_name, list, to) => {
    roles.list = list
    expect(ownerLink(createWrapper({ statusCode: 404 }, '/missing'))?.attributes('href')).toBe(to)
  })

  test('offers a signed-in user with neither role a sign in, not the admin', () => {
    roles.list = ['ROLE_USER']
    expect(ownerLink(createWrapper({ statusCode: 404 }, '/missing'))).toBeUndefined()
  })
})
