// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import SessionSettings from './SessionSettings.vue'
import { axe } from '../../../../../../test/utils/axe'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import { formSurfaceKey } from '#cwa/templates/components/core/ui/field-keys'
import * as cwaComposable from '#cwa/composables/public/cwa'
import type { CwaUser } from '#cwa/storage/stores/auth/state'

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  show: vi.fn(),
  write: vi.fn(),
  navigateTo: vi.fn(),
  stop: vi.fn(),
}))
vi.mock('#cwa/composables/public/cwa-confirm', () => ({ useCwaConfirm: () => mocks.confirm }))
vi.mock('#cwa/composables/public/cwa-toast', () => ({ useCwaToast: () => ({ show: mocks.show, dismiss: vi.fn() }) }))
vi.mock('#cwa/admin/account/own-user-write', () => ({ writeOwnUser: mocks.write }))
vi.mock('#cwa/admin/account/session-lock', () => ({ sessionLock: () => ({ stop: mocks.stop }) }))
vi.mock('#build/cwa-login-path', () => ({ loginPath: '/sign-in' }))
vi.mock('#app/composables/router', async importOriginal => ({ ...await importOriginal<object>(), navigateTo: mocks.navigateTo }))

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.restoreAllMocks()
  Object.values(mocks).forEach(mock => mock.mockReset())
})

function setup(user: Partial<CwaUser>, roles: string[] = ['ROLE_CMS_ADMIN'], fetch = vi.fn().mockResolvedValue(undefined)) {
  const refreshUser = vi.fn().mockResolvedValue(undefined)
  const $cwa = { cwaFetch: { fetch }, auth: { hasRole: (role: string) => roles.includes(role), refreshUser } }
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => $cwa as never)
  const account = ref({ '@id': '/users/1', 'username': 'admin', ...user } as CwaUser)
  const wrapper = mount(defineComponent(() => () => h(SessionSettings, { 'account': account.value, 'onUpdate:account': (next: CwaUser) => {
    account.value = next
  } })), { attachTo: document.body, global: { provide: { [formSurfaceKey as symbol]: { unsaved: () => false, register: () => () => {} } } } })
  const select = () => wrapper.findComponent(CwaUiSelect)
  return { wrapper, account, fetch, refreshUser, select, labels: () => (select().props('options') as { label: string }[]).map(({ label }) => label), choose: async (value: string) => {
    (select().props('model') as { model: { value: string } }).model.value = value
    await flushPromises()
  } }
}

