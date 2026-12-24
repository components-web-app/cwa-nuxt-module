// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import MercureClient from './mercure-client'
import { MercureStore } from '../../storage/stores/mercure/mercure-store'
import { ResourcesStore } from '../../storage/stores/resources/resources-store'
import { FetcherStore } from '../../storage/stores/fetcher/fetcher-store'
import { installFakeEventSource } from '../../../../test/utils/fake-event-source'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

afterEach(() => {
  vi.unstubAllGlobals()
})

function connected(hub: string | undefined = 'https://example.com/hub') {
  setActivePinia(createPinia())
  const source = installFakeEventSource()
  const store = new MercureStore('cwa')
  hub && (store.useStore().hub = hub)
  const events = new CwaEvents(CWA_EVENTS)
  const client = new MercureClient(store, new ResourcesStore('cwa'), new FetcherStore('cwa'), events)
  const sink = { receive: vi.fn(), isOwnEcho: vi.fn(() => false), receiveEvent: vi.fn(), paused: vi.fn(), resumed: vi.fn() }
  client.setSink(sink)
  client.init()
  return { source, client, events, sink, store }
}

const realtime = (n: number) => ({ '@type': 'CwaRealtimeEvent', n })

test('with no listener a message is applied at once', () => {
  const { source, sink } = connected()
  source.deliver(realtime(1))
  expect(sink.receiveEvent).toHaveBeenCalledExactlyOnceWith(realtime(1))
})

test('a listener answering true takes the message, so the module never applies it; any other answer leaves it to the module', async () => {
  const { source, sink, events } = connected()
  const heard = vi.fn(({ message }) => (message as { n?: number }).n === 1 || undefined)
  events.on('cwa:mercure:received', heard)

  source.deliver(realtime(1))
  source.deliver(realtime(2))

  await vi.waitFor(() => expect(sink.receiveEvent).toHaveBeenCalled())
  expect(heard.mock.calls).toEqual([[{ message: realtime(1) }], [{ message: realtime(2) }]])
  expect(sink.receiveEvent.mock.calls).toEqual([[realtime(2)]])
})

test('messages are applied in the order they came, however long a listener takes to answer each', async () => {
  const { source, sink, events } = connected()
  let answerFirst: (() => void) | undefined
  events.on('cwa:mercure:received', ({ message }) => (message as { n?: number }).n === 1
    ? new Promise<undefined>((resolve) => {
        answerFirst = () => resolve(undefined)
      })
    : undefined)

  source.deliver(realtime(1))
  source.deliver(realtime(2))
  source.deliver(realtime(3))
  await vi.waitFor(() => expect(answerFirst).toBeDefined())
  expect(sink.receiveEvent).not.toHaveBeenCalled()
  answerFirst!()
  await vi.waitFor(() => expect(sink.receiveEvent).toHaveBeenCalledTimes(3))

  expect(sink.receiveEvent.mock.calls).toEqual([[realtime(1)], [realtime(2)], [realtime(3)]])
})

test('a message that comes while others wait for an answer waits behind them, even once nothing listens, and once they are applied the next is applied at once', async () => {
  const { source, sink, events } = connected()
  let answer: (() => void) | undefined
  const stop = events.on('cwa:mercure:received', () => new Promise<undefined>((resolve) => {
    answer = () => resolve(undefined)
  }))

  source.deliver(realtime(1))
  await vi.waitFor(() => expect(answer).toBeDefined())
  stop()
  source.deliver(realtime(2))
  expect(sink.receiveEvent).not.toHaveBeenCalled()
  answer!()
  await vi.waitFor(() => expect(sink.receiveEvent).toHaveBeenCalledTimes(2))

  expect(sink.receiveEvent.mock.calls).toEqual([[realtime(1)], [realtime(2)]])

  source.deliver(realtime(3))
  expect(sink.receiveEvent).toHaveBeenLastCalledWith(realtime(3))
})

test('a security log message nobody takes is dropped, never reaching the resource updates', () => {
  const { source, sink } = connected()
  source.deliver({ '@type': 'CwaAuditLogUpdate' })
  expect(sink.isOwnEcho).not.toHaveBeenCalled()
  expect(sink.receive).not.toHaveBeenCalled()
})

test('looking for the hub tells cwa:mercure:discovered with the link and the address that answered', async () => {
  const { client, events } = connected('')
  const discovered = vi.fn()
  events.on('cwa:mercure:discovered', discovered)
  const fetch = vi.fn(() => ({ response: Promise.resolve({ url: 'https://api.test/_/audit_log_entries', headers: new Headers({ link: 'the hub' }) }) }))
  client.setFetcher({ fetch } as never)

  await client.findHub('/_/audit_log_entries')

  expect(fetch).toHaveBeenCalledWith(expect.objectContaining({ path: '/_/audit_log_entries', background: true }))
  expect(discovered).toHaveBeenCalledExactlyOnceWith({ link: 'the hub', answeredBy: 'https://api.test/_/audit_log_entries' })
})
