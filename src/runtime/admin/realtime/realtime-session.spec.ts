import { afterEach, describe, expect, test, vi } from 'vitest'
import { RealtimeSession } from './realtime-session'
import { RemoteChanges } from '#cwa/admin/realtime/remote-changes'
import { Presence } from '#cwa/admin/realtime/presence'
import { remoteRemovalNotice } from '#cwa/admin/realtime/remote-removal-notice'
import { CWA_PRIORITY } from '#cwa/events/cwa-events'

vi.mock('#cwa/admin/realtime/remote-changes', () => ({
  RemoteChanges: vi.fn(function () {
    return {
      clientId: `client-${vi.mocked(RemoteChanges).mock.calls.length}`,
      connect: vi.fn(),
      disconnect: vi.fn(),
      receive: vi.fn(() => 'received'),
      isOwnEcho: vi.fn(() => true),
    }
  }),
}))
vi.mock('#cwa/admin/realtime/presence', () => ({
  Presence: vi.fn(function () {
    return { start: vi.fn(), stop: vi.fn(), receive: vi.fn(), paused: vi.fn(), resumed: vi.fn() }
  }),
}))
vi.mock('#cwa/admin/realtime/remote-removal-notice', () => ({ remoteRemovalNotice: vi.fn(() => 'NOTICE') }))

const offNotice = vi.fn()
const $cwa = { name: 'CWA', events: { on: vi.fn(() => offNotice) } }
const store = { name: 'STORE' }
const nuxtApp = { $router: { name: 'ROUTER' } }

function remoteChanges(index = 0) {
  return vi.mocked(RemoteChanges).mock.results[index]!.value
}

function presence() {
  return vi.mocked(Presence).mock.results[0]!.value
}

function started(connected = true) {
  const session = new RealtimeSession($cwa as never, store as never, nuxtApp as never)
  session.start(connected)
  return session
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('RealtimeSession', () => {
  test('starting connects remote changes with the removal notice and starts presence under the same client id', () => {
    started(false)

    expect(RemoteChanges).toHaveBeenCalledExactlyOnceWith($cwa, store)
    expect(remoteRemovalNotice).toHaveBeenCalledExactlyOnceWith($cwa, nuxtApp)
    expect($cwa.events.on).toHaveBeenCalledExactlyOnceWith('cwa:remote:removed', 'NOTICE', { priority: CWA_PRIORITY.INNERMOST })
    expect(remoteChanges().connect).toHaveBeenCalledOnce()
    expect(Presence).toHaveBeenCalledExactlyOnceWith($cwa, store, nuxtApp.$router, 'client-1')
    expect(presence().start).toHaveBeenCalledExactlyOnceWith(false)
  })

  test('as a message sink it hands resources to remote changes and real-time events and connection changes to presence', () => {
    const session = started()
    const resource = { '@id': '/component/titles/1' }
    const event = { '@type': 'CwaRealtimeEvent' }

    expect(session.receive(resource, '/path')).toBe('received')
    expect(remoteChanges().receive).toHaveBeenCalledWith(resource, '/path', undefined)
    session.receive({ '@id': '/draft' } as never, '/path', true)
    expect(remoteChanges().receive).toHaveBeenLastCalledWith({ '@id': '/draft' }, '/path', true)
    expect(session.isOwnEcho(resource)).toBe(true)
    expect(remoteChanges().isOwnEcho).toHaveBeenCalledWith(resource)
    session.receiveEvent(event as never)
    expect(presence().receive).toHaveBeenCalledWith(event)
    session.paused()
    expect(presence().paused).toHaveBeenCalledOnce()
    session.resumed()
    expect(presence().resumed).toHaveBeenCalledOnce()
  })

  test('stopping disconnects and drops remote changes and stops presence; starting again builds new remote changes and keeps presence', () => {
    const session = started()

    session.stop()
    expect(offNotice).toHaveBeenCalledOnce()
    expect(remoteChanges().disconnect).toHaveBeenCalledOnce()
    expect(presence().stop).toHaveBeenCalledOnce()
    expect(session.isOwnEcho({ '@id': '/component/titles/1' })).toBe(false)

    session.start(true)
    expect(RemoteChanges).toHaveBeenCalledTimes(2)
    expect(remoteChanges(1).connect).toHaveBeenCalledOnce()
    expect($cwa.events.on).toHaveBeenCalledTimes(2)
    expect(Presence).toHaveBeenCalledOnce()
    expect(presence().start).toHaveBeenCalledTimes(2)
  })
})
