// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import AssistantConnections from './AssistantConnections.vue'
import { axe } from '../../../../../../test/utils/axe'
import { formSurfaceKey } from '#cwa/templates/components/core/ui/field-keys'
import * as cwaComposable from '#cwa/composables/public/cwa'
import { httpError } from '../../../../../../test/utils/http-error'

const { confirm, show, ready, reauthenticate } = vi.hoisted(() => ({ confirm: vi.fn(), show: vi.fn(), ready: vi.fn(async () => true), reauthenticate: vi.fn(async () => false) }))
vi.mock('#cwa/composables/public/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/sso-step-up', () => ({ useSsoStepUp: () => ({ ready, reauthenticate, showLanding: vi.fn() }) }))
vi.mock('#cwa/composables/public/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.restoreAllMocks()
  confirm.mockReset()
  show.mockReset()
  ready.mockClear()
  ready.mockResolvedValue(true)
  reauthenticate.mockClear()
  document.body.innerHTML = ''
})

const one = { '@id': '/_api/_/assistant_connections/1', 'clientName': '<b>One</b>', 'clientHost': 'one.example', 'redirectHost': 'own.example', 'redirectUri': 'https://own.example/callback', 'permissions': ['content:read', 'content:draft'], 'liveChanges': false, 'createdAt': '2026-12-01T10:00:00+00:00', 'lastUsedAt': '2026-12-02T10:00:00+00:00' }
const two = { ...one, '@id': '/_api/_/assistant_connections/2', 'clientName': 'Two', 'clientHost': null, 'redirectHost': 'built-in.example', 'lastUsedAt': null }
const builtIn = { '@id': null, 'host': 'built-in.example', 'builtIn': true }
const own = { '@id': '/_api/_/assistant_allowed_hosts/1', 'host': 'own.example', 'builtIn': false }
const answer = { endpoint: 'https://site.example/_api/mcp', csrfToken: 'list-token', liveChangesOffered: false, connections: [one, two], allowedHosts: [builtIn, own] }

const signedIn: { user?: Record<string, unknown>, canPublish?: ComputedRef<boolean> } = {}

async function setup(read: unknown[] = [answer], removal?: Error, added: unknown = own, patched: unknown[] = []) {
  const left = [...read]
  const patches = [...patched]
  const fetch = vi.fn(async (_path: string, options: any) => {
    const value = options.method === 'PATCH' ? patches.shift() : options.method === 'DELETE' ? removal : options.method === 'POST' ? added : left.length > 1 ? left.shift() : left[0]
    if (value instanceof Error) {
      throw value
    }
    return value
  })
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({ cwaFetch: { fetch }, auth: signedIn }) as never)
  const wrapper = mount(AssistantConnections, { attachTo: document.body, global: { provide: { [formSurfaceKey as symbol]: { unsaved: () => false, register: () => () => {} } } } })
  await flushPromises()
  return {
    wrapper,
    deletes: () => fetch.mock.calls.filter(([, options]) => options.method === 'DELETE').map(([path]) => path),
    patches: () => fetch.mock.calls.filter(([, options]) => options.method === 'PATCH').map(([path, options]) => [path, options.body]),
    switches: () => wrapper.findAll('[role="switch"]').map(element => element.attributes('aria-checked') === 'true'),
    liveSwitch(index = 0) {
      return wrapper.findAll('[data-testid="assistant-row"]')[index]!.get('[role="switch"]')
    },
    async switchLive(index = 0) {
      await wrapper.findAll('[data-testid="assistant-row"]')[index]!.get('[role="switch"]').trigger('click')
      await flushPromises()
    },
    posts: () => fetch.mock.calls.filter(([, options]) => options.method === 'POST').map(([path, options]) => [path, options.body]),
    reads: () => fetch.mock.calls.filter(([, options]) => !options.method).length,
    hosts: () => wrapper.findAll('[data-testid="allowed-host"]').map(row => row.text()),
    async add(host: string) {
      await wrapper.get('input').setValue(host)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
    },
    available: () => wrapper.emitted('update:available')?.at(-1),
    rows: () => wrapper.findAll('[data-testid="assistant-row"]').map(row => row.text()),
    async disconnect(name: string, host = 'built-in.example') {
      await wrapper.get(`button[aria-label="Disconnect ${name} at ${host}"]`).trigger('click')
      await flushPromises()
    },
  }
}

