// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import ConnectPage from './connect.vue'
import { axe } from '../../../../test/utils/axe'
import { useRouter } from '#app/composables/router'
import * as cwaComposable from '#cwa/composables/public/cwa'
import { resolveRedirectTarget } from '#cwa/api/auth/login-redirect'
import { httpError } from '../../../../test/utils/http-error'

const { navigateTo, route, confirm, ready, reauthenticate, showLanding } = vi.hoisted(() => ({ navigateTo: vi.fn(), route: { path: '/_cwa/connect', query: {} as Record<string, unknown> }, confirm: vi.fn(), ready: vi.fn(async () => true), reauthenticate: vi.fn(async () => false), showLanding: vi.fn() }))
mockNuxtImport('navigateTo', () => navigateTo)
vi.mock('#cwa/composables/public/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/sso-step-up', () => ({ useSsoStepUp: () => ({ ready, reauthenticate, showLanding }) }))
mockNuxtImport('useRoute', () => () => route)

enableAutoUnmount(afterEach)

const ME = { '@id': '/_/users/1', 'username': 'editor' }
const OTHER = { '@id': '/_/users/2', 'username': 'someone-else' }
const request = {
  id: 'abc-1',
  status: 'pending',
  clientName: 'Helpful Assistant',
  clientHost: 'assistant.example',
  redirectHost: 'callback.example',
  redirectUri: 'https://callback.example/oauth/done?client=helper',
  permissions: ['content:read', 'content:draft'],
  liveChangesOffered: false,
  expiresAt: '2026-12-08T12:00:00+00:00',
  csrfToken: 'token-1',
}
const REDIRECT = 'https://callback.example/done?code=1'

let replace: ReturnType<typeof vi.spyOn>
let reload: ReturnType<typeof vi.spyOn>
let now = 0

type Answer = unknown | (() => unknown)

async function setup({ me = [ME], read = [request], decision = [{ redirectUrl: REDIRECT }], query = { request: 'abc-1' }, wait = 1000 }: { me?: Answer[], read?: Answer[], decision?: Answer[], query?: Record<string, unknown>, wait?: number } = {}) {
  route.query = query
  const answers = { me: [...me], read: [...read], decision: [...decision] }
  const fetch = vi.fn(async (path: string, _options?: any) => {
    const left = answers[path === '/me' ? 'me' : path.endsWith('/decision') ? 'decision' : 'read']
    const answer = left.length > 1 ? left.shift() : left[0]
    const value = typeof answer === 'function' ? await answer() : answer
    if (value instanceof Error) {
      throw value
    }
    return value
  })
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({ cwaFetch: { fetch } }) as never)
  const wrapper = mount(ConnectPage, { attachTo: document.body })
  await flushPromises()
  now += wait
  return {
    wrapper,
    fetch,
    state: () => wrapper.get('[data-testid="assistant-connect"]').attributes('data-state'),
    decisions: () => fetch.mock.calls.filter(([path]) => path.endsWith('/decision')).map(([, options]) => options.body),
    reads: () => fetch.mock.calls.filter(([path]) => path.endsWith('/abc-1')).length,
    async press(name: string) {
      await wrapper.get(`[data-testid="assistant-${name}"]`).trigger('click')
      await flushPromises()
    },
  }
}

