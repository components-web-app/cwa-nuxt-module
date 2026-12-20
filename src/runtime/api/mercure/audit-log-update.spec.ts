// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import MercureClient from './mercure-client'
import { MercureStore } from '../../storage/stores/mercure/mercure-store'
import { ResourcesStore } from '../../storage/stores/resources/resources-store'
import { FetcherStore } from '../../storage/stores/fetcher/fetcher-store'
import { installFakeEventSource } from '../../../../test/utils/fake-event-source'

afterEach(() => {
  vi.unstubAllGlobals()
})

function connected(hub: string | undefined = 'https://example.com/hub') {
  setActivePinia(createPinia())
  const source = installFakeEventSource()
  const store = new MercureStore('cwa')
  hub && (store.useStore().hub = hub)
  const client = new MercureClient(store, new ResourcesStore('cwa'), new FetcherStore('cwa'))
  client.init()
  const heard = vi.fn()
  window.addEventListener('cwa:audit-log-update', heard)
  return { source, client, heard, store }
}

test('a security log message, which names nothing, is passed on to the page, even to a user admin who can\'t edit and so has no sink', () => {
  const { source, heard } = connected()
  source.deliver({ '@type': 'CwaAuditLogUpdate' })
  expect(heard).toHaveBeenCalledOnce()
})

test('it never reaches the resource updates, and no other message is taken for one', () => {
  const { source, client, heard } = connected()
  const sink = { receive: vi.fn(), isOwnEcho: vi.fn(() => false), receiveEvent: vi.fn(), paused: vi.fn(), resumed: vi.fn() }
  client.setSink(sink)
  source.deliver({ '@type': 'CwaAuditLogUpdate' })
  expect(sink.isOwnEcho).not.toHaveBeenCalled()
  source.deliver({ '@type': 'CwaRealtimeEvent' })
  source.deliver({ '@type': 'CwaAnotherMessage' })
  source.deliver({ '@id': '/component/titles/1', '@type': 'Title' })
  expect(heard).toHaveBeenCalledOnce()
})

test('looking for the hub connects to the one a response names, so a log opened at its own address hears of new events', async () => {
  const { source, client, heard, store } = connected('')
  const fetch = vi.fn(() => ({ response: Promise.resolve({ url: 'https://api.test/_/audit_log_entries', headers: new Headers({ link: 'the hub' }) }) }))
  client.setFetcher({ fetch } as never)
  client.onLinkHeader = (link, answeredBy) => {
    expect([link, answeredBy]).toEqual(['the hub', 'https://api.test/_/audit_log_entries'])
    store.useStore().hub = 'https://example.com/hub'
  }
  await client.findHub('/_/audit_log_entries')
  expect(fetch).toHaveBeenCalledWith(expect.objectContaining({ path: '/_/audit_log_entries', background: true }))
  source.deliver({ '@type': 'CwaAuditLogUpdate' })
  expect(heard).toHaveBeenCalledOnce()
})