test('shows the address as given, and each assistant as text with its host and dates', async () => {
  const { wrapper, rows, available } = await setup()
  expect(available()).toEqual([true])
  expect(wrapper.get('[data-testid="assistant-endpoint"]').text()).toBe('https://site.example/_api/mcp')
  expect(wrapper.find('button[aria-label="Copy address"]').exists()).toBe(true)
  expect(rows()[0]).toMatch(/<b>One<\/b>.*own\.example.*Connected 1 Dec 2026.*Last used 2 Dec 2026/)
  expect(rows()[1]).toContain('Never used')
  expect(wrapper.find('b, a').exists()).toBe(false)
  expect(await axe(document.body.innerHTML)).toHaveNoViolations()
})

test.each([403, 404])('a %s means there is nothing to show', async (status) => {
  const { wrapper, available } = await setup([httpError(status)])
  expect(available()).not.toEqual([true])
  expect(wrapper.text()).toBe('')
})

test('a failed load offers Try again', async () => {
  const { wrapper, rows, available } = await setup([httpError(500), answer])
  expect(available()).toEqual([true])
  await wrapper.setProps({ available: true })
  expect(wrapper.get('[data-testid="assistants-load-error"]').text()).toContain('Your assistants couldn\'t be loaded.')
  expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  await wrapper.get('[data-testid="assistants-reload"]').trigger('click')
  await flushPromises()
  expect(rows()).toHaveLength(2)
})

test('says when none are connected', async () => {
  const { wrapper } = await setup([{ ...answer, connections: [] }])
  expect(wrapper.get('[data-testid="assistants-empty"]').text()).toBe('No assistants are connected.')
  expect(await axe(document.body.innerHTML)).toHaveNoViolations()
})

test('Disconnect asks first, then deletes that one and keeps the focus in the list', async () => {
  const { wrapper, deletes, rows, reads, disconnect } = await setup([answer, { ...answer, connections: [one] }])
  confirm.mockResolvedValueOnce(false)
  await disconnect('Two')
  expect(deletes()).toEqual([])

  confirm.mockResolvedValueOnce(true)
  await disconnect('Two')
  expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Disconnect “Two” at built-in.example?', keep: 'Keep it connected', go: 'Disconnect', tone: 'danger' }))
  expect(deletes()).toEqual([two['@id']])
  expect(reads()).toBe(2)
  expect(rows()).toHaveLength(1)
  expect(wrapper.element.contains(document.activeElement)).toBe(true)
})

test('two connections of the same app are told apart by where they connected from', async () => {
  const other = { ...two, '@id': '/_api/_/assistant_connections/3', 'redirectHost': '127.0.0.1:5000' }
  const { deletes, disconnect } = await setup([{ ...answer, connections: [two, other] }])
  confirm.mockResolvedValue(true)
  await disconnect('Two', '127.0.0.1:5000')
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Disconnect “Two” at 127.0.0.1:5000?' }))
  expect(deletes()).toEqual([other['@id']])
})

test('the allowed list says that apps on this computer can ask too', async () => {
  const { wrapper } = await setup()
  expect(wrapper.text()).toContain('Only assistants at these addresses, and apps on your own computer, can ask to connect to your account.')
})

test('one already gone is taken off the list, and a failed disconnect keeps it and says so', async () => {
  confirm.mockResolvedValue(true)
  const gone = await setup([answer, { ...answer, connections: [one] }], httpError(404))
  await gone.disconnect('Two')
  expect(gone.rows()).toHaveLength(1)
  expect(show).not.toHaveBeenCalled()

  gone.wrapper.unmount()
  const failed = await setup([answer], httpError(500))
  await failed.disconnect('Two')
  expect(failed.rows()).toHaveLength(2)
  expect(show).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', title: '“Two” wasn\'t disconnected.' }))
})