beforeEach(() => {
  navigateTo.mockReset()
  confirm.mockReset()
  ready.mockClear()
  ready.mockResolvedValue(true)
  reauthenticate.mockClear()
  showLanding.mockClear()
  now = 10000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.spyOn(performance, 'getEntriesByType').mockImplementation(() => [{ name: window.location.href }] as never)
  replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {})
  reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('what the page says', () => {
  test('who asks, where the answer goes, who is signed in, what it may do and what it cannot', async () => {
    const { wrapper, decisions } = await setup()

    expect(wrapper.get('[data-testid="assistant-redirect-host"]').text()).toBe('callback.example')
    const uri = wrapper.get('[data-testid="assistant-redirect-uri"]')
    expect(uri.text()).toBe('https://callback.example/oauth/done?client=helper')
    expect(uri.find('bdi').exists()).toBe(true)
    expect(uri.classes()).toEqual(expect.arrayContaining(['cwa:break-all', 'cwa:font-mono']))
    expect(wrapper.find('[role="switch"]').exists()).toBe(false)
    for (const text of ['Helpful Assistant', 'assistant.example', 'editor', 'Read this site\'s content, including drafts and pages that aren\'t live', 'Make changes as drafts', 'It can\'t publish or delete anything.', 'Only allow this if you just started connecting an assistant yourself.']) {
      expect(wrapper.text()).toContain(text)
    }
    expect(wrapper.text()).not.toContain('an app on this computer')
    expect(decisions()).toEqual([])
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('an app on this computer is called that', async () => {
    const { wrapper } = await setup({ read: [{ ...request, redirectHost: '127.0.0.1:5123' }] })
    expect(wrapper.text()).toContain('an app on this computer')
  })

  test('an unknown permission shows its raw name, and then nothing is promised about publishing', async () => {
    const { wrapper } = await setup({ read: [{ ...request, permissions: ['content:read', 'content:publish', 'constructor'] }] })
    expect(wrapper.findAll('[data-testid="assistant-permissions"] li').map(item => item.text()).slice(1)).toEqual(['content:publish', 'constructor'])
    expect(wrapper.text()).not.toContain('It can\'t publish')
  })

  test('every value is text, never HTML or a link', async () => {
    const html = '<a href="https://evil.example"><img src=x></a>'
    const { wrapper } = await setup({ me: [{ ...ME, username: html }], read: [{ ...request, clientName: html, clientHost: html, redirectHost: html, redirectUri: html, permissions: [html] }] })
    expect(wrapper.find('a, img').exists()).toBe(false)
    expect(wrapper.text().split(html)).toHaveLength(7)
  })
})

describe('answering', () => {
  test('nothing is allowed on load, and the heading has the focus, so Enter does nothing', async () => {
    const { wrapper, decisions } = await setup()
    expect(document.activeElement).toBe(wrapper.get('h1').element)
    expect(wrapper.find('form, [autofocus], [type="submit"]').exists()).toBe(false)
    expect(decisions()).toEqual([])
  })

  test.each([['allow', true], ['cancel', false]])('%s sends one answer and goes where it says', async (button, approved) => {
    const { press, decisions } = await setup()
    await press(button as string)
    await press(button as string)
    expect(decisions()).toEqual([{ approved, csrfToken: 'token-1' }])
    expect(replace.mock.calls).toEqual([[REDIRECT]])
  })

  test('two presses at once, or Cancel after Allow, send one answer', async () => {
    const { wrapper, decisions } = await setup()
    const allow = wrapper.get<HTMLElement>('[data-testid="assistant-allow"]').element
    allow.click()
    allow.click()
    wrapper.get<HTMLElement>('[data-testid="assistant-cancel"]').element.click()
    await flushPromises()
    expect(decisions()).toEqual([{ approved: true, csrfToken: 'token-1' }])
  })

  test('a click meant for another window allows nothing: Allow waits a moment after the page shows or gets the focus', async () => {
    const { wrapper, press, decisions } = await setup({ wait: 100 })
    await press('allow')
    expect(decisions()).toEqual([])
    expect(wrapper.get('[data-testid="assistant-notice"]').text()).toBe('Check the details, then press Allow again.')

    now += 1000
    window.dispatchEvent(new Event('focus'))
    await press('allow')
    expect(decisions()).toEqual([])

    now += 1000
    await press('allow')
    expect(decisions()).toHaveLength(1)
  })

  test.each(['https://evil.example/', 'javascript:alert(1)', 'http://callback.example/', undefined])('it never goes to %s, and says so', async (redirectUrl) => {
    const { wrapper, press, state } = await setup({ decision: [{ redirectUrl }] })
    await press('allow')
    expect(replace).not.toHaveBeenCalled()
    expect(state()).toBe('unsafe')
    expect(wrapper.text()).toContain('callback.example')
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test.each([undefined, 415, 422, 500])('a failed answer (%s) is kept for Retry, which sends it once more', async (status) => {
    const { wrapper, press, decisions } = await setup({ decision: [httpError(status), { redirectUrl: REDIRECT }] })
    await press('cancel')
    expect(wrapper.get('[data-testid="assistant-failed"]').text()).toContain('Your answer couldn\'t be sent.')
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
    expect(decisions()).toHaveLength(1)
    await press('retry')
    expect(decisions()).toEqual([{ approved: false, csrfToken: 'token-1' }, { approved: false, csrfToken: 'token-1' }])
    expect(replace).toHaveBeenCalledTimes(1)
  })

  test('a token read for someone else is never sent: the request is read again for the new user, who answers for themselves', async () => {
    const { wrapper, press, decisions, reads } = await setup({ me: [ME, OTHER], read: [request, { ...request, csrfToken: 'token-2' }] })
    await press('allow')
    expect(decisions()).toEqual([])
    expect(reads()).toBe(2)
    expect(wrapper.text()).toContain('someone-else')
    expect(wrapper.get('[data-testid="assistant-notice"]').text()).toContain('signed in as someone else now')

    now += 1000
    await press('allow')
    expect(decisions()).toEqual([{ approved: true, csrfToken: 'token-2' }])
  })

  test('an answer refused for its token (403 csrf) reads the request again and asks again, sending nothing by itself', async () => {
    const { press, decisions, reads, state } = await setup({ decision: [httpError(403, { status: 403, reason: 'csrf' })] })
    await press('allow')
    expect(decisions()).toHaveLength(1)
    expect(reads()).toBe(2)
    expect(state()).toBe('ready')
  })

  test('a request answered elsewhere meanwhile cannot be used', async () => {
    const { press, state } = await setup({ decision: [httpError(404)] })
    await press('allow')
    expect(state()).toBe('expired')
  })

  test('a session that ended before the press goes to the login page with nothing sent', async () => {
    const { press, decisions } = await setup({ me: [ME, httpError(401)] })
    await press('allow')
    expect(decisions()).toEqual([])
    expect(navigateTo).toHaveBeenCalledTimes(1)
  })
})

describe('live changes', () => {
  const offered = { ...request, liveChangesOffered: true }
  const LIVE = 'Make live changes: publish, schedule, make hidden pages live, move, reorder and add components on live pages, and edit components that have no draft'
  const wrongPassword = httpError(422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] })

  function confirmWith(...passwords: string[]) {
    confirm.mockImplementation(async ({ password }) => {
      for (const typed of passwords) {
        if (await password.submit(typed) === undefined) {
          return true
        }
      }
      return false
    })
  }

  async function switchLive(wrapper: Awaited<ReturnType<typeof setup>>['wrapper']) {
    await wrapper.get('[role="switch"]').trigger('click')
    await flushPromises()
  }

  const isOn = (wrapper: Awaited<ReturnType<typeof setup>>['wrapper']) => wrapper.get('[role="switch"]').attributes('aria-checked') === 'true'

  test('the switch shows only when the API offers it, off, and says in plain words what it allows and that it never deletes', async () => {
    const { wrapper } = await setup({ read: [offered] })
    expect(isOn(wrapper)).toBe(false)
    expect(wrapper.get('[data-testid="assistant-live"]').text()).toContain('publish, schedule, make hidden pages live, move, reorder and add components on live pages, and edit components that have no draft')
    expect(wrapper.get('[data-testid="assistant-live"]').text()).toContain('It can never delete anything.')
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('for someone who cannot publish the switch is off and disabled, saying who can turn it on, and asks nothing (#634)', async () => {
    const { wrapper } = await setup({ me: [{ ...ME, canPublish: false }], read: [offered] })
    const toggle = wrapper.get('[role="switch"]')
    expect(isOn(wrapper)).toBe(false)
    expect(toggle.attributes('disabled')).toBeDefined()
    expect(document.getElementById(toggle.attributes('aria-describedby')!.split(' ')[0]!)?.textContent).toBe('Someone who can publish needs to do this.')
    await switchLive(wrapper)
    expect(isOn(wrapper)).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  describe('for someone who signs in only with linked accounts (#658)', () => {
    const SSO_ONLY = { ...ME, ssoOnly: true }

    test('coming back from signing in again is shown on this page', async () => {
      await setup({ me: [SSO_ONLY], read: [offered] })
      expect(showLanding).toHaveBeenCalledOnce()
    })

    test('switching it on sends them to sign in again first, and asks nothing until they have', async () => {
      ready.mockResolvedValue(false)
      const { wrapper } = await setup({ me: [SSO_ONLY], read: [offered] })
      await switchLive(wrapper)
      expect(ready).toHaveBeenCalledExactlyOnceWith({ button: 'Live changes' }, SSO_ONLY)
      expect(confirm).not.toHaveBeenCalled()
      expect(isOn(wrapper)).toBe(false)
    })

    test('once they have, the dialog asks for no password, and the switch goes on', async () => {
      confirmWith('')
      const { wrapper, press, decisions } = await setup({ me: [SSO_ONLY], read: [offered] })
      await switchLive(wrapper)
      expect(confirm.mock.calls[0]![0].password.given).toBe('')
      expect(isOn(wrapper)).toBe(true)
      await press('allow')
      expect(decisions()).toEqual([{ approved: true, csrfToken: 'token-1', liveChanges: true, password: '' }])
    })

    test('a sign-in again that ran out before Allow sends them to sign in again, with live changes off and nothing else asked', async () => {
      confirmWith('')
      const { wrapper, press } = await setup({ me: [SSO_ONLY], read: [offered], decision: [httpError(403, { reason: 'sso_reauthentication_required' })] })
      await switchLive(wrapper)
      await press('allow')
      expect(reauthenticate).toHaveBeenCalledExactlyOnceWith({ button: 'Live changes' })
      expect(confirm).toHaveBeenCalledOnce()
      expect(isOn(wrapper)).toBe(false)
      expect(wrapper.get('[data-testid="assistant-notice"]').text()).toBe('Live changes are off. Press Allow to connect it without them.')
      expect(replace).not.toHaveBeenCalled()
    })
  })

  test('switching it on asks first, with a warning and the password; kept off, it stays off', async () => {
    confirm.mockResolvedValue(false)
    const { wrapper } = await setup({ read: [offered] })
    await switchLive(wrapper)
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Let “Helpful Assistant” make live changes?', go: 'Turn on live changes', tone: 'danger', password: expect.objectContaining({ submit: expect.any(Function) }) }))
    expect(confirm.mock.calls[0]![0].lines.map(({ text }: { text: string }) => text).join(' ')).toContain('It can never delete anything.')
    expect(isOn(wrapper)).toBe(false)
  })

  test('switched on, the list says it can make live changes and it can\'t delete, and Allow sends the password it was given', async () => {
    confirmWith('secret')
    const { wrapper, press, decisions } = await setup({ read: [offered] })
    await switchLive(wrapper)
    expect(isOn(wrapper)).toBe(true)
    expect(wrapper.findAll('[data-testid="assistant-permissions"] li').map(item => item.text())).toContain(LIVE)
    expect(wrapper.text()).toContain('It can\'t delete anything.')
    expect(wrapper.text()).not.toContain('It can\'t publish')
    expect(decisions()).toEqual([])

    await press('allow')
    expect(decisions()).toEqual([{ approved: true, csrfToken: 'token-1', liveChanges: true, password: 'secret' }])
    expect(replace).toHaveBeenCalledWith(REDIRECT)
  })

  test('switched off again it asks nothing, and the password goes with it', async () => {
    confirmWith('secret')
    const { wrapper, press, decisions } = await setup({ read: [offered] })
    await switchLive(wrapper)
    await switchLive(wrapper)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(isOn(wrapper)).toBe(false)
    await press('allow')
    expect(decisions()).toStrictEqual([{ approved: true, csrfToken: 'token-1' }])
  })

  test('Cancel never sends the password', async () => {
    confirmWith('secret')
    const { wrapper, press, decisions } = await setup({ read: [offered] })
    await switchLive(wrapper)
    await press('cancel')
    expect(decisions()).toStrictEqual([{ approved: false, csrfToken: 'token-1' }])
  })

  test('a refused password opens the dialog again with the reason, and the next password sends the answer from there', async () => {
    confirmWith('wrong')
    const { wrapper, press, decisions } = await setup({ read: [offered], decision: [wrongPassword, { redirectUrl: REDIRECT }] })
    await switchLive(wrapper)
    confirmWith('right')
    await press('allow')
    expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ password: expect.objectContaining({ error: 'The password is not correct.' }) }))
    expect(decisions()).toEqual([
      { approved: true, csrfToken: 'token-1', liveChanges: true, password: 'wrong' },
      { approved: true, csrfToken: 'token-1', liveChanges: true, password: 'right' },
    ])
    expect(replace).toHaveBeenCalledWith(REDIRECT)
  })

  test('an admin with two-factor sign-in is asked for a code beside the password, and Allow sends both (#657)', async () => {
    confirm.mockImplementation(async ({ password }) => (await password.submit('secret', '123456')) === undefined)
    const { wrapper, press, decisions } = await setup({ me: [{ ...ME, twoFactorEnabled: true, twoFactorMethods: ['totp', 'recovery'] }], read: [offered] })
    await switchLive(wrapper)
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ password: expect.objectContaining({ twoFactor: { methods: ['totp', 'recovery'] }, passkey: expect.any(Function) }) }))
    await press('allow')
    expect(decisions()).toEqual([{ approved: true, csrfToken: 'token-1', liveChanges: true, password: 'secret', twoFactorCode: '123456' }])
  })

  test('a code the API refuses opens the dialog again on the code, and the next code is sent with the password (#657)', async () => {
    const codeRefused = httpError(422, { violations: [{ propertyPath: 'twoFactorCode', code: '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17', hint: 'totp', payload: { methods: ['totp'] }, message: 'That code is not valid. Confirm with a code from your authenticator app.' }] })
    confirmWith('secret')
    const { wrapper, press, decisions } = await setup({ read: [offered], decision: [codeRefused, { redirectUrl: REDIRECT }] })
    await switchLive(wrapper)
    confirm.mockImplementation(async ({ password }) => (await password.submit('secret', '654321')) === undefined)
    await press('allow')
    expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ password: expect.objectContaining({ error: { twoFactor: { methods: ['totp'], message: 'That code is not valid. Confirm with a code from your authenticator app.' } } }) }))
    expect(decisions()).toEqual([
      { approved: true, csrfToken: 'token-1', liveChanges: true, password: 'secret' },
      { approved: true, csrfToken: 'token-1', liveChanges: true, password: 'secret', twoFactorCode: '654321' },
    ])
    expect(replace).toHaveBeenCalledWith(REDIRECT)
  })

  test('too many wrong codes, once a code was sent, is said on the code (#657)', async () => {
    const asked = httpError(422, { violations: [{ propertyPath: 'twoFactorCode', code: '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17', hint: 'totp', payload: { methods: ['totp'] }, message: 'Confirm with a code from your authenticator app.' }] })
    const limited = httpError(429, { title: 'An error occurred', status: 429, detail: 'Too many two-factor attempts. Try again later.', reason: 'too_many_attempts' })
    confirmWith('secret')
    const { wrapper, press } = await setup({ read: [offered], decision: [asked, limited] })
    await switchLive(wrapper)
    const refusals: unknown[] = []
    confirm.mockImplementation(async ({ password }) => {
      refusals.push(await password.submit('secret', '000000'))
      return false
    })
    await press('allow')
    expect(refusals).toEqual([{ twoFactor: { methods: [], message: 'Too many wrong codes. Try again later.' } }])
  })

  test('the dialog shows a password refused again, and closing it turns live changes off and leaves Allow to press again', async () => {
    confirmWith('wrong')
    const { wrapper, press, decisions } = await setup({ read: [offered], decision: [wrongPassword, wrongPassword, httpError(429, { title: 'An error occurred', status: 429, detail: 'Too many password attempts. Try again later.', reason: 'too_many_attempts' }), { redirectUrl: REDIRECT }] })
    await switchLive(wrapper)
    const refusals: (string | undefined)[] = []
    confirm.mockImplementation(async ({ password }) => {
      refusals.push(await password.submit('still wrong'), await password.submit('again'))
      return false
    })
    await press('allow')
    expect(refusals).toEqual(['The password is not correct.', 'Too many wrong passwords. Try again later.'])
    expect(isOn(wrapper)).toBe(false)
    expect(replace).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="assistant-notice"]').text()).toBe('Live changes are off. Press Allow to connect it without them.')

    now += 1000
    await press('allow')
    expect(decisions().at(-1)).toEqual({ approved: true, csrfToken: 'token-1' })
  })

  test('when the site has live changes switched off, the switch goes and Allow is left to press again without them', async () => {
    confirmWith('secret')
    const { wrapper, press, decisions } = await setup({ read: [offered], decision: [httpError(422, { violations: [{ propertyPath: 'liveChanges', message: 'Live changes by assistants are switched off for this site.' }] }), { redirectUrl: REDIRECT }] })
    await switchLive(wrapper)
    await press('allow')
    expect(wrapper.find('[role="switch"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="assistant-notice"]').text()).toBe('Live changes aren\'t available on this site, so they\'re off. Press Allow to connect it without them.')
    expect(replace).not.toHaveBeenCalled()

    now += 1000
    await press('allow')
    expect(decisions().at(-1)).toEqual({ approved: true, csrfToken: 'token-1' })
  })

  test('an answer with live changes refused for its token (403 csrf) reads the request again, with live changes off', async () => {
    confirmWith('secret')
    const { wrapper, press, reads, decisions } = await setup({ read: [offered], decision: [httpError(403, { status: 403, reason: 'csrf' }), { redirectUrl: REDIRECT }] })
    await switchLive(wrapper)
    await press('allow')
    expect(reads()).toBe(2)
    expect(isOn(wrapper)).toBe(false)
    now += 1000
    await press('allow')
    expect(decisions().at(-1)).toEqual({ approved: true, csrfToken: 'token-1' })
  })

  test('an admin who can\'t publish (403 cannot_publish) is told why, the switch goes, and Allow is left to press again without it', async () => {
    confirmWith('secret')
    const { wrapper, press, reads, decisions } = await setup({ read: [offered], decision: [httpError(403, { status: 403, reason: 'cannot_publish' }), { redirectUrl: REDIRECT }] })
    await switchLive(wrapper)
    await press('allow')
    expect(reads()).toBe(1)
    expect(wrapper.find('[role="switch"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="assistant-live"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="assistant-notice"]').text()).toBe('Your account can\'t publish, so it can\'t give an assistant live changes. Press Allow to connect it without them.')
    expect(wrapper.text()).toContain('It can\'t publish or delete anything.')
    expect(replace).not.toHaveBeenCalled()

    now += 1000
    await press('allow')
    expect(decisions().at(-1)).toEqual({ approved: true, csrfToken: 'token-1' })
  })

  test('a password resent from the dialog and refused because the admin can\'t publish closes it with the switch gone', async () => {
    confirmWith('wrong')
    const { wrapper, press } = await setup({ read: [offered], decision: [wrongPassword, httpError(403, { status: 403, reason: 'cannot_publish' })] })
    await switchLive(wrapper)
    let refusal: string | undefined = 'not asked'
    confirm.mockImplementation(async ({ password }) => {
      refusal = await password.submit('right')
      return refusal === undefined
    })
    await press('allow')
    expect(refusal).toBeUndefined()
    expect(wrapper.find('[role="switch"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="assistant-notice"]').text()).toContain('Your account can\'t publish')
    expect(replace).not.toHaveBeenCalled()
  })

  test('a failed Cancel leaves live changes on, so a later Allow still carries them', async () => {
    confirmWith('secret')
    const { wrapper, press, decisions } = await setup({ read: [offered], decision: [httpError(500), { redirectUrl: REDIRECT }] })
    await switchLive(wrapper)
    await press('cancel')
    expect(isOn(wrapper)).toBe(true)
    await press('allow')
    expect(decisions()).toEqual([
      { approved: false, csrfToken: 'token-1' },
      { approved: true, csrfToken: 'token-1', liveChanges: true, password: 'secret' },
    ])
  })

  test('a failed answer keeps live changes for Retry', async () => {
    confirmWith('secret')
    const { wrapper, press, decisions } = await setup({ read: [offered], decision: [httpError(500), { redirectUrl: REDIRECT }] })
    await switchLive(wrapper)
    await press('allow')
    await press('retry')
    expect(decisions()).toEqual([
      { approved: true, csrfToken: 'token-1', liveChanges: true, password: 'secret' },
      { approved: true, csrfToken: 'token-1', liveChanges: true, password: 'secret' },
    ])
  })
})