describe('the Inactivity setting (#614)', () => {
  test('offers the site default first, then times up to that default, and shows the saved choice', async () => {
    const { labels, select } = setup({ idleTimeoutMinutes: 15, effectiveIdleTimeoutMinutes: 15, defaultIdleTimeoutMinutes: 30 })
    expect(labels()).toEqual(['Site default (30 minutes)', '5 minutes', '10 minutes', '15 minutes', '30 minutes'])
    expect((select().props('model') as { model: { value: string } }).model.value).toBe('15')
    expect(select().props('info')).toContain('You can choose up to 30 minutes.')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('with no site limit the default is "no time limit" and every time up to a day is offered', () => {
    const { labels } = setup({ idleTimeoutMinutes: null, effectiveIdleTimeoutMinutes: null, defaultIdleTimeoutMinutes: null })
    expect(labels()[0]).toBe('Site default: no time limit')
    expect(labels().at(-1)).toBe('1 day')
  })

  test('a user admin may only shorten it for themselves too', () => {
    const { labels } = setup({ idleTimeoutMinutes: null, effectiveIdleTimeoutMinutes: 30, defaultIdleTimeoutMinutes: 30 }, ['ROLE_USER_ADMIN'])
    expect(labels().at(-1)).toBe('30 minutes')
  })

  test('without the default from the API, the time in force stands for it while nothing is chosen', () => {
    const { labels } = setup({ idleTimeoutMinutes: null, effectiveIdleTimeoutMinutes: 60 })
    expect(labels()).toEqual(['Site default (1 hour)', '5 minutes', '10 minutes', '15 minutes', '30 minutes', '1 hour'])
  })

  test('without the default from the API and with a time chosen, the limit is unknown and it says so', () => {
    const { labels, select } = setup({ idleTimeoutMinutes: 15, effectiveIdleTimeoutMinutes: 15 })
    expect(labels()[0]).toBe('Site default')
    expect(labels().at(-1)).toBe('1 day')
    expect(select().props('info')).toContain('isn\'t known here')
  })

  test('is not offered by an API that has no idle times', () => {
    const { wrapper } = setup({})
    expect(wrapper.find('[data-testid="account-inactivity"]').exists()).toBe(false)
  })

  test('choosing a time saves it on the user and refreshes the session\'s user, so the lock follows it', async () => {
    const { choose, refreshUser, account } = setup({ idleTimeoutMinutes: null, effectiveIdleTimeoutMinutes: 30, defaultIdleTimeoutMinutes: 30 })
    mocks.write.mockResolvedValue({ user: { idleTimeoutMinutes: 10, effectiveIdleTimeoutMinutes: 10 }, fieldErrors: {} })
    await choose('10')
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith(expect.anything(), { idleTimeoutMinutes: 10 }, ['idleTimeoutMinutes'])
    expect(account.value).toMatchObject({ idleTimeoutMinutes: 10, effectiveIdleTimeoutMinutes: 10 })
    expect(refreshUser).toHaveBeenCalledOnce()
  })

  test('"Site default" saves null', async () => {
    const { choose } = setup({ idleTimeoutMinutes: 10, effectiveIdleTimeoutMinutes: 10, defaultIdleTimeoutMinutes: 30 })
    mocks.write.mockResolvedValue({ user: { idleTimeoutMinutes: null, effectiveIdleTimeoutMinutes: 30 }, fieldErrors: {} })
    await choose('default')
    expect(mocks.write.mock.calls[0][1]).toEqual({ idleTimeoutMinutes: null })
  })

  test('a 422 is shown on the field, and nothing else is changed', async () => {
    const { choose, select, refreshUser, account } = setup({ idleTimeoutMinutes: null, effectiveIdleTimeoutMinutes: 30, defaultIdleTimeoutMinutes: 30 })
    mocks.write.mockResolvedValue({ fieldErrors: { idleTimeoutMinutes: 'This value should be 30 or less.' } })
    await choose('30')
    expect((select().props('model') as { state: { value: unknown } }).state.value).toMatchObject({ status: 'error', error: { message: 'This value should be 30 or less.' } })
    expect(document.body.textContent).toContain('This value should be 30 or less.')
    expect(account.value.idleTimeoutMinutes).toBeNull()
    expect(refreshUser).not.toHaveBeenCalled()
    expect(mocks.show).not.toHaveBeenCalled()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('any other failure is a toast', async () => {
    const { choose } = setup({ idleTimeoutMinutes: null, effectiveIdleTimeoutMinutes: 30, defaultIdleTimeoutMinutes: 30 })
    mocks.write.mockResolvedValue({ fieldErrors: {}, failure: 'The server is down.' })
    await choose('10')
    expect(mocks.show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tone: 'error', description: 'The server is down.' }))
  })
})

describe('Sign out everywhere on My profile (#615)', () => {
  test('asks first, in a danger confirm that says it ends every session, this browser\'s too, and disconnects every assistant', async () => {
    const { wrapper, fetch } = setup({})
    mocks.confirm.mockResolvedValue(false)
    await wrapper.get('[data-testid="account-sign-out-everywhere-button"]').trigger('click')
    await flushPromises()
    const options = mocks.confirm.mock.calls[0][0]
    expect(options).toMatchObject({ title: 'Sign out everywhere?', go: 'Sign out everywhere', tone: 'danger' })
    expect(options.lines.map(({ text }: { text: string }) => text).join(' ')).toMatch(/ends every session you have.*this one included.*Every assistant connected to your account is disconnected/s)
    expect(fetch).not.toHaveBeenCalled()
  })

  test('confirmed, it posts to /me/sign_out_everywhere as JSON, stops the lock, ends the session here and lands on sign-in', async () => {
    const { wrapper, fetch, refreshUser } = setup({})
    mocks.confirm.mockResolvedValue(true)
    await wrapper.get('[data-testid="account-sign-out-everywhere-button"]').trigger('click')
    await flushPromises()
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/me/sign_out_everywhere', expect.objectContaining({ method: 'POST', headers: { 'content-type': 'application/json' }, body: {} }))
    expect(mocks.stop).toHaveBeenCalledOnce()
    expect(refreshUser).toHaveBeenCalledOnce()
    expect(mocks.stop.mock.invocationCallOrder[0]).toBeLessThan(refreshUser.mock.invocationCallOrder[0]!)
    expect(mocks.navigateTo).toHaveBeenCalledExactlyOnceWith('/sign-in', { replace: true })
  })

  test('a failure says nobody was signed out and stays', async () => {
    const { wrapper, refreshUser } = setup({}, undefined, vi.fn().mockRejectedValue(Object.assign(new Error('x'), { statusCode: 500 })))
    mocks.confirm.mockResolvedValue(true)
    await wrapper.get('[data-testid="account-sign-out-everywhere-button"]').trigger('click')
    await flushPromises()
    expect(mocks.show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tone: 'error', description: expect.stringContaining('Nobody was signed out') }))
    expect(refreshUser).not.toHaveBeenCalled()
    expect(mocks.navigateTo).not.toHaveBeenCalled()
  })
})