test('lists the allowed hosts, with Remove on your own only, and a warning beside Add', async () => {
  const { wrapper, hosts } = await setup()
  expect(hosts()).toEqual([expect.stringMatching(/^built-in\.example\s*Built in$/), expect.stringMatching(/^own\.example\s*Remove$/)])
  expect(wrapper.text()).toContain('Only add an address you trust. Once you allow them, assistants there can read your content and make drafts.')
})

test('nothing in the address of the page fills the Add field', async () => {
  window.history.replaceState(null, '', '/_cwa/account?host=scam.example&redirectHost=scam.example&allowedHost=scam.example#assistants')
  const { wrapper } = await setup()
  expect(wrapper.get('input').element.value).toBe('')
  expect(wrapper.get('input').attributes('autocomplete')).toBe('off')
  expect(wrapper.html()).not.toContain('scam.example')
})

test('Add sends the host with the list\'s token, reads the list again and empties the field', async () => {
  const { wrapper, posts, reads, hosts, add } = await setup([{ ...answer, allowedHosts: [builtIn] }, answer])
  await add(' own.example ')
  expect(posts()).toEqual([['/_/assistant_allowed_hosts', { host: 'own.example', csrfToken: 'list-token' }]])
  expect(reads()).toBe(2)
  expect(hosts()).toHaveLength(2)
  expect(wrapper.get('input').element.value).toBe('')
})

test('a change shows even when the list can\'t be read again', async () => {
  confirm.mockResolvedValue(true)
  const { wrapper, hosts, rows, add } = await setup([{ ...answer, allowedHosts: [builtIn] }, httpError(500)])
  await add('own.example')
  expect(hosts()).toHaveLength(2)
  await wrapper.get('button[aria-label="Remove own.example"]').trigger('click')
  await flushPromises()
  expect(hosts()).toHaveLength(1)
  expect(rows()).toHaveLength(1)
})

test('a refused host shows why on the field, which keeps what was typed until it changes', async () => {
  const { wrapper, hosts, add } = await setup([answer], undefined, httpError(422, { violations: [{ propertyPath: 'host', message: 'Enter a host, not a URL.' }] }))
  await add('https://own.example/')
  expect(wrapper.get('[data-testid="field-error"]').text()).toContain('Enter a host, not a URL.')
  expect(wrapper.get('input').element.value).toBe('https://own.example/')
  expect(hosts()).toHaveLength(2)
  expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  await wrapper.get('input').setValue('own')
  expect(wrapper.find('[data-testid="field-error"]').exists()).toBe(false)
})

test('an Add refused for its token (403 csrf) reads the list again for a new one, and sends nothing by itself', async () => {
  const { posts, reads, add } = await setup([answer], undefined, httpError(403, { status: 403, reason: 'csrf' }))
  await add('new.example')
  expect(posts()).toHaveLength(1)
  expect(reads()).toBe(2)
  expect(show).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error' }))
})

test('a connection shows the address on the allowed list it connected from, and another port is another address', async () => {
  const otherPort = { ...one, '@id': '/_api/_/assistant_connections/3', 'clientName': 'Three', 'redirectHost': 'own.example:8443' }
  const { wrapper } = await setup([{ ...answer, connections: [one, otherPort] }])

  const rows = wrapper.findAll('[data-testid="assistant-row"]').map(row => row.text())
  expect(rows[0]).toContain('own.example')
  expect(rows[0]).not.toContain('one.example')
  expect(rows[1]).toContain('own.example:8443')

  await wrapper.get('button[aria-label="Remove own.example"]').trigger('click')
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ description: 'This disconnects “<b>One</b>” at once.' }))
})

