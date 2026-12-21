// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, reactive, ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { drawsFocusRing } from '../../../../../../test/utils/focus-ring'
import UserItemPage from './[iri].vue'
import { axe } from '../../../../../../test/utils/axe'
import { fieldExplanation } from '../../../../../../test/utils/field-info'
import * as cwaComposable from '#cwa/composables/cwa'
import Select from '#cwa/templates/components/ui/Select.vue'
import Toggle from '#cwa/templates/components/ui/Toggle.vue'
import PersonalDataDownload from '#cwa/templates/components/core/admin/PersonalDataDownload.vue'
import AccountErasure from '#cwa/templates/components/core/admin/AccountErasure.vue'
import { CwaServices } from '#cwa/cwa-services'

const { mockUseResendVerifyEmail, mockConfirm, showToast, route, cwaFetch, showLanding } = vi.hoisted(() => ({
  cwaFetch: vi.fn(),
  showLanding: vi.fn(),
  mockUseResendVerifyEmail: vi.fn(),
  mockConfirm: vi.fn(),
  showToast: vi.fn(),
  route: { name: '_cwa-users-user-iri', params: { iri: '/users/uuid-user' } as Record<string, string>, query: {}, hash: '' },
}))

vi.mock('#cwa/composables/cwa-resend-verify-email', () => ({
  useCwaResendVerifyEmail: mockUseResendVerifyEmail,
}))

vi.mock('#cwa/composables/cwa-toast', () => ({
  useCwaToast: () => ({ show: showToast, dismiss: vi.fn() }),
}))

vi.mock('#build/cwa-extension-areas', () => ({
  extensionAreas: [],
  extensionAdminRoles: [{ role: 'ROLE_SHOP_ACCOUNTS', label: 'Accounts' }],
}))

vi.mock('#cwa/composables/cwa-confirm', () => ({
  useCwaConfirm: () => mockConfirm,
}))

vi.mock('#cwa/composables/internal/sso-step-up', async (importOriginal) => {
  const mod = await importOriginal<typeof import('#cwa/composables/internal/sso-step-up')>()
  return { useSsoStepUp: () => ({ ...mod.useSsoStepUp(), showLanding }) }
})

vi.mock('vue-router', async (importOriginal) => {
  const mod = await importOriginal<typeof import('vue-router')>()
  return {
    ...mod,
    useRoute: () => route,
    useRouter: () => ({ push: vi.fn() }),
  }
})

enableAutoUnmount(afterEach)

const userIri = '/users/uuid-user'
const stored = {
  '@id': userIri,
  '@type': 'User',
  'username': 'someone',
  'enabled': true,
  'emailAddress': 'old@example.com',
  'emailAddressVerified': true,
  'roles': ['ROLE_USER'],
  'createdAt': '2026-01-01T00:00:00Z',
  'updatedAt': '2026-01-02T00:00:00Z',
}

const message = 'This value should be the user\'s current password.'

function resendState(opts: { error?: string, retryIn?: number, success?: boolean } = {}) {
  const state = {
    resendVerifyEmail: vi.fn(),
    submitting: ref(false),
    success: ref(!!opts.success),
    error: ref(opts.error),
    retryIn: ref(opts.retryIn ?? 0),
  }
  mockUseResendVerifyEmail.mockReturnValue(state)
  return state
}

async function setup(user: Record<string, any> = stored, opts: { adding?: boolean, signedInAs?: string, signedInRoles?: string[], held?: Promise<void>, signedIn?: Record<string, unknown> } = {}) {
  const signedInRoles = opts.signedInRoles ?? ['ROLE_SUPER_ADMIN', 'ROLE_ADMIN', 'ROLE_USER_ADMIN', 'ROLE_ALLOWED_TO_SWITCH', 'ROLE_CMS_ADMIN', 'ROLE_USER', 'ROLE_SHOP_ACCOUNTS']
  route.params = { iri: opts.adding ? 'add' : userIri }
  const store = reactive<Record<string, any>>({})
  const errors = ref<any[]>([])
  const updateResource = vi.fn(async ({ data }: { endpoint: string, data: Record<string, any> }) => {
    const { oldPassword: _sent, plainPassword: _plain, ...kept } = data
    store[userIri].data = { ...store[userIri].data, ...kept }
    return store[userIri].data
  })
  const createResource = vi.fn()
  const deleteResource = vi.fn()
  const removeResource = vi.fn()
  const removeError = vi.fn((timestamp: number) => {
    errors.value = errors.value.filter(error => error.timestamp !== timestamp)
  })
  // @ts-expect-error partial mock
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    services: new CwaServices(),
    resources: { getResource: vi.fn((iri: string) => computed(() => store[iri])) },
    resourcesManager: {
      updateResource,
      createResource,
      deleteResource,
      removeResource,
      addError: vi.fn(),
      removeError,
      storeResource: vi.fn(),
      get errors() { return errors.value },
    },
    cwaFetch: { fetch: cwaFetch },
    auth: { user: { '@id': opts.signedInAs ?? '/users/uuid-admin', 'roles': signedInRoles, ...opts.signedIn }, hasRole: (role: string) => signedInRoles.includes(role) },
    fetchResource: vi.fn(async () => {
      await opts.held
      store[userIri] = { data: { ...user }, apiState: { status: 'SUCCESS' } }
      return store[userIri].data
    }),
  }))

  const wrapper = mount(UserItemPage, { attachTo: document.body, global: { stubs: { NuxtLink: { props: ['to'], template: '<a :href="JSON.stringify(to)"><slot /></a>' } } } })
  await flushPromises()

  function refuseWith422(property: string, text: string, extra: Record<string, unknown> = {}) {
    updateResource.mockImplementationOnce(async (event: any) => {
      const violations = [{ property, propertyPath: property, message: text, ...extra }]
      errors.value = [...errors.value, { timestamp: 1, event, detail: text, violations }]
      event.onRequest?.(userIri, Promise.resolve({ error: Object.assign(new Error('422'), { statusCode: 422, data: { violations } }) }))
      return undefined
    })
  }

  function refuseWith429(data: Record<string, unknown>, headers: Record<string, string>) {
    updateResource.mockImplementationOnce(async (event: any) => {
      errors.value = [...errors.value, { timestamp: 1, event, detail: data.detail }]
      event.onRequest?.(userIri, Promise.resolve({ error: Object.assign(new Error('429'), { statusCode: 429, data, response: { headers: new Headers(headers) } }) }))
      return undefined
    })
  }

  return { wrapper, store, errors, updateResource, createResource, deleteResource, removeResource, removeError, refuseWith422, refuseWith429 }
}

const dialog = () => document.querySelector<HTMLElement>('[data-testid="dialog"]')!
const q = <T extends HTMLElement = HTMLElement>(selector: string) => dialog().querySelector<T>(selector)
const qa = (selector: string) => [...dialog().querySelectorAll<HTMLElement>(selector)]
const save = () => q<HTMLButtonElement>('[data-testid="dialog-save"]')!
const tab = (label: string) => qa('[role="tab"]').find(element => element.textContent?.trim() === label)!

function fieldByLabel(label: string) {
  const labelEl = qa('label').find(element => element.textContent?.trim() === label)
  return labelEl ? document.getElementById(labelEl.getAttribute('for')!) as HTMLInputElement | null : null
}

function shown(element: HTMLElement) {
  const copy = element.cloneNode(true) as HTMLElement
  copy.querySelectorAll('.cwa\\:sr-only').forEach(hidden => hidden.remove())
  return copy.textContent?.trim()
}

async function type(label: string, value: string) {
  const input = fieldByLabel(label)!
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flushPromises()
}

async function clickSave() {
  save().click()
  await flushPromises()
}

function errorOf(label: string) {
  return fieldByLabel(label)!.closest('[data-cwa-field]')!.querySelector('[data-testid="field-error"]')?.textContent?.trim()
}

