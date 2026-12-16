// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, routerKey } from 'vue-router'
import AccountPage from './account.vue'
import { axe } from '../../../../../test/utils/axe'
import { useRouter } from '#app/composables/router'
import * as cwaComposable from '#cwa/composables/public/cwa'
import Select from '#cwa/templates/components/ui/Select.vue'
import Toggle from '#cwa/templates/components/ui/Toggle.vue'
import PersonalDataDownload from '#cwa/templates/components/core/admin/PersonalDataDownload.vue'
import AccountErasure from '#cwa/templates/components/core/admin/AccountErasure.vue'
import { CwaServices } from '#cwa/cwa-services'

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }))

vi.mock('#cwa/composables/public/cwa-toast', () => ({
  useCwaToast: () => ({ show: showToast, dismiss: vi.fn() }),
}))

vi.mock('#build/cwa-extension-areas', () => ({ extensionAreas: [] }))
vi.mock('#build/cwa-admin-options', () => ({ topBarDefault: undefined }))

afterEach(() => {
  document.body.innerHTML = ''
})

enableAutoUnmount(afterEach)

const ME = '/_/users/me-uuid'
const me = {
  '@id': ME,
  '@type': 'User',
  'username': 'editor',
  'emailAddress': 'editor@example.com',
  'emailAddressVerified': true,
  'roles': ['ROLE_ADMIN', 'ROLE_USER'],
}

const rejected = 'You have not entered your current password correctly. Please try again.'

async function setup(user: Record<string, any> = me, opts: { loadFails?: boolean, hash?: string, fetched?: (path: string) => Promise<any> } = {}) {
  const errors: any[] = []
  const fetch = vi.fn(async (path: string, _options?: unknown) => path === '/_/password_policy' ? { minLength: 12, maxLength: 4096, notCompromised: true } : { ...user })
  if (opts.loadFails) {
    fetch.mockRejectedValueOnce(new Error('offline'))
  }
  const updateResource = vi.fn(async (event: any) => {
    const resource = { ...user, ...event.data }
    event.onRequest?.(event.endpoint, Promise.resolve({ resource }))
    return resource
  })
  const resendVerifyNewEmail = vi.fn(async () => ({}))
  const refreshUser = vi.fn(async () => ({ ...user }))
  // @ts-expect-error partial mock
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    services: new CwaServices(),
    cwaFetch: { fetch: opts.fetched ?? fetch },
    auth: { user: { ...user }, hasRole: (role: string) => user.roles.includes(role), resendVerifyNewEmail, resendVerifyEmail: vi.fn(), refreshUser },
    resourcesManager: { updateResource, removeError: vi.fn(), get errors() { return errors } },
  }))
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:any(.*)', component: { render: () => null } }] })
  await router.push(`/_cwa/account${opts.hash ?? ''}`)
  const wrapper = mount(AccountPage, { attachTo: document.body, global: { provide: { [routerKey as symbol]: router } } })
  await flushPromises()

  function refuseOldPassword() {
    updateResource.mockImplementationOnce(async (event: any) => {
      const violations = [{ propertyPath: 'oldPassword', message: rejected }]
      errors.push({ timestamp: 3, event })
      event.onRequest?.(event.endpoint, Promise.resolve({ error: Object.assign(new Error('422'), { statusCode: 422, data: { violations } }) }))
      return undefined
    })
  }

  return { wrapper, router, fetch, updateResource, resendVerifyNewEmail, refreshUser, refuseOldPassword }
}

function fieldByLabel(label: string) {
  const labelEl = [...document.querySelectorAll('label')].find(element => element.textContent?.trim() === label)
  return labelEl ? document.getElementById(labelEl.getAttribute('for')!) as HTMLInputElement | null : null
}

async function type(label: string, value: string) {
  const input = fieldByLabel(label)!
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flushPromises()
}

function errorOf(label: string) {
  const described = fieldByLabel(label)!.getAttribute('aria-describedby')?.split(' ') ?? []
  return described.map(id => document.getElementById(id)).find(element => element?.dataset.testid === 'field-error')?.textContent?.trim()
}

async function click(selector: string) {
  document.querySelector<HTMLElement>(selector)!.click()
  await flushPromises()
}

