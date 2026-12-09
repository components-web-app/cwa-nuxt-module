// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import { createFetchError } from 'ofetch'
import { axe } from '../../../../../../test/utils/axe'
import TwoFactorSetupPage from './TwoFactorSetupPage.vue'

const fetch = vi.hoisted(() => vi.fn())
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => ({ cwaFetch: { fetch } }) }))

const URI = 'otpauth://totp/Example:admin?secret=JBSWY3DPEHPK3PXP&issuer=Example'

function refused(status: number, data: unknown, headers: Record<string, string> = {}) {
  return createFetchError({ request: '/2fa/totp/confirm', options: {}, response: Object.assign(new Response(null, { status, headers }), { _data: data }) } as any)
}

afterEach(() => {
  fetch.mockReset()
  document.body.innerHTML = ''
})

async function mountSetup() {
  const wrapper = mount(TwoFactorSetupPage, { global: { stubs: { CwaLogo: { render: () => h('svg') } } }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

describe('setting up two-factor sign-in after the password (#657)', () => {
  test('asks the API for a key with the enrolment cookie alone, shows it, and turns it on with the first code', async () => {
    fetch.mockResolvedValueOnce({ otpauthUri: URI }).mockResolvedValueOnce({ recoveryCodes: ['AAAA-BBBB', 'CCCC-DDDD'] })
    const wrapper = await mountSetup()
    expect(fetch).toHaveBeenNthCalledWith(1, '/2fa/totp', expect.objectContaining({ method: 'POST', body: {} }))
    expect(wrapper.get('h1').text()).toBe('Set up two-factor sign-in')
    expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
    expect(await axe(document.body)).toHaveNoViolations()

    await wrapper.get('input[name="code"]').setValue('123456')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(fetch).toHaveBeenNthCalledWith(2, '/2fa/totp/confirm', expect.objectContaining({ body: { code: '123456' } }))
    expect(wrapper.get('h1').text()).toBe('Save your recovery codes')
    expect(wrapper.findAll('[data-testid="recovery-code"]').map(item => item.text())).toEqual(['AAAA-BBBB', 'CCCC-DDDD'])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('Continue waits until the codes are marked as saved, then finishes', async () => {
    fetch.mockResolvedValueOnce({ otpauthUri: URI }).mockResolvedValueOnce({ recoveryCodes: ['AAAA-BBBB'] })
    const wrapper = await mountSetup()
    await wrapper.get('input[name="code"]').setValue('123456')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('done')).toBeUndefined()
    expect(wrapper.get('[data-testid="auth-error"]').text()).toContain('Save your recovery codes, then confirm you have.')
    await wrapper.get('[data-testid="two-factor-codes-saved"] [role="switch"]').trigger('click')
    expect(wrapper.find('[data-testid="auth-error"]').exists()).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('done')).toHaveLength(1)
  })

  test('a wrong first code stays on the key with the reason on the field', async () => {
    fetch.mockResolvedValueOnce({ otpauthUri: URI }).mockRejectedValueOnce(refused(422, { violations: [{ propertyPath: 'code', message: 'That code is not valid. Enter the code your authenticator app shows now.' }] }))
    const wrapper = await mountSetup()
    await wrapper.get('input[name="code"]').setValue('000000')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('input[name="code"]').attributes('aria-invalid')).toBe('true')
    expect(wrapper.text()).toContain('That code is not valid. Enter the code your authenticator app shows now.')
    expect(wrapper.find('[data-testid="totp-qr"]').exists()).toBe(true)
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('too many wrong first codes says so, and how long to wait', async () => {
    fetch.mockResolvedValueOnce({ otpauthUri: URI }).mockRejectedValueOnce(refused(429, { title: 'An error occurred', status: 429, detail: 'Too many two-factor attempts. Try again later.', reason: 'too_many_attempts' }, { 'Retry-After': '900' }))
    const wrapper = await mountSetup()
    await wrapper.get('input[name="code"]').setValue('000000')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-testid="auth-error"]').text()).toContain('Too many wrong codes. Try again in 15 minutes.')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an expired setup says to sign in again and offers the way back', async () => {
    fetch.mockRejectedValueOnce(refused(401, { detail: 'Sign in to manage two-factor sign-in.' }))
    const wrapper = await mountSetup()
    expect(wrapper.get('[data-testid="auth-error"]').text()).toContain('Your sign-in has expired. Sign in again.')
    expect(wrapper.find('button[type="submit"]').exists()).toBe(false)
    await wrapper.get('[data-testid="two-factor-restart"]').trigger('click')
    expect(wrapper.emitted('restart')).toHaveLength(1)
    expect(await axe(document.body)).toHaveNoViolations()
  })
})
