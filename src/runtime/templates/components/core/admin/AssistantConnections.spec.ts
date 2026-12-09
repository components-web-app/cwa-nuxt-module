// @vitest-environment nuxt
import { afterEach, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import AssistantConnections from './AssistantConnections.vue'
import { axe } from '../../../../../../test/utils/axe'
import { formSurfaceKey } from '#cwa/templates/components/core/ui/field-keys'
import * as cwaComposable from '#cwa/composables/cwa'

const { confirm, show } = vi.hoisted(() => ({ confirm: vi.fn(), show: vi.fn() }))
vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.restoreAllMocks()
  confirm.mockReset()
  show.mockReset()
  document.body.innerHTML = ''
})

const one = { '@id': '/_api/_/assistant_connections/1', 'clientName': '<b>One</b>', 'clientHost': 'one.example', 'redirectHost': 'own.example', 'permissions': ['content:read'], 'createdAt': '2026-12-01T10:00:00+00:00', 'lastUsedAt': '2026-12-02T10:00:00+00:00' }
const two = { ...one, '@id': '/_api/_/assistant_connections/2', 'clientName': 'Two', 'clientHost': null, 'redirectHost': 'built-in.example', 'lastUsedAt': null }
const builtIn = { '@id': null, 'host': 'built-in.example', 'builtIn': true }
const own = { '@id': '/_api/_/assistant_allowed_hosts/1', 'host': 'own.example', 'builtIn': false }
const answer = { endpoint: 'https://site.example/_api/mcp', csrfToken: 'list-token', connections: [one, two], allowedHosts: [builtIn, own] }

function fail(statusCode?: number, data?: unknown) {
  return Object.assign(new Error('failed'), { statusCode, data })
}

async function setup(read: unknown[] = [answer], removal?: Error, added: unknown = own) {
  const left = [...read]
  const fetch = vi.fn(async (_path: string, options: any) => {
    const value = options.method === 'DELETE' ? removal : options.method === 'POST' ? added : left.length > 1 ? left.shift() : left[0]
    if (value instanceof Error) {
      throw value
    }
    return value
  })
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({ cwaFetch: { fetch } }) as never)
  const wrapper = mount(AssistantConnections, { attachTo: document.body, global: { provide: { [formSurfaceKey as symbol]: { unsaved: () => false, register: () => () => {} } } } })
  await flushPromises()
  return {
    wrapper,
    deletes: () => fetch.mock.calls.filter(([, options]) => options.method === 'DELETE').map(([path]) => path),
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
  const { wrapper, available } = await setup([fail(status)])
  expect(available()).not.toEqual([true])
  expect(wrapper.text()).toBe('')
})

test('a failed load offers Try again', async () => {
  const { wrapper, rows, available } = await setup([fail(500), answer])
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
  expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Disconnect “Two” at built-in.example?', go: 'Disconnect', tone: 'danger' }))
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
  const gone = await setup([answer, { ...answer, connections: [one] }], fail(404))
  await gone.disconnect('Two')
  expect(gone.rows()).toHaveLength(1)
  expect(show).not.toHaveBeenCalled()

  gone.wrapper.unmount()
  const failed = await setup([answer], fail(500))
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
  const { wrapper, hosts, rows, add } = await setup([{ ...answer, allowedHosts: [builtIn] }, fail(500)])
  await add('own.example')
  expect(hosts()).toHaveLength(2)
  await wrapper.get('button[aria-label="Remove own.example"]').trigger('click')
  await flushPromises()
  expect(hosts()).toHaveLength(1)
  expect(rows()).toHaveLength(1)
})

test('a refused host shows why on the field, which keeps what was typed until it changes', async () => {
  const { wrapper, hosts, add } = await setup([answer], undefined, fail(422, { violations: [{ propertyPath: 'host', message: 'Enter a host, not a URL.' }] }))
  await add('https://own.example/')
  expect(wrapper.get('[data-testid="field-error"]').text()).toContain('Enter a host, not a URL.')
  expect(wrapper.get('input').element.value).toBe('https://own.example/')
  expect(hosts()).toHaveLength(2)
  expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  await wrapper.get('input').setValue('own')
  expect(wrapper.find('[data-testid="field-error"]').exists()).toBe(false)
})

test('an Add refused for its token (403) reads the list again for a new one, and sends nothing by itself', async () => {
  const { posts, reads, add } = await setup([answer], undefined, fail(403))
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
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Remove own.example?', description: 'This disconnects “<b>One</b>” at once.', tone: 'danger' }))

  confirm.mockResolvedValueOnce(true)
  await remove()
  expect(deletes()).toEqual([own['@id']])
  expect(reads()).toBe(2)
})