describe('the profile page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('renders for a user with only ROLE_ADMIN, from /me', async () => {
    const { fetch } = await setup({ ...me, roles: ['ROLE_ADMIN'] })

    expect(fetch).toHaveBeenCalledWith('/me')
    expect(document.querySelector('h1')?.textContent?.trim()).toBe('My profile')
    expect([...document.querySelectorAll('h2')].map(heading => heading.textContent?.trim())).toEqual(['Email', 'Password', 'Sign out everywhere', 'Your data', 'Delete my account'])
    expect(document.body.textContent).toContain('Your email is editor@example.com.')
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('Account settings has Download my data, which comes back to that tab after a sign-in again (#613)', async () => {
    const { wrapper } = await setup({ ...me, adminPreferences: { topBar: [] } })
    const download = wrapper.getComponent(PersonalDataDownload)
    expect(download.props()).toEqual({ user: undefined, disabledReason: undefined, hash: '#account' })
    expect(download.text()).toContain('Download my data')
  })

  test('Account settings ends with Delete my account, after Your data, coming back to that tab after a sign-in again (#620)', async () => {
    const { wrapper } = await setup({ ...me, adminPreferences: { topBar: [] } })
    const erasure = wrapper.getComponent(AccountErasure)
    expect(erasure.props()).toEqual({ user: undefined, disabledReason: undefined, hash: '#account' })
    const panel = document.querySelector<HTMLElement>('[role="tabpanel"][id$="-account-panel"]')!
    expect(panel.lastElementChild).toBe(erasure.element)
    expect(erasure.element.previousElementSibling).toBe(wrapper.getComponent(PersonalDataDownload).element)
    expect(erasure.get('[data-testid="account-erasure-button"]').text()).toBe('Delete my account')
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test.each([
    ['says you may delete it', true],
    ['does not say', undefined],
  ])('Delete my account shows when /me %s, and a 404 is explained if the site has turned it off (#620)', async (_name, canDeleteSelf) => {
    const { wrapper } = await setup({ ...me, ...(canDeleteSelf === undefined ? {} : { canDeleteSelf }) })
    expect(wrapper.findComponent(AccountErasure).exists()).toBe(true)
  })

  test('Delete my account is left out when /me says the site has turned it off, and Your data ends the page (#620)', async () => {
    const { wrapper } = await setup({ ...me, canDeleteSelf: false })
    expect(wrapper.findComponent(AccountErasure).exists()).toBe(false)
    expect([...document.querySelectorAll('h2')].map(heading => heading.textContent?.trim())).toEqual(['Email', 'Password', 'Sign out everywhere', 'Your data'])
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('never shows username, role or enabled controls', async () => {
    const { wrapper } = await setup({ ...me, roles: ['ROLE_ADMIN', 'ROLE_SUPER_ADMIN', 'ROLE_USER_ADMIN'] })

    const labels = [...document.querySelectorAll('label')].map(label => label.textContent?.trim())
    expect(labels).toEqual(['New email', 'Current password', 'New password', 'Repeat new password'])
    expect(wrapper.findComponent(Select).exists()).toBe(false)
    expect(wrapper.findComponent(Toggle).exists()).toBe(false)
    expect(document.querySelector('[role="switch"], select, [role="combobox"]')).toBeNull()
  })

  test('a failed load offers Try again, which reads /me again', async () => {
    const { fetch } = await setup(me, { loadFails: true })
    expect(document.querySelector('[data-testid="account-load-error"]')).not.toBeNull()
    expect(fieldByLabel('New email')).toBeNull()

    await click('[data-testid="account-retry"]')
    expect(fetch.mock.calls.filter(([path]) => path === '/me')).toHaveLength(2)
    expect(document.querySelector('[data-testid="account-load-error"]')).toBeNull()
    expect(fieldByLabel('New email')).not.toBeNull()
  })

  test('someone who signs in only with linked accounts changes the email with no password field, once they have signed in again (#658)', async () => {
    sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
    const { updateResource } = await setup({ ...me, ssoOnly: true })
    await type('New email', 'next@example.com')
    expect(fieldByLabel('Your current password')).toBeNull()
    await click('[data-testid="account-change-email"]')
    expect(updateResource.mock.calls[0]![0]).toMatchObject({ endpoint: ME, data: { newEmailAddress: 'next@example.com' } })
    expect(updateResource.mock.calls[0]![0].data).not.toHaveProperty('oldPassword')
    sessionStorage.clear()
  })

  test('someone who signs in only with linked accounts sets a password with no current password field, once they have signed in again (#658)', async () => {
    sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
    const { updateResource } = await setup({ ...me, ssoOnly: true })
    expect(fieldByLabel('Current password')).toBeNull()
    await type('New password', 'a-new-password')
    await type('Repeat new password', 'a-new-password')
    await click('[data-testid="account-change-password"]')
    expect(updateResource.mock.calls[0]![0].data).toEqual({ plainPassword: 'a-new-password' })
    sessionStorage.clear()
  })

  test('coming back from signing in again to change the email puts back the address typed before leaving (#658)', async () => {
    sessionStorage.setItem('cwa_sso_reauthenticating', JSON.stringify({ provider: 'Google', button: 'Change email', hash: '#account', keep: 'next@example.com' }))
    await setup({ ...me, ssoOnly: true }, { hash: '?sso_reauthenticated=google' })
    expect(fieldByLabel('New email')!.value).toBe('next@example.com')
    sessionStorage.clear()
  })

  test('changing the email asks for the current password and shows the pending change, with resend and cancel', async () => {
    const { updateResource, resendVerifyNewEmail } = await setup()

    expect(fieldByLabel('Your current password')).toBeNull()
    await type('New email', 'next@example.com')
    await type('Your current password', 'secret')
    await click('[data-testid="account-change-email"]')

    expect(updateResource).toHaveBeenCalledTimes(1)
    expect(updateResource.mock.calls[0]![0]).toMatchObject({ endpoint: ME, data: { newEmailAddress: 'next@example.com', oldPassword: 'secret' } })
    expect(document.querySelector('[data-testid="account-pending-email"]')?.textContent).toContain('Waiting for next@example.com to be confirmed')

    await click('[data-resend-email]')
    expect(resendVerifyNewEmail).toHaveBeenCalledWith('editor')

    updateResource.mockImplementationOnce(async (event: any) => {
      const resource = { ...me }
      event.onRequest?.(event.endpoint, Promise.resolve({ resource }))
      return resource
    })
    await click('[data-cancel-email-change]')
    expect(updateResource).toHaveBeenCalledTimes(2)
    expect(updateResource.mock.calls[1]![0].data).toStrictEqual({ newEmailAddress: null })
    expect(document.querySelector('[data-testid="account-pending-email"]')).toBeNull()
  })

  test('a rejected current password shows on its field until it is changed', async () => {
    const { updateResource, refuseOldPassword } = await setup()
    refuseOldPassword()

    await type('Current password', 'wrong')
    await type('New password', 'next-secret')
    await type('Repeat new password', 'next-secret')
    await click('[data-testid="account-change-password"]')

    expect(updateResource).toHaveBeenCalledTimes(1)
    expect(updateResource.mock.calls[0]![0].data).toStrictEqual({ oldPassword: 'wrong', plainPassword: 'next-secret' })
    expect(errorOf('Current password')).toBe(rejected)
    expect(showToast).not.toHaveBeenCalled()

    await type('Current password', 'wrong!')
    expect(errorOf('Current password')).toBeUndefined()
  })

  test('only the new password lists the password rules, ticked off as it is typed (#616)', async () => {
    const { fetch } = await setup()
    await vi.waitFor(() => expect(document.querySelector('[data-testid="password-rules"]')).not.toBeNull())
    const rules = document.querySelectorAll<HTMLElement>('[data-testid="password-rules"]')

    expect(fetch).toHaveBeenCalledWith('/_/password_policy')
    expect(rules).toHaveLength(1)
    expect(fieldByLabel('New password')!.getAttribute('aria-describedby')?.split(' ')).toContain(rules[0]!.parentElement!.id)
    expect(rules[0]!.querySelector('[data-rule="min-length"]')!.getAttribute('data-met')).toBe('false')

    await type('New password', 'a'.repeat(12))
    expect(rules[0]!.querySelector('[data-rule="min-length"]')!.getAttribute('data-met')).toBe('true')
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('a new password found in a data breach says so on the new password (#616)', async () => {
    const { updateResource } = await setup()
    updateResource.mockImplementationOnce(async (event: any) => {
      const violations = [{ propertyPath: 'plainPassword', code: 'd9bcdbfe-a9d6-4bfa-a8ff-da5fd93e0f6d', message: 'This password has been leaked in a data breach, it must not be used. Please use another password.' }]
      event.onRequest?.(event.endpoint, Promise.resolve({ error: Object.assign(new Error('422'), { statusCode: 422, data: { violations } }) }))
      return undefined
    })

    await type('Current password', 'secret')
    await type('New password', 'correct horse battery staple')
    await type('Repeat new password', 'correct horse battery staple')
    await click('[data-testid="account-change-password"]')

    expect(errorOf('New password')).toBe('This password has appeared in a data breach. Choose a different one.')
    expect(showToast).not.toHaveBeenCalled()
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('a changed password says so and empties the fields', async () => {
    await setup()

    await type('Current password', 'secret')
    await type('New password', 'next-secret')
    await type('Repeat new password', 'next-secret')
    await click('[data-testid="account-change-password"]')

    expect(document.querySelector('[data-password-saved]')?.textContent?.trim()).toBe('Your password has been changed.')
    expect(fieldByLabel('New password')!.value).toBe('')
  })

  describe('the assistants', () => {
    const editor = { ...me, roles: ['ROLE_CMS_ADMIN', 'ROLE_USER'] }
    const tabNames = () => [...document.querySelectorAll('[role="tab"]')].map(tab => tab.textContent?.trim())

    async function withAssistants(user: Record<string, any>, answer: () => unknown, hash = '') {
      const fetched = vi.fn(async (path: string) => path === '/me' ? { ...user } : answer())
      const result = await setup(user, { hash, fetched })
      return { ...result, fetched }
    }

    test('have a tab for a content admin whose API has them, which its hash opens', async () => {
      await withAssistants(editor, () => ({ endpoint: 'https://site.example/_api/mcp', csrfToken: 't', connections: [], allowedHosts: [] }), '#assistants')
      expect(tabNames()).toEqual(['Account settings', 'Assistants'])
      expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe('Assistants')
      expect(document.querySelector('[data-testid="assistant-endpoint"]')?.textContent).toBe('https://site.example/_api/mcp')
      expect(await axe(document.body.innerHTML)).toHaveNoViolations()
    })

    test.each([403, 404])('have no tab when the API answers %s, and their hash shows the account', async (statusCode) => {
      const { fetched } = await withAssistants(editor, () => Promise.reject(Object.assign(new Error('no'), { statusCode })), '#assistants')
      expect(fetched).toHaveBeenCalledWith('/_/assistant_connections', expect.anything())
      expect(tabNames()).toEqual([])
      expect((document.querySelector('[data-testid="account-email-form"]')!.closest('[id$="-account-panel"]') as HTMLElement).style.display).toBe('')
    })

    test('are never asked for without ROLE_CMS_ADMIN', async () => {
      const { fetched } = await withAssistants(me, () => ({}))
      expect(fetched.mock.calls.map(([path]) => path).filter(path => !['/2fa', '/sso/providers', '/_/password_policy'].includes(path))).toEqual(['/me'])
    })
  })

  describe('the sign-in security (#657)', () => {
    const tabNames = () => [...document.querySelectorAll('[role="tab"]')].map(tab => tab.textContent?.trim())
    const status = { enabled: true, methods: ['totp', 'recovery'], required: false, recoveryCodesRemaining: 8, passkeysAvailable: false, passkeys: [], trustedDeviceDays: 30 }

    async function withTwoFactor(answer: () => unknown, hash = '') {
      const fetched = vi.fn(async (path: string, _options?: unknown) => path === '/2fa' ? answer() : { ...me })
      return { ...(await setup(me, { hash, fetched })), fetched }
    }

    test('has a tab when the API reports two-factor sign-in, which its hash opens', async () => {
      const { fetched } = await withTwoFactor(() => status, '#security')
      expect(fetched).toHaveBeenCalledWith('/2fa', expect.objectContaining({ cache: 'no-store' }))
      expect(tabNames()).toEqual(['Account settings', 'Sign-in security'])
      expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe('Sign-in security')
      expect(document.querySelector('[data-testid="two-factor-state"]')?.textContent).toContain('On')
      expect(await axe(document.body.innerHTML)).toHaveNoViolations()
    })

    test.each([
      ['a 404, from a bundle without it', () => Promise.reject(Object.assign(new Error('no'), { statusCode: 404 }))],
      ['an answer that is not the status', () => ({ '@id': '/_/users/1' })],
    ])('has no tab after %s, and its hash shows the account', async (_, answer) => {
      await withTwoFactor(answer, '#security')
      expect(tabNames()).toEqual([])
      expect((document.querySelector('[data-testid="account-email-form"]')!.closest('[id$="-account-panel"]') as HTMLElement).style.display).toBe('')
    })

    test('has a tab for linked accounts alone when the site offers a sign-in provider, even with no two-factor sign-in (#658)', async () => {
      const providers = [{ id: 'google', name: 'Google', preset: 'google', startUrl: 'https://api.example.com/sso/google/start' }]
      const fetched = vi.fn(async (path: string, _options?: unknown) => ({
        '/2fa': () => Promise.reject(Object.assign(new Error('no'), { statusCode: 404 })),
        '/sso/providers': () => ({ providers }),
        '/sso/identities': () => ({ identities: [] }),
      } as Record<string, () => unknown>)[path]?.() ?? { ...me })
      await setup(me, { hash: '#security', fetched })
      await flushPromises()
      expect(tabNames()).toEqual(['Account settings', 'Sign-in security'])
      expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe('Sign-in security')
      expect(document.querySelector('[data-testid="two-factor-state"]')).toBeNull()
      expect(document.querySelector('[data-testid="two-factor-load-error"]')).toBeNull()
      expect(document.querySelector('[data-testid="linked-accounts"]')?.textContent).toContain('Not linked')
      expect(await axe(document.body.innerHTML)).toHaveNoViolations()
    })
  })

  describe('the quick links', () => {
    const headings = () => [...document.querySelectorAll('h2')].map(heading => heading.textContent?.trim())
    const shown = (element: Element) => !element.closest('[style*="display: none"]')
    const switchOf = (label: string) => [...document.querySelectorAll('[data-testid="top-bar-choice"]')].find(row => row.querySelector('label')?.textContent?.trim() === label)!.querySelector<HTMLElement>('[role="switch"]')!

    test('is left out while the API does not store admin preferences, which /me shows by having no adminPreferences key', async () => {
      await setup()
      expect(headings()).toEqual(['Email', 'Password', 'Sign out everywhere', 'Your data', 'Delete my account'])
      expect(document.querySelector('[data-testid="top-bar-choice"]')).toBeNull()
      expect(document.querySelector('[role="tablist"], [role="tab"], [role="tabpanel"]')).toBeNull()
      expect(shown(fieldByLabel('New email')!)).toBe(true)
    })

    test('saves the admin\'s own list on their user as soon as it changes, and refreshes the signed-in user so the header follows', async () => {
      const { updateResource, refreshUser } = await setup({ ...me, adminPreferences: null })

      switchOf('Layouts').click()
      await flushPromises()

      expect(updateResource).toHaveBeenCalledTimes(1)
      expect(updateResource.mock.calls[0]![0]).toMatchObject({ endpoint: ME, data: { adminPreferences: { topBar: ['pages', 'data', 'routes', 'users'] } } })
      expect(refreshUser).toHaveBeenCalledTimes(1)
      expect(switchOf('Layouts').getAttribute('aria-checked')).toBe('false')
    })

    test('Reset to default clears the admin\'s preferences, so the developer\'s default applies again', async () => {
      const { updateResource } = await setup({ ...me, adminPreferences: { topBar: ['pages'] } })

      await click('[data-testid="top-bar-reset"]')

      expect(updateResource.mock.calls[0]![0].data).toStrictEqual({ adminPreferences: null })
      expect(switchOf('Layouts').getAttribute('aria-checked')).toBe('true')
    })

    test('a failed save says so and shows what is saved', async () => {
      const { updateResource, refreshUser } = await setup({ ...me, adminPreferences: { topBar: ['pages'] } })
      updateResource.mockImplementationOnce(async (event: any) => {
        event.onRequest?.(event.endpoint, Promise.resolve({ error: Object.assign(new Error('500'), { statusCode: 500 }) }))
        return undefined
      })

      switchOf('Data').click()
      await flushPromises()

      expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', title: 'Your quick links weren\'t saved.' }))
      expect(refreshUser).not.toHaveBeenCalled()
      expect(switchOf('Data').getAttribute('aria-checked')).toBe('false')
    })
  })

  describe('the tabs', () => {
    const withPreferences = { ...me, adminPreferences: null }
    const tabs = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')]
    const tab = (label: string) => tabs().find(item => item.textContent?.trim() === label)!
    const selected = () => tabs().filter(item => item.getAttribute('aria-selected') === 'true').map(item => item.textContent?.trim())
    const shownPanels = () => [...document.querySelectorAll<HTMLElement>('[role="tabpanel"]')].filter(panel => panel.style.display !== 'none')

    async function press(key: string) {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      await flushPromises()
    }

    test('are Quick links, shown first with its description and no heading repeating the tab, and Account settings', async () => {
      await setup(withPreferences)

      expect(tabs().map(item => item.textContent?.trim())).toEqual(['Quick links', 'Account settings'])
      expect(document.querySelector('[role="tablist"] [data-testid="tab-indicator"]')).not.toBeNull()
      expect(selected()).toEqual(['Quick links'])
      expect(shownPanels()).toHaveLength(1)
      expect(shownPanels()[0]!.id).toBe(tab('Quick links').getAttribute('aria-controls'))
      expect(shownPanels()[0]!.textContent).toContain('Choose and order the quick links in your admin bar and menu. Only you see this choice.')
      expect(shownPanels()[0]!.querySelector('h2')).toBeNull()
      expect(await axe(document.body.innerHTML)).toHaveNoViolations()
    })

    test('Account settings shows Email, Password, Sign out everywhere, Your data and Delete my account', async () => {
      await setup(withPreferences)
      tab('Account settings').click()
      await flushPromises()

      expect(selected()).toEqual(['Account settings'])
      expect(shownPanels()).toHaveLength(1)
      expect(shownPanels()[0]!.id).toBe(tab('Account settings').getAttribute('aria-controls'))
      expect([...shownPanels()[0]!.querySelectorAll('h2')].map(heading => heading.textContent?.trim())).toEqual(['Email', 'Password', 'Sign out everywhere', 'Your data', 'Delete my account'])
      expect(await axe(document.body.innerHTML)).toHaveNoViolations()
    })

    test('the arrow keys, Home and End select as they move and take the focus along', async () => {
      await setup(withPreferences)
      tab('Quick links').focus()

      for (const [key, label] of [['ArrowRight', 'Account settings'], ['ArrowRight', 'Quick links'], ['ArrowLeft', 'Account settings'], ['Home', 'Quick links'], ['End', 'Account settings']] as const) {
        await press(key)
        expect(selected()).toEqual([label])
        expect(document.activeElement).toBe(tab(label))
        expect(tabs().map(item => item.tabIndex)).toEqual(label === 'Quick links' ? [0, -1] : [-1, 0])
      }
    })

    test('the hash picks the tab, and choosing one replaces the hash without adding to the history', async () => {
      const { router } = await setup(withPreferences, { hash: '?from=menu#account' })
      const push = vi.spyOn(router, 'push')
      const replace = vi.spyOn(router, 'replace')
      expect(selected()).toEqual(['Account settings'])

      tab('Quick links').click()
      await flushPromises()
      expect(router.currentRoute.value.fullPath).toBe('/_cwa/account?from=menu')
      tab('Account settings').click()
      await flushPromises()
      expect(router.currentRoute.value.fullPath).toBe('/_cwa/account?from=menu#account')
      expect(replace).toHaveBeenCalledTimes(2)
      expect(push).not.toHaveBeenCalled()

      await router.push('/_cwa/account#nothing')
      await flushPromises()
      expect(selected()).toEqual(['Quick links'])
      expect(useRouter().resolve({ name: '_cwa-account' }).meta.hashIsTab).toBe(true)
    })

    test('typed text survives a switch, because both panels stay in the page', async () => {
      await setup(withPreferences, { hash: '#account' })
      await type('New email', 'next@example.com')
      await type('Current password', 'secret')
      const email = fieldByLabel('New email')!

      tab('Quick links').click()
      await flushPromises()
      tab('Account settings').click()
      await flushPromises()

      expect(fieldByLabel('New email')).toBe(email)
      expect(email.value).toBe('next@example.com')
      expect(fieldByLabel('Current password')!.value).toBe('secret')
    })
  })
})