describe('admin user dialog (#461)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    cwaFetch.mockReset()
    cwaFetch.mockImplementation(async (path: string) => path === '/_/password_policy' ? { minLength: 12, maxLength: 4096, notCompromised: true } : undefined)
    resendState()
  })

  test('opens at once while the user loads, titled User, its body busy and Save off, and fills in when the user arrives', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await setup(stored, { held })

    expect(q('h2')!.textContent!.trim()).toBe('User')
    expect(q('[data-testid="dialog-body"]')!.getAttribute('aria-busy')).toBe('true')
    expect(q('[data-testid="dialog-loading"]')).not.toBeNull()
    expect(fieldByLabel('Username')).toBeNull()
    expect(save().getAttribute('aria-disabled')).toBe('true')

    release()
    await flushPromises()
    expect(q('h2')!.textContent!.trim()).toBe(stored.username)
    expect(q('[data-testid="dialog-body"]')!.getAttribute('aria-busy')).toBeNull()
    expect(fieldByLabel('Username')!.value).toBe(stored.username)
  })

  test('slides over from the right, so switching tabs never moves its header or footer', async () => {
    await setup()

    expect(dialog().dataset.placement).toBe('right')
  })

  test('User enabled explains itself behind ⓘ, not as a line under the switch', async () => {
    await setup()

    const label = qa('label').find(element => element.textContent?.trim() === 'User enabled')!
    expect(fieldExplanation(label.closest('[data-cwa-field]')!, 'A disabled user can\'t sign in.')).toEqual({ info: true, line: false })
  })

  test('is a kit dialog named by the username, with Details, Password and Info tabs and only Cancel and Save', async () => {
    await setup()

    expect(document.getElementById(dialog().getAttribute('aria-labelledby')!)?.textContent?.trim()).toBe('someone')
    expect(qa('[role="tab"]').map(shown)).toEqual(['Details', 'Password', 'Info'])
    expect(qa('footer button').map(shown)).toEqual(['Cancel', 'Save'])
    expect(document.querySelector('[data-testid="dialog-overlay"]')).not.toBeNull()
  })

  test('creating a user has only Details, with both password fields, and Create user', async () => {
    const { createResource } = await setup(stored, { adding: true })

    expect(document.getElementById(dialog().getAttribute('aria-labelledby')!)?.textContent?.trim()).toBe('New user')
    expect(qa('[role="tab"]').map(shown)).toEqual(['Details'])
    expect(fieldByLabel('Password')!.getAttribute('autocomplete')).toBe('new-password')
    expect(fieldByLabel('Repeat password')!.getAttribute('autocomplete')).toBe('new-password')
    expect(save().getAttribute('aria-label')).toBe('Create user')

    await type('Email', 'new@example.com')
    await type('Password', 'secret')
    await type('Repeat password', 'secret')
    await clickSave()

    expect(createResource).toHaveBeenCalledWith(expect.objectContaining({
      endpoint: '/users',
      data: { '@type': 'User', 'enabled': true, 'roles': ['ROLE_USER'], 'emailAddress': 'new@example.com', 'plainPassword': 'secret' },
    }))
  })

  test.each([
    ['creating a user', true, 'Password'],
    ['the Password tab', false, 'New password'],
  ])('%s stacks the two password fields one above the other', async (_, adding, first) => {
    await setup(stored, { adding })
    if (!adding) {
      tab('Password').click()
      await flushPromises()
    }
    const grid = (label: string) => fieldByLabel(label)!.closest('[data-testid="form-section-grid"]')!
    expect(grid(first)).toBe(grid('Repeat password'))
    expect(grid(first).className).not.toMatch(/grid-cols-2/)
  })

  test.each([
    ['creating a user', true, ['Password', 'Repeat password']],
    ['the Password tab', false, ['New password', 'Repeat password']],
  ])('%s lets each new password be shown', async (_, adding, labels) => {
    await setup(stored, { adding })
    if (!adding) {
      tab('Password').click()
      await flushPromises()
    }
    for (const label of labels) {
      const input = fieldByLabel(label)!
      expect(document.querySelector(`[data-testid="input-reveal"][aria-controls="${input.id}"]`)).not.toBeNull()
    }
  })

  test('your current password, asked for an email change, has no show toggle', async () => {
    await setup()
    await type('Email', 'changed@example.com')
    const input = fieldByLabel('Your current password')!
    expect(input).not.toBeNull()
    expect(document.querySelector(`[data-testid="input-reveal"][aria-controls="${input.id}"]`)).toBeNull()
  })

  describe('the role select and extension roles (bundle #611)', () => {
    const roleSelect = (wrapper: Awaited<ReturnType<typeof setup>>['wrapper']) => wrapper.findAllComponents(Select).find(select => select.props('label') === 'Role')!
    const accounts = (wrapper: Awaited<ReturnType<typeof setup>>['wrapper']) => wrapper.findAllComponents(Toggle).find(toggle => toggle.props('label') === 'Accounts')!

    test('offers every level, and reads the user\'s from the roles they reach, so an admin is Admin, not Content admin', async () => {
      const { wrapper } = await setup({ ...stored, roles: ['ROLE_ADMIN', 'ROLE_CMS_ADMIN', 'ROLE_USER'] })
      const role = roleSelect(wrapper)

      expect(role.props('options').map((option: { label: string }) => option.label)).toEqual(['User', 'Content editor', 'Content editor and user admin', 'Content admin', 'User admin', 'Content and user admin', 'Admin', 'Admin and user admin', 'Super admin'])
      expect(role.props('model').model.value).toBe('admin')
    })

    test('choosing a level saves only the roles it stands for, never the ones it reaches', async () => {
      const { wrapper, updateResource } = await setup({ ...stored, roles: ['ROLE_ADMIN', 'ROLE_CMS_ADMIN', 'ROLE_USER'] })
      roleSelect(wrapper).props('model').model.value = 'content'
      await flushPromises()
      expect(shown(save())).toBe('Save 1 change')
      await clickSave()

      expect(updateResource).toHaveBeenCalledWith(expect.objectContaining({ data: { roles: ['ROLE_CMS_ADMIN'] } }))
    })

    test('a level needing a role the signed-in admin does not reach is disabled, saying why', async () => {
      const { wrapper } = await setup(stored, { signedInRoles: ['ROLE_USER_ADMIN', 'ROLE_USER'] })
      const options = roleSelect(wrapper).props('options') as { label: string, disabled?: boolean, disabledReason?: string }[]

      expect(options.filter(option => !option.disabled).map(option => option.label)).toEqual(['User', 'User admin'])
      expect(options.find(option => option.label === 'Admin')!.disabledReason).toBe('You can\'t grant a role you don\'t have.')
    })

    test('an extension role is a toggle that adds or removes only its own role below admin', async () => {
      const { wrapper, updateResource } = await setup({ ...stored, roles: ['ROLE_CMS_ADMIN', 'ROLE_USER'] })
      const toggle = accounts(wrapper)
      expect(toggle.props('modelValue')).toBe(false)
      expect(toggle.props('disabled')).toBe(false)

      toggle.vm.$emit('update:modelValue', true)
      await flushPromises()
      await clickSave()
      expect(updateResource).toHaveBeenCalledWith(expect.objectContaining({ data: { roles: ['ROLE_CMS_ADMIN', 'ROLE_SHOP_ACCOUNTS'] } }))
    })

    test('turning an extension role off keeps the level', async () => {
      const { wrapper, updateResource } = await setup({ ...stored, roles: ['ROLE_USER', 'ROLE_SHOP_ACCOUNTS'] })
      expect(accounts(wrapper).props('modelValue')).toBe(true)
      accounts(wrapper).vm.$emit('update:modelValue', false)
      await flushPromises()
      await clickSave()
      expect(updateResource).toHaveBeenCalledWith(expect.objectContaining({ data: { roles: ['ROLE_USER'] } }))
    })

    test('for an admin an extension role shows on and locked, since admins reach it', async () => {
      const { wrapper } = await setup({ ...stored, roles: ['ROLE_ADMIN', 'ROLE_CMS_ADMIN', 'ROLE_USER', 'ROLE_SHOP_ACCOUNTS'] })
      expect(accounts(wrapper).props('modelValue')).toBe(true)
      expect(accounts(wrapper).props('disabled')).toBe(true)
      expect(accounts(wrapper).props('disabledReason')).toBe('Admins have this role.')
    })

    test('an extension role the signed-in admin does not reach cannot be granted', async () => {
      const { wrapper } = await setup(stored, { signedInRoles: ['ROLE_USER_ADMIN', 'ROLE_USER'] })
      expect(accounts(wrapper).props('disabled')).toBe(true)
      expect(accounts(wrapper).props('disabledReason')).toBe('You can\'t grant a role you don\'t have.')
    })

    test('a role the API refuses shows on the Role field', async () => {
      const { wrapper, refuseWith422 } = await setup()
      roleSelect(wrapper).props('model').model.value = 'admin'
      await flushPromises()
      refuseWith422('roles', 'You cannot assign ROLE_ADMIN.')
      await clickSave()
      expect(roleSelect(wrapper).find('[data-testid="field-error"]').text()).toBe('You cannot assign ROLE_ADMIN.')
    })
  })

  test('the Info tab\'s ID has Copy ID beside it, which copies the user\'s IRI for a bug report (#461)', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    await setup()
    tab('Info').click()
    await flushPromises()

    expect(q('[data-testid="user-id"]')!.textContent!.trim()).toBe(userIri)
    const copy = q<HTMLButtonElement>('[data-testid="resource-id-copy"]')!
    expect(copy.getAttribute('aria-label')).toBe('Copy ID')
    copy.click()
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(userIri)
    vi.unstubAllGlobals()
  })

  test('the Info tab opens this user\'s security log: Site settings\' Security log tab, narrowed to events about them', async () => {
    await setup()
    tab('Info').click()
    await flushPromises()
    const link = q<HTMLAnchorElement>('[data-testid="user-security-log-link"]')!
    expect(link.textContent!.trim()).toBe('Open this user\'s security log')
    expect(JSON.parse(link.getAttribute('href')!)).toEqual({ name: '_cwa-settings', query: { target: userIri }, hash: '#security' })
    expect(drawsFocusRing([...link.classList])).toBe(true)
  })

  test('a content admin who can\'t read the log gets no security log link', async () => {
    await setup(stored, { signedInRoles: ['ROLE_CMS_ADMIN', 'ROLE_USER'] })
    tab('Info').click()
    await flushPromises()
    expect(q('[data-testid="user-security-log"]')).toBeNull()
  })

  test('a user admin who is not a content admin still gets the link, since Site settings opens on the log for them', async () => {
    await setup(stored, { signedInRoles: ['ROLE_USER_ADMIN', 'ROLE_USER'] })
    tab('Info').click()
    await flushPromises()
    expect(JSON.parse(q<HTMLAnchorElement>('[data-testid="user-security-log-link"]')!.getAttribute('href')!)).toEqual({ name: '_cwa-settings', query: { target: userIri }, hash: '#security' })
  })

  test('another admin\'s account can have its role changed, be disabled and be deleted', async () => {
    const { wrapper } = await setup()
    const role = wrapper.findAllComponents(Select).find(select => select.props('label') === 'Role')!

    const enabled = wrapper.findAllComponents(Toggle).find(toggle => toggle.props('label') === 'User enabled')!

    expect(role.props('disabled')).toBe(false)
    expect(enabled.props('disabled')).toBe(false)
    tab('Info').click()
    await flushPromises()
    expect(q('[data-testid="user-delete"]')!.getAttribute('aria-disabled')).toBeNull()
  })

  test('your own account can\'t be demoted, disabled or deleted, and says why', async () => {
    const { wrapper, deleteResource } = await setup(stored, { signedInAs: userIri })
    const role = wrapper.findAllComponents(Select).find(select => select.props('label') === 'Role')!

    expect(role.props('disabled')).toBe(true)
    expect(role.props('disabledReason')).toBe('You can\'t change your own role.')
    const enabled = wrapper.findAllComponents(Toggle).find(toggle => toggle.props('label') === 'User enabled')!
    expect(enabled.props('disabled')).toBe(true)
    expect(enabled.props('disabledReason')).toBe('You can\'t disable your own account.')
    tab('Info').click()
    await flushPromises()
    const remove = q<HTMLButtonElement>('[data-testid="user-delete"]')!
    expect(remove.getAttribute('aria-disabled')).toBe('true')
    expect(remove.textContent).toContain('You can\'t delete your own account.')
    remove.click()
    await flushPromises()
    expect(mockConfirm).not.toHaveBeenCalled()
    expect(deleteResource).not.toHaveBeenCalled()
  })

  describe('changing the email (#449)', () => {
    test('asks for your current password and sends it as `oldPassword` with `newEmailAddress`; the password is not a change of its own', async () => {
      const { updateResource } = await setup()

      expect(fieldByLabel('Your current password')).toBeNull()
      await type('Email', 'new@example.com')

      const password = fieldByLabel('Your current password')!
      expect(fieldExplanation(password.closest('[data-cwa-field]')!, 'Changing the email needs your own password.')).toEqual({ info: true, line: false })
      expect(password.type).toBe('password')
      expect(password.getAttribute('autocomplete')).toBe('current-password')

      await type('Your current password', 'my-own-password')
      expect(shown(save())).toBe('Save 1 change')
      await clickSave()

      expect(updateResource).toHaveBeenCalledTimes(1)
      expect(updateResource).toHaveBeenCalledWith({
        endpoint: userIri,
        data: { newEmailAddress: 'new@example.com', oldPassword: 'my-own-password' },
        onRequest: expect.any(Function),
      })
    })

    test('a successful save closes the dialog and says User saved', async () => {
      const { wrapper } = await setup()

      await type('Email', 'new@example.com')
      await type('Your current password', 'my-own-password')
      await clickSave()

      expect(wrapper.emitted('close')).toHaveLength(1)
      expect(showToast).toHaveBeenCalledExactlyOnceWith({ tone: 'success', title: 'User saved' })
    })

    test('the password is not kept after a successful save', async () => {
      const { updateResource } = await setup()

      await type('Email', 'new@example.com')
      await type('Your current password', 'my-own-password')
      await clickSave()

      expect(fieldByLabel('Your current password')).toBeNull()

      await type('Email', 'newer@example.com')
      expect(fieldByLabel('Your current password')!.value).toBe('')

      await clickSave()
      expect(updateResource).toHaveBeenLastCalledWith({
        endpoint: userIri,
        data: { newEmailAddress: 'newer@example.com' },
        onRequest: expect.any(Function),
      })
    })

    test('a field other than Email changed alone sends no password', async () => {
      const { updateResource } = await setup()

      q<HTMLButtonElement>('[data-cwa-field="enabled"] [role="switch"]')!.click()
      await flushPromises()
      await clickSave()

      expect(updateResource).toHaveBeenCalledWith({ endpoint: userIri, data: { enabled: false }, onRequest: expect.any(Function) })
    })

    test('an email edited back to the pending address hides and forgets the password, and sends none', async () => {
      const { updateResource } = await setup({ ...stored, newEmailAddress: 'pending@example.com' })

      await type('Email', 'other@example.com')
      await type('Your current password', 'my-own-password')
      await type('Email', 'pending@example.com')
      expect(fieldByLabel('Your current password')).toBeNull()
      await type('Email', 'other@example.com')
      expect(fieldByLabel('Your current password')!.value).toBe('')
      await type('Email', 'pending@example.com')

      q<HTMLButtonElement>('[data-cwa-field="enabled"] [role="switch"]')!.click()
      await flushPromises()
      await clickSave()

      expect(updateResource).toHaveBeenCalledWith({ endpoint: userIri, data: { enabled: false }, onRequest: expect.any(Function) })
    })

    test('a 422 on `oldPassword` shows its message on that field and in the dialog alert, not as a stored error, until the password is retyped', async () => {
      const { refuseWith422, errors, removeError } = await setup()
      refuseWith422('oldPassword', message)

      await type('Email', 'new@example.com')
      await type('Your current password', 'wrong-password')
      await clickSave()

      expect(errorOf('Your current password')).toBe(message)
      expect(fieldByLabel('Your current password')!.getAttribute('aria-invalid')).toBe('true')
      expect(q('[data-testid="dialog-alert"]')?.textContent).toContain('Your current password')
      expect(removeError).toHaveBeenCalledWith(1)
      expect(errors.value).toEqual([])

      await type('Your current password', 'right-password')
      expect(errorOf('Your current password')).toBeUndefined()
    })

    test('a 422 on another field is not shown on the password', async () => {
      const { refuseWith422 } = await setup()
      refuseWith422('newEmailAddress', 'This email is taken.')

      await type('Email', 'taken@example.com')
      await type('Your current password', 'my-own-password')
      await clickSave()

      expect(errorOf('Email')).toBe('This email is taken.')
      expect(errorOf('Your current password')).toBeUndefined()
    })
  })

  describe('changing the email with two-factor sign-in (#657)', () => {
    const methods = (listed: string[]) => ({ code: '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17', hint: listed.join(','), payload: { methods: listed } })

    test('a code the API asks for opens the step-up with your password already given, offering the methods the API lists, and the save is sent again with the code', async () => {
      const { refuseWith422, updateResource, errors } = await setup(stored, { signedIn: { twoFactorEnabled: true, twoFactorMethods: ['totp'] } })
      refuseWith422('twoFactorCode', 'Confirm with a code from your authenticator app or a passkey.', methods(['totp', 'passkey']))
      mockConfirm.mockImplementation(async ({ password }) => (await password.submit(password.given, '123456')) === undefined)

      await type('Email', 'new@example.com')
      await type('Your current password', 'my-own-password')
      await clickSave()

      expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({
        title: 'Confirm it\'s you',
        go: 'Save',
        password: expect.objectContaining({ given: 'my-own-password', error: { twoFactor: { methods: ['totp', 'passkey'], message: 'Confirm with a code from your authenticator app or a passkey.' } }, passkey: expect.any(Function) }),
      }))
      expect(updateResource).toHaveBeenCalledTimes(2)
      expect(updateResource.mock.calls[1]![0].data).toEqual({ newEmailAddress: 'new@example.com', oldPassword: 'my-own-password', twoFactorCode: '123456' })
      expect(errors.value).toEqual([])
      expect(showToast).toHaveBeenCalledWith({ tone: 'success', title: 'User saved' })
    })

    test('a wrong code keeps the step-up open on the code; cancelling it keeps the dialog as typed, with no field named twoFactorCode', async () => {
      const { refuseWith422 } = await setup()
      refuseWith422('twoFactorCode', 'Confirm with a code from your authenticator app or a recovery code.', methods(['totp', 'recovery']))
      refuseWith422('twoFactorCode', 'That code is not valid.', methods(['totp', 'recovery']))
      const refusals: unknown[] = []
      mockConfirm.mockImplementation(async ({ password }) => {
        refusals.push(await password.submit(password.given, '000000'))
        return false
      })

      await type('Email', 'new@example.com')
      await type('Your current password', 'my-own-password')
      await clickSave()

      expect(refusals).toEqual([{ twoFactor: { methods: ['totp', 'recovery'], message: 'That code is not valid.' } }])
      expect(fieldByLabel('Your current password')!.value).toBe('my-own-password')
      expect(dialog().textContent).not.toContain('twoFactorCode')
      expect(q('[data-testid="dialog-alert"]')).toBeNull()
    })

    test('too many wrong codes is said on the code in the step-up, and the dialog never says the save failed', async () => {
      const { refuseWith422, refuseWith429 } = await setup()
      refuseWith422('twoFactorCode', 'Confirm with a code from your authenticator app.', methods(['totp']))
      refuseWith429({ title: 'An error occurred', status: 429, detail: 'Too many two-factor attempts. Try again later.', reason: 'too_many_attempts' }, { 'Retry-After': '900' })
      const refusals: unknown[] = []
      mockConfirm.mockImplementation(async ({ password }) => {
        refusals.push(await password.submit(password.given, '000000'))
        return false
      })

      await type('Email', 'new@example.com')
      await type('Your current password', 'my-own-password')
      await clickSave()

      expect(refusals).toEqual([{ twoFactor: { methods: [], message: 'Too many wrong codes. Try again in 15 minutes.' } }])
      expect(q('[data-testid="dialog-alert"]')).toBeNull()
    })
  })

  describe('forgetting them (#620)', () => {
    test('the Info tab ends with Forget this user for a user admin, after Delete', async () => {
      const { wrapper } = await setup()
      tab('Info').click()
      await flushPromises()
      const erasure = wrapper.getComponent(AccountErasure)
      expect(erasure.props()).toEqual({ user: { iri: userIri, name: 'someone', email: 'old@example.com' }, disabledReason: undefined, hash: undefined })
      const sections = qa('[data-tab="info"] section')
      expect(sections.at(-1)).toBe(erasure.element)
      expect(erasure.element.previousElementSibling).toBe(q('[data-testid="user-delete-section"]'))
      expect(q('[data-testid="account-erasure-button"]')!.getAttribute('aria-disabled')).toBeNull()
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('yours is disabled, pointing to My profile', async () => {
      const { wrapper } = await setup(stored, { signedInAs: userIri })
      tab('Info').click()
      await flushPromises()
      expect(wrapper.getComponent(AccountErasure).props('disabledReason')).toBe('Delete your own account in My profile.')
      const button = q<HTMLButtonElement>('[data-testid="account-erasure-button"]')!
      expect(button.getAttribute('aria-disabled')).toBe('true')
      expect(button.textContent).toContain('Delete your own account in My profile.')
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('is not offered to someone without the user admin role', async () => {
      const { wrapper } = await setup(stored, { signedInRoles: ['ROLE_ADMIN', 'ROLE_CMS_ADMIN', 'ROLE_USER'] })
      tab('Info').click()
      await flushPromises()
      expect(wrapper.findComponent(AccountErasure).exists()).toBe(false)
    })

    test('once they are forgotten, the dialog drops their stored copy and unsaved edits and closes back to a reloaded list', async () => {
      const { wrapper, removeResource } = await setup()
      await type('Username', 'renamed')
      tab('Info').click()
      await flushPromises()
      expect((qa('input') as HTMLInputElement[]).some(input => input.value === 'renamed')).toBe(true)
      wrapper.getComponent(AccountErasure).vm.$emit('forgotten')
      await flushPromises()
      expect((qa('input') as HTMLInputElement[]).some(input => input.value === 'renamed')).toBe(false)
      expect(removeResource).toHaveBeenCalledExactlyOnceWith({ resource: userIri })
      expect(wrapper.emitted('reload')).toHaveLength(1)
      expect(wrapper.emitted('close')).toHaveLength(1)
      expect(wrapper.emitted('reload')![0]).toEqual([])
    })
  })

  describe('downloading their data (#613)', () => {
    test('the Info tab offers a user admin Download their data for this user, before Delete', async () => {
      const { wrapper } = await setup()
      tab('Info').click()
      await flushPromises()
      const download = wrapper.getComponent(PersonalDataDownload)
      expect(download.props()).toEqual({ user: { iri: userIri, name: 'someone' }, disabledReason: undefined, hash: undefined })
      expect(q('[data-testid="personal-data-download"]')!.getAttribute('aria-disabled')).toBeNull()
      expect(download.element.nextElementSibling).toBe(q('[data-testid="user-delete-section"]'))
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('your own is disabled, pointing to My profile', async () => {
      const { wrapper } = await setup(stored, { signedInAs: userIri })
      tab('Info').click()
      await flushPromises()
      expect(wrapper.getComponent(PersonalDataDownload).props('disabledReason')).toBe('Download your own data in My profile.')
      const button = q<HTMLButtonElement>('[data-testid="personal-data-download"]')!
      expect(button.getAttribute('aria-disabled')).toBe('true')
      expect(button.textContent).toContain('Download your own data in My profile.')
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('is not offered to someone without the user admin role', async () => {
      const { wrapper } = await setup(stored, { signedInRoles: ['ROLE_ADMIN', 'ROLE_CMS_ADMIN', 'ROLE_USER'] })
      tab('Info').click()
      await flushPromises()
      expect(wrapper.findComponent(PersonalDataDownload).exists()).toBe(false)
      expect(q('[data-testid="user-delete-section"]')).not.toBeNull()
    })
  })

  describe('two-factor sign-in (#657)', () => {
    const withTwoFactor = { ...stored, twoFactorEnabled: true, twoFactorMethods: ['totp', 'passkey', 'recovery'] }

    test('shows whether the user has it on and how, only when the API sends it, which it does for user admins', async () => {
      await setup(withTwoFactor)
      expect(q('[data-testid="user-two-factor-state"]')!.textContent).toMatch(/^\s*On\s*Authenticator app, Passkeys, Recovery codes\s*$/)
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('has no section when the API does not say', async () => {
      await setup()
      expect(q('[data-testid="user-two-factor"]')).toBeNull()
    })

    test('resetting asks first, saying what stops working and that they are emailed, then resets and reloads', async () => {
      mockConfirm.mockResolvedValue(true)
      cwaFetch.mockResolvedValue(undefined)
      await setup(withTwoFactor)
      q<HTMLButtonElement>('[data-testid="user-two-factor-reset"]')!.click()
      await flushPromises()
      const asked = mockConfirm.mock.calls[0]![0]
      expect(asked).toMatchObject({ title: 'Reset two-factor sign-in for “someone”?', go: 'Reset two-factor sign-in', tone: 'danger' })
      expect(asked.lines.map(({ text }: { text: string }) => text).join(' ')).toMatch(/stop working.*signed out everywhere.*assistants connected to their account are disconnected.*email/s)
      expect(asked.password).toBeUndefined()
      expect(cwaFetch).toHaveBeenCalledWith('/2fa/reset/uuid-user', expect.objectContaining({ method: 'POST', headers: { 'content-type': 'application/json' }, body: {} }))
      expect(showToast).toHaveBeenCalledWith({ tone: 'success', title: 'Two-factor sign-in reset for someone' })
    })

    test('an admin with two-factor sign-in confirms with their password and a code, sent with the reset', async () => {
      cwaFetch.mockResolvedValue(undefined)
      mockConfirm.mockImplementation(async ({ password }) => (await password.submit('my-own-password', '123456')) === undefined)
      await setup(withTwoFactor, { signedIn: { twoFactorEnabled: true, twoFactorMethods: ['totp', 'passkey'] } })
      q<HTMLButtonElement>('[data-testid="user-two-factor-reset"]')!.click()
      await flushPromises()
      expect(mockConfirm.mock.calls[0]![0].password).toMatchObject({ twoFactor: { methods: ['totp', 'passkey'] }, passkey: expect.any(Function) })
      expect(cwaFetch).toHaveBeenCalledOnce()
      expect(cwaFetch).toHaveBeenCalledWith('/2fa/reset/uuid-user', expect.objectContaining({ method: 'POST', body: { password: 'my-own-password', twoFactorCode: '123456' } }))
      expect(showToast).toHaveBeenCalledWith({ tone: 'success', title: 'Two-factor sign-in reset for someone' })
    })

    test('an admin who signs in only with linked accounts signs in again first instead of giving a password, and resets nothing yet (#658)', async () => {
      cwaFetch.mockResolvedValue({ identities: [{ provider: 'google', name: 'Google', email: null, linkedAt: '2026-12-01T10:00:00+00:00', lastUsedAt: null }] })
      mockConfirm.mockResolvedValue(false)
      await setup(withTwoFactor, { signedIn: { twoFactorEnabled: true, twoFactorMethods: ['totp'], ssoOnly: true } })
      q<HTMLButtonElement>('[data-testid="user-two-factor-reset"]')!.click()
      await flushPromises()
      await vi.dynamicImportSettled()
      await flushPromises()
      expect(mockConfirm.mock.calls[0]![0]).toMatchObject({ title: 'Confirm it\'s you with Google', go: 'Continue with Google' })
      expect(cwaFetch.mock.calls.map(([path]) => path)).toEqual(['/sso/identities'])
    })

    test('once they have signed in again, the reset asks only the code and sends no password (#658)', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
      cwaFetch.mockResolvedValue(undefined)
      mockConfirm.mockImplementation(async ({ password }) => (await password.submit(password.given, '123456')) === undefined)
      await setup(withTwoFactor, { signedIn: { twoFactorEnabled: true, twoFactorMethods: ['totp'], ssoOnly: true } })
      q<HTMLButtonElement>('[data-testid="user-two-factor-reset"]')!.click()
      await flushPromises()
      await vi.dynamicImportSettled()
      await flushPromises()
      expect(mockConfirm.mock.calls[0]![0].password.given).toBe('')
      expect(cwaFetch).toHaveBeenCalledWith('/2fa/reset/uuid-user', expect.objectContaining({ method: 'POST', body: { twoFactorCode: '123456' } }))
      sessionStorage.clear()
    })

    test('coming back from signing in again is shown on this page (#658)', async () => {
      await setup(withTwoFactor, { signedIn: { twoFactorEnabled: true, twoFactorMethods: ['totp'], ssoOnly: true } })
      expect(showLanding).toHaveBeenCalled()
    })

    test('a sign-in again that ran out before the reset sends them to sign in again, with no error (#658)', async () => {
      sessionStorage.setItem('cwa_sso_reauthenticated', JSON.stringify(Date.now()))
      cwaFetch
        .mockRejectedValueOnce(Object.assign(new Error('403'), { statusCode: 403, data: { reason: 'sso_reauthentication_required' }, response: { headers: new Headers() } }))
        .mockResolvedValueOnce({ identities: [{ provider: 'google', name: 'Google', email: null, linkedAt: '2026-12-01T10:00:00+00:00', lastUsedAt: null }] })
      mockConfirm
        .mockImplementationOnce(async ({ password }) => (await password.submit(password.given, '123456')) === undefined)
        .mockResolvedValueOnce(false)
      await setup(withTwoFactor, { signedIn: { twoFactorEnabled: true, twoFactorMethods: ['totp'], ssoOnly: true } })
      q<HTMLButtonElement>('[data-testid="user-two-factor-reset"]')!.click()
      await flushPromises()
      await vi.dynamicImportSettled()
      await flushPromises()
      expect(mockConfirm.mock.calls[1]![0]).toMatchObject({ title: 'Confirm it\'s you with Google' })
      expect(showToast).not.toHaveBeenCalled()
      sessionStorage.clear()
    })

    test('a refused password or code keeps the step-up open on it, with the methods the API lists, and resets nothing', async () => {
      const fail = (data: unknown) => Object.assign(new Error('422'), { statusCode: 422, data, response: { headers: new Headers() } })
      cwaFetch
        .mockRejectedValueOnce(fail({ violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] }))
        .mockRejectedValueOnce(fail({ violations: [{ propertyPath: 'twoFactorCode', code: '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17', hint: 'totp,recovery', payload: { methods: ['totp', 'recovery'] }, message: 'That code is not valid. Confirm with a code from your authenticator app or a recovery code.' }] }))
      const refusals: unknown[] = []
      mockConfirm.mockImplementation(async ({ password }) => {
        refusals.push(await password.submit('wrong'), await password.submit('my-own-password', '000000'))
        return false
      })
      await setup(withTwoFactor, { signedIn: { twoFactorEnabled: true, twoFactorMethods: ['totp'] } })
      q<HTMLButtonElement>('[data-testid="user-two-factor-reset"]')!.click()
      await flushPromises()
      expect(refusals).toEqual([
        { password: 'The password is not correct.' },
        { twoFactor: { methods: ['totp', 'recovery'], message: 'That code is not valid. Confirm with a code from your authenticator app or a recovery code.' } },
      ])
      expect(showToast).not.toHaveBeenCalled()
    })

    test('the limit after a code is said on the code, and before a code on the password', async () => {
      const limited = (detail: string, retry: string) => Object.assign(new Error('429'), { statusCode: 429, data: { title: 'An error occurred', status: 429, detail, reason: 'too_many_attempts' }, response: { headers: new Headers({ 'Retry-After': retry }) } })
      cwaFetch
        .mockRejectedValueOnce(limited('Too many two-factor attempts. Try again later.', '900'))
        .mockRejectedValueOnce(limited('Too many password attempts. Try again later.', '600'))
      const refusals: unknown[] = []
      mockConfirm.mockImplementation(async ({ password }) => {
        refusals.push(await password.submit('my-own-password', '000000'), await password.submit('my-own-password'))
        return false
      })
      await setup(withTwoFactor, { signedIn: { twoFactorEnabled: true, twoFactorMethods: ['totp'] } })
      q<HTMLButtonElement>('[data-testid="user-two-factor-reset"]')!.click()
      await flushPromises()
      expect(refusals).toEqual([
        { twoFactor: { methods: [], message: 'Too many wrong codes. Try again in 15 minutes.' } },
        { password: 'Too many wrong passwords. Try again in 10 minutes.' },
      ])
    })

    test('resetting yourself, refused by the API, says to turn it off instead', async () => {
      mockConfirm.mockResolvedValue(true)
      cwaFetch.mockRejectedValue(Object.assign(new Error('403'), { statusCode: 403, data: { reason: 'use_disable', detail: 'Turn off your own two-factor sign-in with your password and a second factor instead.' }, response: { headers: new Headers() } }))
      await setup(withTwoFactor)
      q<HTMLButtonElement>('[data-testid="user-two-factor-reset"]')!.click()
      await flushPromises()
      expect(showToast).toHaveBeenCalledWith({ tone: 'error', title: 'Two-factor sign-in wasn\'t reset.', description: 'You can\'t reset your own two-factor sign-in. Turn it off in My profile instead.' })
    })

    test('a cancelled confirm resets nothing; a refusal is said in a toast', async () => {
      mockConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
      cwaFetch.mockRejectedValue(Object.assign(new Error('403'), { statusCode: 403, data: { reason: 'cannot_manage_user', detail: 'You cannot manage this user.' }, response: { headers: new Headers() } }))
      await setup(withTwoFactor)
      q<HTMLButtonElement>('[data-testid="user-two-factor-reset"]')!.click()
      await flushPromises()
      expect(cwaFetch).not.toHaveBeenCalled()
      q<HTMLButtonElement>('[data-testid="user-two-factor-reset"]')!.click()
      await flushPromises()
      expect(showToast).toHaveBeenCalledWith({ tone: 'error', title: 'Two-factor sign-in wasn\'t reset.', description: 'You cannot manage this user.' })
    })

    test.each([
      ['for yourself', { ...withTwoFactor }, { signedInAs: userIri }, 'Manage your own two-factor sign-in in My profile.'],
      ['when it is off', { ...stored, twoFactorEnabled: false, twoFactorMethods: [] }, {}, 'Two-factor sign-in is off for this user.'],
    ])('can\'t be reset %s', async (_, user, opts, reason) => {
      await setup(user, opts)
      const button = q<HTMLButtonElement>('[data-testid="user-two-factor-reset"]')!
      expect(button.getAttribute('aria-disabled') === 'true' || button.disabled).toBe(true)
      expect(dialog().innerHTML).toContain(reason)
    })
  })

  describe('sessions (#614, #615)', () => {
    async function typeNumber(value: string) {
      await type('Inactivity time', value)
      fieldByLabel('Inactivity time')!.dispatchEvent(new Event('blur'))
      await flushPromises()
    }

    const withSessions = { ...stored, idleTimeoutMinutes: null, effectiveIdleTimeoutMinutes: 30, defaultIdleTimeoutMinutes: 30 }

    test('a user admin sets the inactivity time from 5 to 1440 minutes, empty for the site default, which it names', async () => {
      await setup(withSessions)
      const input = fieldByLabel('Inactivity time')!
      expect(input.value).toBe('')
      expect(fieldExplanation(input.closest('[data-cwa-field]')!, 'After this many minutes without using the admin, they\'re asked to sign in again. From 5 to 1440 (a day). Leave it empty for the site default. The site default for them is 30 minutes.')).toEqual({ info: true, line: false })
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('the time saves with the dialog\'s Save', async () => {
      const { updateResource } = await setup(withSessions)
      await typeNumber('90')
      await clickSave()
      expect(updateResource.mock.calls[0]![0].data).toEqual({ idleTimeoutMinutes: 90 })
    })

    test('a 422 is shown on the field', async () => {
      const { refuseWith422 } = await setup(withSessions)
      refuseWith422('idleTimeoutMinutes', 'This value should be between 5 and 1440.')
      await typeNumber('90')
      await clickSave()
      expect(errorOf('Inactivity time')).toBe('This value should be between 5 and 1440.')
    })

    test('there is no Sessions section when the API sends no idle times', async () => {
      await setup()
      expect(q('[data-testid="user-sessions"]')).toBeNull()
    })

    test('Sign out everywhere asks first in a danger confirm, then posts to the user\'s own endpoint as JSON and says it is done', async () => {
      mockConfirm.mockResolvedValue(true)
      cwaFetch.mockResolvedValue(undefined)
      await setup(withSessions)
      q<HTMLButtonElement>('[data-testid="user-sign-out-everywhere"]')!.click()
      await flushPromises()
      const asked = mockConfirm.mock.calls[0]![0]
      expect(asked).toMatchObject({ title: 'Sign “someone” out everywhere?', go: 'Sign out everywhere', tone: 'danger' })
      expect(asked.lines.map(({ text }: { text: string }) => text).join(' ')).toMatch(/ends every session they have.*Every assistant connected to their account is disconnected/s)
      expect(cwaFetch).toHaveBeenCalledExactlyOnceWith('/users/uuid-user/sign_out_everywhere', expect.objectContaining({ method: 'POST', headers: { 'content-type': 'application/json' }, body: {} }))
      expect(showToast).toHaveBeenCalledWith({ tone: 'success', title: 'someone is signed out everywhere' })
    })

    test('cancelled, it sends nothing', async () => {
      mockConfirm.mockResolvedValue(false)
      await setup(withSessions)
      q<HTMLButtonElement>('[data-testid="user-sign-out-everywhere"]')!.click()
      await flushPromises()
      expect(cwaFetch).not.toHaveBeenCalled()
    })

    test.each([
      [403, { reason: 'user_admin_required' }, 'Only a user admin can sign someone else out everywhere.'],
      [403, { reason: 'cannot_manage_user' }, 'You can\'t manage this user, so you can\'t sign them out.'],
      [404, {}, 'This user no longer exists. Reload the list.'],
      [500, {}, 'Something went wrong on the server. Nobody was signed out. Try again.'],
      [undefined, undefined, 'You\'re offline, or the site didn\'t answer. Nobody was signed out. Check your connection, then try again.'],
    ])('a %s refusal is said in words', async (statusCode, data, words) => {
      mockConfirm.mockResolvedValue(true)
      cwaFetch.mockRejectedValue(Object.assign(new Error('refused'), { statusCode, data }))
      await setup(withSessions)
      q<HTMLButtonElement>('[data-testid="user-sign-out-everywhere"]')!.click()
      await flushPromises()
      expect(showToast).toHaveBeenCalledExactlyOnceWith({ tone: 'error', title: 'someone wasn\'t signed out.', description: words })
    })

    test('is disabled for yourself, pointing to My profile', async () => {
      await setup(withSessions, { signedInAs: userIri })
      const button = q<HTMLButtonElement>('[data-testid="user-sign-out-everywhere"]')!
      expect(button.getAttribute('aria-disabled') === 'true' || button.disabled).toBe(true)
      expect(dialog().innerHTML).toContain('Sign yourself out everywhere from My profile.')
    })
  })

  describe('signing in with linked accounts only (#658)', () => {
    const withSso = { ...stored, ssoOnly: false }
    const ssoSwitch = () => q<HTMLElement>('[data-testid="user-sso-only"] [role="switch"]') ?? q<HTMLElement>('[data-testid="user-sso-only"][role="switch"]')
    const flip = async () => {
      ssoSwitch()!.click()
      await flushPromises()
    }

    test('is a switch only when the API sends it, which it does for user admins', async () => {
      await setup(withSso)
      expect(ssoSwitch()!.getAttribute('aria-checked')).toBe('false')
      expect(fieldExplanation(ssoSwitch()!.closest('[data-cwa-field]')!, 'Their password is deleted, so they can sign in only with an account they\'ve linked in My profile. Turning it off later needs a password reset.')).toEqual({ info: true, line: false })
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test.each([
      ['when the API does not send it', stored, {}],
      ['while adding a user', withSso, { adding: true }],
    ])('is not shown %s', async (_, user, opts) => {
      await setup(user, opts)
      expect(q('[data-testid="user-sso-only"]')).toBeNull()
    })

    test('can\'t be changed for yourself', async () => {
      await setup(withSso, { signedInAs: userIri })
      expect(ssoSwitch()!.getAttribute('aria-disabled') === 'true' || ssoSwitch()!.hasAttribute('disabled')).toBe(true)
      expect(dialog().innerHTML).toContain('You can\'t change this for your own account.')
    })

    const providers = (answer: unknown) => cwaFetch.mockImplementation(async (path: string) => {
      if (path !== '/sso/providers') {
        throw new Error(`Unexpected ${path}`)
      }
      if (answer instanceof Error) {
        throw answer
      }
      return answer
    })
    const SITE_PROVIDERS = { providers: [
      { id: 'google', name: 'Google', preset: 'google', startUrl: 'https://api.example.com/sso/google/start' },
      { id: 'acme', name: 'Acme sign-in', preset: 'oidc', startUrl: 'https://api.example.com/sso/acme/start' },
    ] }

    test('names the accounts they have linked beside the switch, by the labels the site gives its providers (api-components-bundle#673)', async () => {
      providers(SITE_PROVIDERS)
      await setup({ ...withSso, ssoProviders: ['google', 'acme'] })
      const field = ssoSwitch()!.closest('[data-cwa-field]')!
      expect(cwaFetch).toHaveBeenCalledExactlyOnceWith('/sso/providers', expect.anything())
      expect(field.textContent).toContain('Linked: Google, Acme sign-in')
      expect(ssoSwitch()!.getAttribute('aria-disabled') === 'true' || ssoSwitch()!.hasAttribute('disabled')).toBe(false)
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test.each([
      ['no longer offered', SITE_PROVIDERS, 'Linked: Google, okta'],
      ['unknown because the list failed', new Error('offline'), 'Linked: google, acme'],
    ])('a provider whose label is %s is named by its id', async (_, answer, text) => {
      providers(answer)
      await setup({ ...withSso, ssoProviders: answer instanceof Error ? ['google', 'acme'] : ['google', 'okta'] })
      expect(ssoSwitch()!.closest('[data-cwa-field]')!.textContent).toContain(text)
    })

    test('asks for the labels only when they have linked accounts', async () => {
      providers(SITE_PROVIDERS)
      await setup({ ...withSso, ssoProviders: [] })
      expect(cwaFetch).not.toHaveBeenCalled()
    })

    test('with nothing linked it can\'t be turned on, and says why', async () => {
      await setup({ ...withSso, ssoProviders: [] })
      expect(ssoSwitch()!.closest('[data-cwa-field]')!.textContent).toContain('No linked accounts')
      expect(ssoSwitch()!.getAttribute('aria-disabled') === 'true' || ssoSwitch()!.hasAttribute('disabled')).toBe(true)
      expect(dialog().innerHTML).toContain('They have no linked account yet. They can link one in My profile.')
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('with nothing linked but already on, it can still be turned off', async () => {
      await setup({ ...stored, ssoOnly: true, ssoProviders: [] })
      expect(ssoSwitch()!.getAttribute('aria-disabled') === 'true' || ssoSwitch()!.hasAttribute('disabled')).toBe(false)
    })

    test('turning it on asks with a danger confirm that says they are signed out and their password stops working, then saves it', async () => {
      mockConfirm.mockResolvedValue(true)
      const { updateResource } = await setup(withSso)
      await flip()
      await clickSave()
      expect(mockConfirm).toHaveBeenCalledTimes(1)
      const asked = mockConfirm.mock.calls[0]![0]
      expect(asked).toMatchObject({ title: 'Let “someone” sign in with linked accounts only?', go: 'Save and sign them out', tone: 'danger' })
      expect(asked.lines).toEqual([
        { text: 'They are signed out everywhere, and their password is deleted.', emphasis: 'strong' },
        { text: 'They can then sign in only with an account they have linked. Turning this off later doesn\'t bring the password back: they have to reset it.' },
      ])
      expect(updateResource).toHaveBeenCalledTimes(1)
      expect(updateResource.mock.calls[0]![0].data).toEqual({ ssoOnly: true })
    })

    test('a cancelled confirm saves nothing and keeps the switch as set', async () => {
      mockConfirm.mockResolvedValue(false)
      const { updateResource } = await setup(withSso)
      await flip()
      await clickSave()
      expect(updateResource).not.toHaveBeenCalled()
      expect(ssoSwitch()!.getAttribute('aria-checked')).toBe('true')
    })

    test('turning it off, or saving anything else, asks nothing', async () => {
      const { updateResource } = await setup({ ...stored, ssoOnly: true })
      await flip()
      await clickSave()
      expect(mockConfirm).not.toHaveBeenCalled()
      expect(updateResource.mock.calls[0]![0].data).toEqual({ ssoOnly: false })
    })

    test('a user with no linked account is refused on the switch, in the API\'s words', async () => {
      mockConfirm.mockResolvedValue(true)
      const { refuseWith422 } = await setup(withSso)
      refuseWith422('ssoOnly', 'Link a sign-in provider to this account before making it sign in only with one.')
      await flip()
      await clickSave()
      expect(q('[data-testid="user-sso-only"]')!.closest('[data-cwa-field]')?.textContent ?? q('[data-testid="user-sso-only"]')!.textContent).toContain('Link a sign-in provider to this account before making it sign in only with one.')
      expect(await axe(document.body)).toHaveNoViolations()
    })
  })

  describe('setting a password', () => {
    test('passwords that don\'t match show on Repeat password and send nothing', async () => {
      const { updateResource } = await setup()
      tab('Password').click()
      await flushPromises()

      await type('New password', 'one')
      await type('Repeat password', 'two')
      await clickSave()

      expect(updateResource).not.toHaveBeenCalled()
      expect(errorOf('Repeat password')).toBe('The passwords don\'t match.')
    })

    test('matching passwords send only `plainPassword`, as one change, and both fields empty afterwards', async () => {
      const { updateResource } = await setup()
      tab('Password').click()
      await flushPromises()

      await type('New password', 'secret')
      await type('Repeat password', 'secret')
      expect(shown(save())).toBe('Save 1 change')
      await clickSave()

      expect(updateResource).toHaveBeenCalledWith({ endpoint: userIri, data: { plainPassword: 'secret' }, onRequest: expect.any(Function) })
      expect(fieldByLabel('New password')!.value).toBe('')
      expect(fieldByLabel('Repeat password')!.value).toBe('')
    })
  })

  describe('password rules (#616)', () => {
    const rulesOf = (label: string) => {
      const ids = fieldByLabel(label)!.getAttribute('aria-describedby')?.split(' ') ?? []
      return ids.map(id => document.getElementById(id)!.querySelector('[data-testid="password-rules"]')).find(Boolean) ?? undefined
    }

    test.each([
      ['creating a user', true, 'Password'],
      ['the Password tab', false, 'New password'],
    ])('%s lists the rules under the new password alone, ticked off as it is typed', async (_, adding, label) => {
      await setup(stored, { adding })
      if (!adding) {
        tab('Password').click()
        await flushPromises()
      }
      await vi.waitFor(() => expect(rulesOf(label)).toBeTruthy())

      expect(qa('[data-testid="password-rules"]')).toHaveLength(1)
      expect(rulesOf('Repeat password')).toBeUndefined()
      expect(rulesOf(label)!.querySelector('[data-rule="min-length"]')!.getAttribute('data-met')).toBe('false')

      await type(label, 'a'.repeat(12))
      expect(rulesOf(label)!.querySelector('[data-rule="min-length"]')!.getAttribute('data-met')).toBe('true')
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('a password found in a data breach says so on New password, and one too short in the API\'s words', async () => {
      const { refuseWith422 } = await setup()
      tab('Password').click()
      await flushPromises()

      refuseWith422('plainPassword', 'This password has been leaked in a data breach, it must not be used. Please use another password.', { code: 'd9bcdbfe-a9d6-4bfa-a8ff-da5fd93e0f6d' })
      await type('New password', 'correct horse battery staple')
      await type('Repeat password', 'correct horse battery staple')
      await clickSave()
      expect(errorOf('New password')).toBe('This password has appeared in a data breach. Choose a different one.')
      expect(await axe(document.body)).toHaveNoViolations()

      refuseWith422('plainPassword', 'Use at least 12 characters.', { code: '9ff3fdc4-b214-49db-8718-39c315e33d45' })
      await type('New password', 'short')
      await type('Repeat password', 'short')
      await clickSave()
      expect(errorOf('New password')).toBe('Use at least 12 characters.')
    })
  })

  describe('email requests (#353)', () => {
    test('a pending email change can be cancelled, sending only the cleared address and none of the unsaved edits', async () => {
      const { updateResource } = await setup({ ...stored, newEmailAddress: 'new@example.com' })
      await type('Username', 'edited-but-not-saved')

      q<HTMLButtonElement>('[data-cancel-email-change]')!.click()
      await flushPromises()

      expect(updateResource).toHaveBeenCalledTimes(1)
      expect(updateResource).toHaveBeenCalledWith({
        endpoint: userIri,
        data: { newEmailAddress: null },
      })
      expect(fieldByLabel('Email')!.value).toBe('old@example.com')
    })

    test('the cancel sits beside the resend in the pending change notice', async () => {
      await setup({ ...stored, newEmailAddress: 'new@example.com' })

      const notice = q('[data-testid="user-pending-email"]')!
      expect(notice.textContent).toContain('new@example.com')
      expect(q('[data-cancel-email-change]')!.parentElement).toBe(q('[data-resend-email]')!.parentElement)
      expect(notice.contains(q('[data-cancel-email-change]'))).toBe(true)
    })

    test('resend asks for the new address while a change is pending, and the current one when unverified', async () => {
      const resend = resendState()
      await setup({ ...stored, newEmailAddress: 'new@example.com' })
      q<HTMLButtonElement>('[data-resend-email]')!.click()
      expect(resend.resendVerifyEmail).toHaveBeenCalledWith('someone', 'new')
    })

    test('an unverified address offers a resend for the current address and no cancel', async () => {
      const resend = resendState()
      await setup({ ...stored, emailAddressVerified: false })

      expect(q('[data-cancel-email-change]')).toBeNull()
      expect(q('[data-testid="user-unverified-email"]')?.textContent).toContain('Email not verified')
      q<HTMLButtonElement>('[data-resend-email]')!.click()
      expect(resend.resendVerifyEmail).toHaveBeenCalledWith('someone', 'current')
    })

    test('a verified address with nothing pending offers neither', async () => {
      await setup()

      expect(q('[data-resend-email]')).toBeNull()
      expect(q('[data-cancel-email-change]')).toBeNull()
    })

    test('a failed request says why', async () => {
      resendState({ error: 'A confirmation email was already sent. You can send another in 4 minutes.' })
      await setup({ ...stored, newEmailAddress: 'new@example.com' })

      expect(q('[data-email-request-error]')!.textContent?.trim()).toBe('A confirmation email was already sent. You can send another in 4 minutes.')
    })

    test('a sent email says so', async () => {
      resendState({ success: true })
      await setup({ ...stored, newEmailAddress: 'new@example.com' })

      expect(q('[data-email-request-sent]')!.textContent?.trim()).toBe('Verification email sent.')
    })

    test.each([
      ['a pending change', { newEmailAddress: 'new@example.com' }],
      ['an unverified address', { emailAddressVerified: false }],
    ])('while throttled, resending %s is disabled with a countdown', async (_, opts) => {
      const resend = resendState({ retryIn: 239 })
      await setup({ ...stored, ...opts })

      const button = q<HTMLButtonElement>('[data-resend-email]')!
      expect(button.getAttribute('aria-disabled')).toBe('true')
      expect(shown(button)).toBe('Resend verification email (3:59)')
      button.click()
      expect(resend.resendVerifyEmail).not.toHaveBeenCalled()
    })

    test('once the wait is over, resending is available again', async () => {
      await setup({ ...stored, newEmailAddress: 'new@example.com' })

      const button = q<HTMLButtonElement>('[data-resend-email]')!
      expect(button.getAttribute('aria-disabled')).toBeNull()
      expect(shown(button)).toBe('Resend verification email')
    })
  })

  describe('deleting', () => {
    test('is the Info tab\'s section before Forget, says the logs keep their entries without their name, and is confirmed by typing the user\'s email', async () => {
      mockConfirm.mockResolvedValue(true)
      const { deleteResource } = await setup()
      tab('Info').click()
      await flushPromises()

      const sections = qa('[data-tab="info"] section')
      expect(sections.at(-2)!.getAttribute('data-testid')).toBe('user-delete-section')
      expect(sections.at(-2)!.querySelector('h3')!.textContent?.trim()).toBe('Delete this user')
      expect(sections.at(-2)!.textContent).toContain('They can no longer sign in, and their account is removed. Their entries in the security log and change history stay, without their name.')
      expect(sections.at(-2)!.contains(q('[data-testid="user-delete"]'))).toBe(true)
      q<HTMLButtonElement>('[data-testid="user-delete"]')!.click()
      await flushPromises()

      expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({
        title: 'Delete “someone”?',
        lines: [{ text: 'This can\'t be undone.', emphasis: 'danger' }],
        go: 'Permanently delete',
        keep: 'Don\'t delete',
        typed: { noun: 'email', value: 'old@example.com' },
      }))
      expect(deleteResource).toHaveBeenCalledWith(expect.objectContaining({ endpoint: userIri }), true)
    })

    test('a cancelled confirm deletes nothing', async () => {
      mockConfirm.mockResolvedValue(false)
      const { deleteResource } = await setup()
      tab('Info').click()
      await flushPromises()
      q<HTMLButtonElement>('[data-testid="user-delete"]')!.click()
      await flushPromises()

      expect(deleteResource).not.toHaveBeenCalled()
    })
  })

  describe('accessibility', () => {
    test.each([
      ['idle', stored, async () => {}],
      ['unsaved', stored, async () => type('Username', 'renamed')],
      ['changing the email', stored, async () => type('Email', 'new@example.com')],
      ['a pending change', { ...stored, newEmailAddress: 'new@example.com' }, async () => {}],
      ['unverified', { ...stored, emailAddressVerified: false }, async () => {}],
      ['the password tab', stored, async () => {
        tab('Password').click()
        await flushPromises()
      }],
      ['the info tab', stored, async () => {
        tab('Info').click()
        await flushPromises()
      }],
    ])('has no axe violations: %s', async (_, user, act) => {
      await setup(user)
      await act()
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('has no axe violations with a refused password and a failed request', async () => {
      resendState({ error: 'The email couldn\'t be sent. Please try again.' })
      const { refuseWith422 } = await setup({ ...stored, newEmailAddress: 'pending@example.com' })
      refuseWith422('oldPassword', message)
      await type('Email', 'new@example.com')
      await type('Your current password', 'wrong')
      await clickSave()
      expect(errorOf('Your current password')).toBe(message)
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('has no axe violations while creating', async () => {
      await setup(stored, { adding: true })
      expect(await axe(document.body)).toHaveNoViolations()
    })
  })
})
