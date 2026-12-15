// @vitest-environment nuxt
import { describe, expect, test, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { h } from 'vue'
import { axe } from '../../../test/utils/axe'
import SignIn from '../../runtime/templates/components/main/SignIn.vue'
import LoginPage from './login.vue'

vi.mock('#cwa/composables/public/cwa', () => ({ useCwa: () => ({ auth: {}, cwaFetch: { fetch: vi.fn().mockResolvedValue({ providers: [] }) } }) }))

describe('the module\'s login page', () => {
  test('is <CwaSignIn /> in the module\'s own page, under the CWA logo in a main landmark', async () => {
    const wrapper = mount(LoginPage, {
      global: { stubs: { NuxtLink: RouterLinkStub, CwaLogo: { render: () => h('svg', { 'data-testid': 'logo' }) } } },
      attachTo: document.body,
    })
    await flushPromises()
    expect(wrapper.findComponent(SignIn).exists()).toBe(true)
    const card = document.querySelector('[data-testid="auth-card"]')!
    expect(document.querySelectorAll('main')).toHaveLength(1)
    expect(card.parentElement!.tagName).toBe('MAIN')
    expect(document.querySelector('[data-testid="logo"]')!.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(await axe(document.body)).toHaveNoViolations()
    wrapper.unmount()
  })
})