describe('a host that is not on your list', () => {
  const refused = { id: 'abc-1', status: 'host_not_allowed', redirectHost: 'scam.example' }

  test.each([
    ['on load', undefined, { read: [refused] }],
    ['after Allow', 'allow', { decision: [httpError(409, refused)] }],
    ['after Cancel', 'cancel', { decision: [httpError(409, refused)] }],
  ])('is named and refused %s, with no way on from the page and nothing that passes the host along', async (_when, button, options) => {
    const stored = vi.spyOn(Storage.prototype, 'setItem')
    const { wrapper, press, state, reads } = await setup(options)
    button && await press(button)

    expect(state()).toBe('refused')
    expect(wrapper.text()).toContain('scam.example isn\'t on your list')
    expect(wrapper.text()).toContain('My profile')
    expect(wrapper.find('a, button, input, form, iframe, [role="link"], [role="button"], [onclick], [href]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="assistant-connect"]').findAll('[data-testid]').map(element => element.attributes('data-testid'))).toEqual(['assistant-notice'])
    expect(navigateTo).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    expect(stored).not.toHaveBeenCalled()
    expect(reads()).toBe(1)
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })
})

describe('when there is nothing to answer', () => {
  test('someone signed out goes to the login page and comes back with the request', async () => {
    const { fetch } = await setup({ me: [httpError(401)] })
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/me'])
    const [target, options] = navigateTo.mock.calls[0]!
    expect(target).toEqual({ path: '/login', query: { redirect: '/_cwa/connect?request=abc-1' } })
    expect(options).toEqual({ replace: true })
    expect(resolveRedirectTarget(target.query.redirect)).toBe('/_cwa/connect?request=abc-1')
  })

  test.each([
    ['expired', { read: [httpError(404)] }, 'was started in another browser'],
    ['no-role', { read: [httpError(403)] }, 'You\'re signed in as editor.'],
    ['unreachable', { read: [httpError()] }, 'Check your connection'],
    ['unreachable', { read: [httpError(401)] }, 'Check your connection'],
    ['unreachable', { read: ['<html>'] }, 'Check your connection'],
    ['unreachable', { me: [httpError()] }, 'Check your connection'],
    ['unreachable', { me: [httpError(404)] }, 'Check your connection'],
    ['missing', { query: {} }, 'connect again'],
    ['missing', { query: { request: '../me' } }, 'connect again'],
  ])('%s: %j', async (expected, options, text) => {
    const { wrapper, state } = await setup(options)
    expect(state()).toBe(expected)
    expect(wrapper.text()).toContain(text)
    expect(wrapper.find('[data-testid="assistant-allow"]').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('h1').element)
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('Try again loads it again', async () => {
    const { press, state } = await setup({ read: [httpError(), request] })
    await press('reload')
    expect(state()).toBe('ready')
  })

  test('loading says so', async () => {
    const { wrapper, state } = await setup({ me: [() => new Promise(() => {})] })
    expect(state()).toBe('loading')
    expect(wrapper.get('h1').text()).toBe('Loading the request')
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('back from the browser\'s page cache it is read again', async () => {
    const { reads } = await setup()
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    await flushPromises()
    expect(reads()).toBe(2)
  })
})

describe('the document it is in', () => {
  test('inside a frame it asks the API nothing and offers no answer', async () => {
    vi.spyOn(window, 'top', 'get').mockReturnValue({} as never)
    const { fetch, state } = await setup()
    expect(state()).toBe('framed')
    expect(fetch).not.toHaveBeenCalled()
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('reached from another page of the site, it is loaded again, so it has its own headers', async () => {
    vi.spyOn(performance, 'getEntriesByType').mockImplementation(() => [{ name: 'https://site.example/login?redirect=x' }] as never)
    const { fetch } = await setup()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(fetch).not.toHaveBeenCalled()
  })

  test('it is outside the admin\'s own page, with no layout', () => {
    const { matched, meta, name } = useRouter().resolve('/_cwa/connect?request=1')
    expect(name).toBe('_cwa-connect')
    expect(matched).toHaveLength(1)
    expect(meta.layout).toBe(false)
  })
})