test('Remove names the assistants it disconnects, then deletes the host and reads the list again', async () => {
  const { wrapper, deletes, reads } = await setup()
  const remove = async () => {
    await wrapper.get('button[aria-label="Remove own.example"]').trigger('click')
    await flushPromises()
  }
  confirm.mockResolvedValueOnce(false)
  await remove()
  expect(deletes()).toEqual([])
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Remove own.example?', description: 'This disconnects “<b>One</b>” at once.', keep: 'Keep this address', go: 'Remove', tone: 'danger' }))

  confirm.mockResolvedValueOnce(true)
  await remove()
  expect(deletes()).toEqual([own['@id']])
  expect(reads()).toBe(2)
})

describe('live changes', () => {
  const offered = { ...answer, liveChangesOffered: true }
  const on = { ...one, liveChanges: true, permissions: ['content:read', 'content:draft', 'content:live'] }
  const wrongPassword = httpError(422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] })

  function confirmWith(...passwords: string[]) {
    const refusals: (string | undefined)[] = []
    confirm.mockImplementation(async ({ password }) => {
      for (const typed of passwords) {
        const refused = await password.submit(typed)
        refusals.push(refused)
        if (refused === undefined) {
          return true
        }
      }
      return false
    })
    return refusals
  }

  test('each connection has a switch named for it that shows what the API says, and the list says what live changes allow', async () => {
    const { wrapper, switches, rows, liveSwitch } = await setup([{ ...offered, connections: [on, two] }])
    expect(switches()).toEqual([true, false])
    expect(rows()[0]).toContain('Can make live changes')
    expect(rows()[1]).not.toContain('Can make live changes')
    const label = document.querySelector(`label[for="${liveSwitch().attributes('id')}"]`)
    expect(label?.textContent?.trim()).toBe('Live changes for <b>One</b> at own.example')
    expect(wrapper.text()).toContain('publish, schedule, make hidden pages live, move, reorder and add components on live pages, and edit components that have no draft')
    expect(wrapper.text()).toContain('It can never delete anything.')
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('where the API does not offer them, there is no switch, except to turn off one still on', async () => {
    const { switches, wrapper } = await setup([{ ...answer, connections: [on, two] }])
    expect(switches()).toEqual([true])
    expect(wrapper.text()).not.toContain('It can never delete anything.')
  })

  test('switching on asks first, with a warning and the password; kept off, nothing is sent', async () => {
    confirm.mockResolvedValue(false)
    const { patches, switches, switchLive } = await setup([offered])
    await switchLive()
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Let “<b>One</b>” at own.example make live changes?', keep: 'Keep it off', go: 'Turn on live changes', tone: 'danger', password: expect.objectContaining({ submit: expect.any(Function) }) }))
    expect(patches()).toEqual([])
    expect(switches()).toEqual([false, false])
  })

  test('the password is sent with the list\'s token, and the switch shows what the API answered', async () => {
    const refusals = confirmWith('secret')
    const { patches, switches, rows, switchLive } = await setup([offered], undefined, own, [on])
    await switchLive()
    expect(refusals).toEqual([undefined])
    expect(patches()).toEqual([[one['@id'], { csrfToken: 'list-token', liveChanges: true, password: 'secret' }]])
    expect(switches()).toEqual([true, false])
    expect(rows()[0]).toContain('Can make live changes')
    expect(show).not.toHaveBeenCalled()
  })

  test('an answer that it is still off leaves the switch off', async () => {
    confirmWith('secret')
    const { switches, switchLive } = await setup([offered], undefined, own, [one])
    await switchLive()
    expect(switches()).toEqual([false, false])
  })

  test('an admin with two-factor sign-in is asked for a code too, and the code is sent with the password (#657)', async () => {
    signedIn.user = { '@id': '/_/users/1', 'twoFactorEnabled': true, 'twoFactorMethods': ['totp', 'passkey'] }
    try {
      confirm.mockImplementation(async ({ password }) => (await password.submit('secret', '123456')) === undefined)
      const { patches, switchLive } = await setup([offered], undefined, own, [on])
      await switchLive()
      expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ password: expect.objectContaining({ twoFactor: { methods: ['totp', 'passkey'] } }) }))
      expect(patches()).toEqual([[one['@id'], { csrfToken: 'list-token', liveChanges: true, password: 'secret', twoFactorCode: '123456' }]])
    }
    finally {
      signedIn.user = undefined
    }
  })

  test('a code the API asks for keeps the dialog open on the code, and the switch stays off (#657)', async () => {
    const asked = httpError(422, { violations: [{ propertyPath: 'twoFactorCode', code: '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17', hint: 'totp,recovery', payload: { methods: ['totp', 'recovery'] }, message: 'Confirm with a code from your authenticator app or a recovery code.' }] })
    const refusals: unknown[] = []
    confirm.mockImplementation(async ({ password }) => {
      refusals.push(await password.submit('secret'))
      return false
    })
    const { switches, switchLive } = await setup([offered], undefined, own, [asked])
    await switchLive()
    expect(refusals).toEqual([{ twoFactor: { methods: ['totp', 'recovery'], message: 'Confirm with a code from your authenticator app or a recovery code.' } }])
    expect(switches()).toEqual([false, false])
    expect(show).not.toHaveBeenCalled()
  })

  test('too many wrong codes, once a code was sent, keeps the dialog open on the code (#657)', async () => {
    const limited = httpError(429, { title: 'An error occurred', status: 429, detail: 'Too many two-factor attempts. Try again later.', reason: 'too_many_attempts' })
    const refusals: unknown[] = []
    confirm.mockImplementation(async ({ password }) => {
      refusals.push(await password.submit('secret', '000000'))
      return false
    })
    const { switches, switchLive } = await setup([offered], undefined, own, [limited])
    await switchLive()
    expect(refusals).toEqual([{ twoFactor: { methods: [], message: 'Too many wrong codes. Try again later.' } }])
    expect(switches()).toEqual([false, false])
  })

  test('a refused password, or too many wrong passwords, keeps the dialog open with the reason, and the switch stays off', async () => {
    const refusals = confirmWith('wrong', 'again')
    const { patches, switches, switchLive } = await setup([offered], undefined, own, [wrongPassword, httpError(429, { title: 'An error occurred', status: 429, detail: 'Too many password attempts. Try again later.', reason: 'too_many_attempts' })])
    await switchLive()
    expect(refusals).toEqual(['The password is not correct.', 'Too many wrong passwords. Try again later.'])
    expect(patches()).toHaveLength(2)
    expect(switches()).toEqual([false, false])
    expect(show).not.toHaveBeenCalled()
  })

  test.each([
    ['the site has them switched off', httpError(422, { violations: [{ propertyPath: 'liveChanges', message: 'Live changes by assistants are switched off for this site.' }] }), 'Live changes aren\'t available on this site.'],
    ['the list\'s token is stale (403 csrf)', httpError(403, { status: 403, reason: 'csrf' }), 'Check that you\'re still signed in as yourself, then try again.'],
  ])('when %s, the dialog closes, the switch stays off, the list is read again and it says why', async (_case, error, description) => {
    const refusals = confirmWith('secret')
    const { switches, switchLive, reads } = await setup([offered, { ...offered, liveChangesOffered: false }], undefined, own, [error])
    await switchLive()
    expect(refusals).toEqual([undefined])
    expect(switches()).toEqual([])
    expect(reads()).toBe(2)
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', title: 'Live changes weren\'t turned on for “<b>One</b>”.', description }))
  })

  test('when the admin can\'t publish (403 cannot_publish), the dialog closes, it says why, and the switch stays off and disabled (#634)', async () => {
    const refusals = confirmWith('secret')
    const { wrapper, switches, switchLive, reads, patches, liveSwitch } = await setup([{ ...offered, connections: [two, on] }], undefined, own, [httpError(403, { status: 403, reason: 'cannot_publish' })])
    await switchLive()
    expect(refusals).toEqual([undefined])
    expect(patches()).toHaveLength(1)
    expect(reads()).toBe(1)
    expect(switches()).toEqual([false, true])
    expect(liveSwitch(0).attributes('disabled')).toBeDefined()
    expect(liveSwitch(1).attributes('disabled')).toBeUndefined()
    wrapper.unmount()
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', title: 'Live changes weren\'t turned on for “Two”.', description: 'Your account can\'t publish, so it can\'t give an assistant live changes.' }))
  })

  describe('someone who cannot publish (#634)', () => {
    afterEach(() => {
      delete signedIn.canPublish
    })

    test('the switch is off and disabled, saying who can turn it on, and asks and sends nothing', async () => {
      signedIn.canPublish = computed(() => false)
      const { wrapper, switches, switchLive, liveSwitch, patches } = await setup([offered])
      expect(switches()).toEqual([false, false])
      expect(liveSwitch().attributes('disabled')).toBeDefined()
      expect(document.querySelector(`#${liveSwitch().attributes('aria-describedby')!.split(' ')[0]}`)?.textContent).toBe('Someone who can publish needs to do this.')
      await switchLive()
      expect(confirm).not.toHaveBeenCalled()
      expect(patches()).toEqual([])
      wrapper.unmount()
    })

    test('one still on can still be turned off', async () => {
      signedIn.canPublish = computed(() => false)
      const { wrapper, liveSwitch } = await setup([{ ...offered, connections: [on, two] }])
      expect(liveSwitch(0).attributes('disabled')).toBeUndefined()
      expect(liveSwitch(1).attributes('disabled')).toBeDefined()
      wrapper.unmount()
    })
  })

  test('a failed request closes the dialog, keeps the switch off and says so, never with the password', async () => {
    confirmWith('secret')
    const { switches, switchLive } = await setup([offered], undefined, own, [httpError()])
    await switchLive()
    expect(switches()).toEqual([false, false])
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', title: 'Live changes weren\'t turned on for “<b>One</b>”.', description: 'Check your connection, then try again.' }))
    expect(JSON.stringify(show.mock.calls)).not.toContain('secret')
  })

  test('switching off asks nothing and sends no password, and a failure leaves it on and says so', async () => {
    const { patches, switches, switchLive } = await setup([{ ...offered, connections: [on, two] }], undefined, own, [{ ...on, liveChanges: false, permissions: ['content:read', 'content:draft'] }, httpError()])
    await switchLive()
    expect(confirm).not.toHaveBeenCalled()
    expect(patches()).toStrictEqual([[one['@id'], { csrfToken: 'list-token', liveChanges: false }]])
    expect(switches()).toEqual([false, false])

    const failing = await setup([{ ...offered, connections: [on, two] }], undefined, own, [httpError()])
    await failing.switchLive()
    expect(failing.switches()).toEqual([true, false])
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', title: 'Live changes weren\'t turned off for “<b>One</b>”.' }))
  })

  describe('for someone who signs in only with linked accounts (#658)', () => {
    const step = { button: 'Live changes', beside: '“<b>One</b>”', hash: '#assistants' }

    test('switching on sends them to sign in again first, and asks and sends nothing until they have', async () => {
      ready.mockResolvedValue(false)
      const { patches, switches, switchLive } = await setup([offered])
      await switchLive()
      expect(ready).toHaveBeenCalledExactlyOnceWith(step)
      expect(confirm).not.toHaveBeenCalled()
      expect(patches()).toEqual([])
      expect(switches()).toEqual([false, false])
    })

    test('a sign-in again that ran out before the change closes the dialog and sends them to sign in again, with no error', async () => {
      const refusals = confirmWith('')
      const { switches, switchLive } = await setup([offered], undefined, own, [httpError(403, { reason: 'sso_reauthentication_required' })])
      await switchLive()
      expect(refusals).toEqual([undefined])
      expect(reauthenticate).toHaveBeenCalledExactlyOnceWith(step)
      expect(show).not.toHaveBeenCalled()
      expect(switches()).toEqual([false, false])
    })

    test('switching off needs no sign-in again', async () => {
      const { switchLive } = await setup([{ ...offered, connections: [on, two] }], undefined, own, [{ ...on, liveChanges: false }])
      await switchLive()
      expect(ready).not.toHaveBeenCalled()
    })
  })
})
