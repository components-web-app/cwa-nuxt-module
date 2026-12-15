// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import { axe } from '../../../../../../../test/utils/axe'
import { installWebAuthn } from '../../../../../../../test/utils/webauthn'
import type { FakeWebAuthn } from '../../../../../../../test/utils/webauthn'
import TwoFactorPage from './TwoFactorPage.vue'

let webAuthn: FakeWebAuthn | undefined

afterEach(() => {
  webAuthn?.restore()
  webAuthn = undefined
  document.body.innerHTML = ''
})

async function mountStep(props: Record<string, unknown> = {}) {
  const wrapper = mount(TwoFactorPage, {
    props: { methods: ['totp', 'recovery'], submitting: false, ...props },
    global: { stubs: { CwaLogo: { render: () => h('svg') } } },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

const codeInput = () => document.querySelector<HTMLInputElement>('input[name="code"]')
const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)

describe('the sign-in code step (#657)', () => {
  test('asks for the authenticator code as a 6-digit one-time code and submits it', async () => {
    const wrapper = await mountStep()
    expect(wrapper.get('h1').text()).toBe('Confirm it\'s you')
    expect(byTestId('two-factor-intro')!.textContent?.trim()).toBe('Enter the 6-digit code from your authenticator app.')
    expect(codeInput()!.getAttribute('autocomplete')).toBe('one-time-code')
    expect(codeInput()!.getAttribute('inputmode')).toBe('numeric')
    expect(document.querySelector(`label[for="${codeInput()!.id}"]`)?.textContent?.trim()).toBe('Authentication code')
    await wrapper.get('input[name="code"]').setValue('123456')
    expect(wrapper.emitted('update:code')).toEqual([['123456']])
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('verify')).toEqual([['code']])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('Use a recovery code switches the field to text, and back', async () => {
    const wrapper = await mountStep()
    await wrapper.get('[data-testid="two-factor-switch"]').trigger('click')
    expect(codeInput()!.getAttribute('inputmode')).toBe('text')
    expect(codeInput()!.getAttribute('autocomplete')).toBe('off')
    expect(document.querySelector(`label[for="${codeInput()!.id}"]`)?.textContent?.trim()).toBe('Recovery code')
    expect(byTestId('two-factor-switch')!.textContent?.trim()).toBe('Use your authenticator app')
    expect(await axe(document.body)).toHaveNoViolations()
    await wrapper.get('[data-testid="two-factor-switch"]').trigger('click')
    expect(codeInput()!.getAttribute('inputmode')).toBe('numeric')
  })

  test('without recovery codes there is no recovery link', async () => {
    await mountStep({ methods: ['totp'] })
    expect(byTestId('two-factor-switch')).toBeNull()
  })

  test('trusting the browser is offered for as many days as the API says, and not at all when it says none', async () => {
    const wrapper = await mountStep({ trustedDeviceDays: 14 })
    expect(wrapper.get('[data-testid="two-factor-trust"]').text()).toContain('Trust this browser for 14 days')
    await wrapper.get('[role="switch"]').trigger('click')
    expect(wrapper.emitted('update:trustDevice')).toEqual([[true]])
    wrapper.unmount()
    document.body.innerHTML = ''
    expect((await mountStep()).find('[data-testid="two-factor-trust"]').exists()).toBe(false)
  })

  test('Use a passkey shows only for an account with one, in a browser that has them', async () => {
    const without = await mountStep({ methods: ['totp', 'passkey'] })
    expect(without.find('[data-testid="two-factor-passkey"]').exists()).toBe(false)
    without.unmount()
    webAuthn = installWebAuthn()
    const noPasskey = await mountStep({ methods: ['totp'] })
    expect(noPasskey.find('[data-testid="two-factor-passkey"]').exists()).toBe(false)
    noPasskey.unmount()
    const wrapper = await mountStep({ methods: ['totp', 'passkey'] })
    await wrapper.get('[data-testid="two-factor-passkey"]').trigger('click')
    expect(wrapper.emitted('verify')).toEqual([['passkey']])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a refusal is shown in words', async () => {
    const wrapper = await mountStep({ error: 'That code is not valid.' })
    expect(wrapper.get('[data-testid="auth-error"]').text()).toContain('That code is not valid.')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('locked, it offers no field, no recovery code, no passkey and no Verify, only the way back', async () => {
    webAuthn = installWebAuthn()
    const wrapper = await mountStep({ methods: ['totp', 'passkey', 'recovery'], locked: true, error: 'Two-factor sign-in is blocked until 10/12/2026 09:30. An administrator can reset it sooner.' })
    expect(codeInput()).toBeNull()
    expect(byTestId('two-factor-switch')).toBeNull()
    expect(byTestId('two-factor-passkey')).toBeNull()
    expect(byTestId('two-factor-trust')).toBeNull()
    expect(wrapper.find('button[type="submit"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="auth-error"]').text()).toContain('An administrator can reset it sooner.')
    await wrapper.get('[data-testid="two-factor-restart"]').trigger('click')
    expect(wrapper.emitted('restart')).toHaveLength(1)
    expect(await axe(document.body)).toHaveNoViolations()
  })
})

describe('focus as the code step opens (#715)', () => {
  test('a step that replaced the password form takes focus on the code field', async () => {
    await mountStep({ takeFocus: true })
    expect(document.activeElement).toBe(codeInput())
  })

  test('a locked step, with no field, takes focus on its title', async () => {
    await mountStep({ takeFocus: true, locked: true })
    const title = document.querySelector('h1')!
    expect(document.activeElement).toBe(title)
    expect(title.getAttribute('tabindex')).toBe('-1')
  })

  test('a step the page opened on leaves focus where it was', async () => {
    await mountStep()
    expect(document.activeElement).toBe(document.body)
  })
})

describe('focus when the code step locks (#746)', () => {
  test('a code step that locks moves focus from the code field to the message that replaces it', async () => {
    const wrapper = await mountStep()
    codeInput()!.focus()
    await wrapper.setProps({ locked: true, error: 'Two-factor sign-in is blocked until 10/12/2026 09:30. An administrator can reset it sooner.' })
    await flushPromises()
    expect(codeInput()).toBeNull()
    const message = byTestId('auth-error')!
    expect(message.textContent).toContain('An administrator can reset it sooner.')
    expect(document.activeElement).toBe(message)
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a wrong code that does not lock leaves focus where it was', async () => {
    const wrapper = await mountStep()
    codeInput()!.focus()
    await wrapper.setProps({ error: 'Too many wrong codes. Try again in 15 minutes.' })
    await flushPromises()
    expect(document.activeElement).toBe(codeInput())
  })
})
