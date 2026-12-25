// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, createApp, nextTick, ref, shallowRef } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { Router } from 'vue-router'
import { ResourcesStore } from '../../storage/stores/resources/resources-store'
import type { CwaResourcesStoreInterface } from '../../storage/stores/resources/resources-store'
import { ErrorStore } from '../../storage/stores/error/error-store'
import { ResourcesManager } from '../../resources/resources-manager'
import { BUSY_TEXT } from '../publish-permission'
import { Presence } from './presence'
import { announceRemoving, REMOVING_EVENT, REMOTE_DELETING_MS } from './remote-deleting'
import { realtimeView } from '#cwa/resources/realtime-view'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'

const CLIENT_ID = '0b3c8f0e-5a7d-4d1e-9f2a-1c2b3d4e5f60'
const PEER_ID = '7f1e2d3c-4b5a-4c6d-8e7f-9a0b1c2d3e4f'
const LIVE = '/component/titles/live'
const DRAFT = '/component/titles/draft'
const OTHER = '/component/titles/other'
const ME = '/users/me'

let store: CwaResourcesStoreInterface
let presence: Presence

function build() {
  setActivePinia(createPinia())
  const storeDefinition = new ResourcesStore('cwa')
  store = storeDefinition.useStore()
  const fetch = vi.fn().mockResolvedValue(undefined)
  const admin = { emptyStack: vi.fn(), resourceStackManager: { forcePublishedVersion: ref<boolean | undefined>(undefined), currentIri: computed(() => undefined), getClosestStackItemByType: () => undefined } }
  const manager = new ResourcesManager({ fetch } as never, storeDefinition, { primaryFetchPath: undefined, liveFor: vi.fn() } as never, new ErrorStore('cwa'), { fetchBatch: vi.fn() } as never, admin as never, {} as never, createApp({}))
  const $cwa = {
    services: new CwaServices(),
    apiUrlBase: 'https://api.test/_api',
    auth: { user: { '@id': ME }, canEdit: computed(() => true) },
    cwaFetch: { fetch },
    resourcesManager: manager,
    resources: {
      findAllPublishableIris: (iri: string) => store.findAllPublishableIris(iri),
      findPublishedComponentIri: (iri: string) => computed(() => store.findPublishedComponentIri(iri)),
      getResource: (iri: string) => computed(() => store.current.byId[iri]),
      displayPageIri: computed(() => '/_/pages/home'),
      isLoading: computed(() => false),
      pageDataIriOf: () => computed(() => undefined),
    },
    admin,
  }
  presence = new Presence($cwa as unknown as Cwa, store, { currentRoute: shallowRef({ path: '/', meta: {} }) } as unknown as Router, CLIENT_ID)
  presence.start(true)
  const sent = () => fetch.mock.calls.map(([, options]) => options.body).filter(body => body.event === REMOVING_EVENT)
  return { $cwa: $cwa as unknown as Cwa, manager, sent }
}

function seedDraftOfLive() {
  store.saveResource({ resource: { '@id': LIVE, '@type': 'Title', 'draftResource': DRAFT, '_metadata': { persisted: true, publishable: { published: true } } } as never })
  store.saveResource({ resource: { '@id': DRAFT, '@type': 'Title', 'publishedResource': LIVE, '_metadata': { persisted: true, publishable: { published: false } } } as never })
}

function deletingEvent(data: Record<string, unknown> = {}, overrides: Record<string, unknown> = {}) {
  return {
    '@type': 'CwaRealtimeEvent',
    'v': 1,
    'clientId': PEER_ID,
    'user': { id: '/users/sam', name: 'Sam' },
    'event': REMOVING_EVENT,
    'iri': LIVE,
    data,
    'sentAt': '2030-01-01T00:00:00.000000+00:00',
    ...overrides,
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2030-01-01T00:00:00Z') })
})

afterEach(() => {
  presence.stop()
  vi.useRealTimers()
})

