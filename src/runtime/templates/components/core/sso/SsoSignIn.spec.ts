// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { h } from 'vue'
import { axe } from '../../../../../../test/utils/axe'
import LoginPage from '../../main/auth/LoginPage.vue'
import SsoSignIn from './SsoSignIn.vue'

const { fetch } = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => ({ cwaFetch: { fetch } }) }))

const PROVIDERS = [
  { id: 'google', name: 'Google', preset: 'google', startUrl: 'https://api.example.com/_api/sso/google/start' },
  { id: 'microsoft', name: 'Microsoft', preset: 'microsoft', startUrl: 'https://api.example.com/_api/sso/microsoft/start' },
  { id: 'github', name: 'GitHub', preset: 'github', startUrl: 'https://api.example.com/_api/sso/github/start' },
]

async function mountLogin(redirect = '/', newTab = false) {
  const wrapper = mount(LoginPage, {
    props: { submitButtonText: 'Sign in', submitting: false, modelValue: { username: '', password: '' } },
    slots: { after: () => h(SsoSignIn, { redirect, newTab }) },
    global: { stubs: { CwaLogo: { render: () => h('svg') }, NuxtLink: RouterLinkStub } },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

const links = () => [...document.querySelectorAll<HTMLAnchorElement>('[data-testid="sso-sign-in"] a')]

beforeEach(() => {
  fetch.mockReset()
  sessionStorage.clear()
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('signing in with Google, Microsoft or GitHub (#658)', () => {
  test('each provider the API offers is a link to its start, asking to come back where the login page was going, below the password form', async () => {
    fetch.mockResolvedValue({ providers: PROVIDERS })
    await mountLogin('/_cwa/pages?page=2')
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/sso/providers', expect.objectContaining({ retry: 0 }))
    expect(links().map(link => link.textContent?.trim())).toEqual(['Sign in with Google', 'Sign in with Microsoft', 'Sign in with GitHub'])
    expect(links().map(link => link.href)).toEqual([
      'https://api.example.com/_api/sso/google/start?redirect=%2F_cwa%2Fpages%3Fpage%3D2',
      'https://api.example.com/_api/sso/microsoft/start?redirect=%2F_cwa%2Fpages%3Fpage%3D2',
      'https://api.example.com/_api/sso/github/start?redirect=%2F_cwa%2Fpages%3Fpage%3D2',
    ])
    expect(links().map(link => link.querySelector('svg')?.getAttribute('data-sso-logo'))).toEqual(['google', 'microsoft', 'github'])
    expect(links().every(link => link.querySelector('svg')?.getAttribute('aria-hidden') === 'true')).toBe(true)
    const form = document.querySelector('form')!
    expect(form.contains(links()[0]!)).toBe(false)
    expect(form.compareDocumentPosition(links()[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('asked to keep the page it is on, each provider opens in a new tab and says so to a screen reader', async () => {
    fetch.mockResolvedValue({ providers: PROVIDERS })
    await mountLogin('/page', true)
    expect(links().map(link => [link.target, link.rel])).toEqual(PROVIDERS.map(() => ['_blank', 'noopener']))
    expect(links()[0]!.textContent?.trim()).toBe('Sign in with Google (opens a new tab)')
    expect(links()[0]!.querySelector('.cwa\\:sr-only')?.textContent).toBe(' (opens a new tab)')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('otherwise a provider opens in the same tab', async () => {
    fetch.mockResolvedValue({ providers: PROVIDERS })
    await mountLogin('/page')
    expect(links().every(link => !link.hasAttribute('target') && !link.hasAttribute('rel'))).toBe(true)
  })

  test('choosing a provider remembers its name, so a refusal on the way back can name it', async () => {
    fetch.mockResolvedValue({ providers: PROVIDERS })
    await mountLogin()
    links()[2]!.addEventListener('click', event => event.preventDefault())
    links()[2]!.click()
    expect(sessionStorage.getItem('cwa_sso_provider')).toBe('GitHub')
  })

  test.each([
    ['an empty list', { providers: [] }],
    ['a failed request', new Error('offline')],
    ['an answer that is not a list', { providers: 'google' }],
  ])('%s shows nothing at all', async (_, answer) => {
    answer instanceof Error ? fetch.mockRejectedValue(answer) : fetch.mockResolvedValue(answer)
    await mountLogin()
    expect(document.querySelector('[data-testid="sso-sign-in"]')).toBeNull()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a provider whose look the module does not know, or whose start is not a web address, is left out', async () => {
    fetch.mockResolvedValue({ providers: [{ ...PROVIDERS[0], id: 'okta', preset: 'okta' }, { ...PROVIDERS[1], startUrl: 'javascript:alert(1)' }, PROVIDERS[2]] })
    await mountLogin()
    expect(links().map(link => link.textContent?.trim())).toEqual(['Sign in with GitHub'])
  })
})