describe('another window deleting a component (#858)', () => {
  test.each([
    ['another admin', { id: '/users/sam', name: 'Sam' }],
    ['the same admin in another window', { id: ME, name: 'Me' }],
  ])('when %s is deleting it, its draft and live fields here take no typing and say "This component is being deleted."', (_who, user) => {
    const { manager } = build()
    seedDraftOfLive()

    presence.receive(deletingEvent({}, { user }))

    expect(manager.isBusy(DRAFT)).toBe('beingDeleted')
    expect(manager.isBusy(LIVE)).toBe('beingDeleted')
    expect(BUSY_TEXT.beingDeleted).toBe('This component is being deleted.')
  })

  test('a window still on the older version, which sends cwa:deleting, holds it and frees it the same way', () => {
    const { manager } = build()
    seedDraftOfLive()

    presence.receive(deletingEvent({}, { event: 'cwa:deleting' }))
    const held = manager.isBusy(DRAFT)
    presence.receive(deletingEvent({ ended: true }, { event: 'cwa:deleting' }))

    expect([held, manager.isBusy(DRAFT)]).toEqual(['beingDeleted', false])
  })

  test('an idle peer\'s message holds it too', () => {
    const { manager } = build()
    seedDraftOfLive()
    presence.receive({ '@type': 'CwaRealtimeEvent', 'v': 1, 'clientId': PEER_ID, 'user': { id: '/users/sam', name: 'Sam' }, 'event': 'presence', 'iri': null, 'data': { v: 1, state: 'idle', page: '/_/pages/home' } })

    presence.receive(deletingEvent())

    expect(manager.isBusy(DRAFT)).toBe('beingDeleted')
  })

  test('another component stays free', () => {
    const { manager } = build()
    seedDraftOfLive()
    store.saveResource({ resource: { '@id': OTHER, '@type': 'Title', '_metadata': { persisted: true } } as never })

    presence.receive(deletingEvent())

    expect(manager.isBusy(OTHER)).toBe(false)
  })

  test('a component this window has not loaded is not held', () => {
    const { manager } = build()

    presence.receive(deletingEvent())

    expect(manager.isBusy(LIVE)).toBe(false)
  })

  test('this window\'s own message is never taken for another\'s', () => {
    const { manager } = build()
    seedDraftOfLive()

    presence.receive(deletingEvent({}, { clientId: CLIENT_ID }))

    expect(manager.isBusy(LIVE)).toBe(false)
  })

  test('the hold ends once the component is removed here', async () => {
    const { manager } = build()
    seedDraftOfLive()
    presence.receive(deletingEvent())

    store.deleteResource({ resource: DRAFT })
    await nextTick()
    expect(manager.isBusy(LIVE)).toBe('beingDeleted')
    store.deleteResource({ resource: LIVE })
    await nextTick()

    expect(manager.isBusy(LIVE)).toBe(false)
  })

  test('the hold ends when the deleting window says it ended without removing the component', () => {
    const { manager } = build()
    seedDraftOfLive()
    presence.receive(deletingEvent())

    presence.receive(deletingEvent({ ended: true }))

    expect(manager.isBusy(DRAFT)).toBe(false)
  })

  test('the hold ends after a minute if nothing more arrives, so a closed window never holds it for good', async () => {
    const { manager } = build()
    seedDraftOfLive()
    presence.receive(deletingEvent())

    await vi.advanceTimersByTimeAsync(REMOTE_DELETING_MS - 1)
    expect(manager.isBusy(DRAFT)).toBe('beingDeleted')
    await vi.advanceTimersByTimeAsync(1)
    expect(manager.isBusy(DRAFT)).toBe(false)
  })

  test('a message repeated for a component already held never starts the minute again, so repeated sends can\'t keep its fields locked past a minute from the first', async () => {
    const { manager } = build()
    seedDraftOfLive()
    presence.receive(deletingEvent())
    await vi.advanceTimersByTimeAsync(50_000)

    presence.receive(deletingEvent())
    await vi.advanceTimersByTimeAsync(9_999)
    expect(manager.isBusy(DRAFT)).toBe('beingDeleted')
    await vi.advanceTimersByTimeAsync(1)

    expect(manager.isBusy(DRAFT)).toBe(false)
  })

  test('a repeated message holds the component once, so its end frees it', () => {
    const { manager } = build()
    seedDraftOfLive()
    presence.receive(deletingEvent())
    presence.receive(deletingEvent())

    presence.receive(deletingEvent({ ended: true }))

    expect(manager.isBusy(DRAFT)).toBe(false)
  })

  test('stopping real-time ends the hold', () => {
    const { manager } = build()
    seedDraftOfLive()
    presence.receive(deletingEvent())

    presence.stop()

    expect(manager.isBusy(DRAFT)).toBe(false)
  })
})

describe('this window deleting a component (#858)', () => {
  async function announcing() {
    const built = build()
    seedDraftOfLive()
    await realtimeView(built.$cwa).load()
    return built
  }

  test('tells other windows the published component is being deleted, draft and live as one', async () => {
    const { $cwa, sent } = await announcing()

    announceRemoving($cwa, DRAFT, false)
    await vi.advanceTimersByTimeAsync(1000)

    expect(sent()).toEqual([{ clientId: CLIENT_ID, event: REMOVING_EVENT, iri: LIVE, data: { recoverable: false } }])
  })

  test('says it ended when the component is still there afterwards, as after deleting only the draft or a failed delete', async () => {
    const { $cwa, sent } = await announcing()
    const ended = announceRemoving($cwa, DRAFT, false)
    await vi.advanceTimersByTimeAsync(1000)

    store.deleteResource({ resource: DRAFT })
    ended()
    await vi.advanceTimersByTimeAsync(1000)

    expect(sent().map(body => body.data)).toEqual([{ recoverable: false }, { recoverable: false, ended: true }])
    expect(sent()[1]!.iri).toBe(LIVE)
  })

  test('says nothing more once the component is gone, so other windows wait for its removal', async () => {
    const { $cwa, sent } = await announcing()
    const ended = announceRemoving($cwa, DRAFT, false)
    await vi.advanceTimersByTimeAsync(1000)

    store.deleteResource({ resource: DRAFT })
    store.deleteResource({ resource: LIVE })
    ended()
    await vi.advanceTimersByTimeAsync(1000)

    expect(sent().map(body => body.data)).toEqual([{ recoverable: false }])
  })

  test('says whether the component is going to Trash', async () => {
    const { $cwa, sent } = await announcing()

    announceRemoving($cwa, DRAFT, true)
    await vi.advanceTimersByTimeAsync(1000)

    expect(sent()).toEqual([{ clientId: CLIENT_ID, event: 'cwa:resource:removing', iri: LIVE, data: { recoverable: true } }])
  })
})
