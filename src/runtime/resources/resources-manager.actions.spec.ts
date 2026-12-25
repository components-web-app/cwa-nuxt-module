import { afterEach, describe, expect, test, vi } from 'vitest'
import { createApp } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { ResourcesManager } from './resources-manager'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { ErrorStore } from '#cwa/storage/stores/error/error-store'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { CwaActionRefused, CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const LIVE = '/component/titles/live'
const DRAFT = '/component/titles/draft'

function setup() {
  setActivePinia(createPinia())
  const storeDefinition = new ResourcesStore('cwa')
  const store = storeDefinition.useStore()
  const fetch = vi.fn()
  const events = new CwaEvents(CWA_EVENTS)
  const admin = { emptyStack: vi.fn(), resourceStackManager: { forcePublishedVersion: { value: undefined as boolean | undefined }, followPublished: vi.fn() } }
  const manager = new ResourcesManager({ fetch, events } as never, storeDefinition, { primaryFetchPath: undefined, liveFor: vi.fn() } as never, new ErrorStore('cwa'), { fetchBatch: vi.fn() } as never, admin as never, {} as never, createApp({}))
  store.saveResource({ resource: { '@id': LIVE, '@type': 'Title', 'title': 'Live', 'draftResource': DRAFT, '_metadata': { persisted: true, publishable: { published: true } } } })
  store.saveResource({ resource: { '@id': DRAFT, '@type': 'Title', 'title': 'Draft', 'publishedResource': LIVE, '_metadata': { persisted: true, publishable: { published: false } } } })
  return { store, fetch, events, manager }
}

const published: CwaResource = { '@id': LIVE, '@type': 'Title', 'title': 'Draft', '_metadata': { persisted: true, publishable: { published: true } } }

afterEach(() => {
  vi.restoreAllMocks()
})

describe('a publish runs through the publish wrappers', () => {
  test('the wrappers surround the request, inside the edit hold, and are told the live and draft IRIs', async () => {
    const { fetch, events, manager } = setup()
    const order: string[] = []
    fetch.mockImplementation(async () => {
      order.push('request')
      return published
    })
    events.wrap('publish', async (action, next) => {
      order.push(`before ${action.iri} ${action.targetIri} held=${manager.isBusy(LIVE)}`)
      await next()
      order.push('after')
    })

    await manager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })

    expect(order).toEqual([`before ${LIVE} ${DRAFT} held=publishing`, 'request', 'after'])
  })

  test('cwa:resource:published is told only after the answer is stored and every wrapper has returned, with at for a scheduled publish', async () => {
    const { fetch, events, manager, store } = setup()
    fetch.mockResolvedValueOnce(published)
    fetch.mockResolvedValueOnce({ ...published, '@id': DRAFT })
    const heard: unknown[] = []
    events.wrap('publish', async (_action, next) => {
      await next()
      heard.push('wrapper returned')
    })
    events.on('cwa:resource:published', (payload) => {
      heard.push([payload, store.current.byId[DRAFT] === undefined])
    })

    await manager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })
    store.saveResource({ resource: { '@id': DRAFT, '@type': 'Title', 'publishedResource': LIVE, '_metadata': { persisted: true, publishable: { published: false } } } })
    await manager.updateResource({ endpoint: DRAFT, data: { publishedAt: '2027-01-01T00:00:00.000Z' } })

    expect(heard).toEqual([
      'wrapper returned',
      [{ iri: LIVE, targetIri: DRAFT }, true],
      'wrapper returned',
      [{ iri: LIVE, targetIri: DRAFT, at: '2027-01-01T00:00:00.000Z' }, false],
    ])
  })

  test('a wrapper that does not continue stops the publish: nothing is sent, nothing is told and the hold comes off', async () => {
    const { fetch, events, manager } = setup()
    const told = vi.fn()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    events.on('cwa:resource:published', told)
    events.wrap('publish', async () => undefined)

    await expect(manager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })).resolves.toBeUndefined()

    expect([fetch.mock.calls.length, told.mock.calls.length, manager.isBusy(LIVE)]).toEqual([0, 0, false])
  })

  test('cancelling a schedule and an ordinary save are not publishes', async () => {
    const { fetch, events, manager } = setup()
    fetch.mockResolvedValue({ ...published, '@id': DRAFT })
    const wrapper = vi.fn(async (_action, next) => next())
    events.wrap('publish', wrapper)

    await manager.updateResource({ endpoint: DRAFT, data: { publishedAt: null } })
    await manager.updateResource({ endpoint: DRAFT, data: { title: 'Typed' } })

    expect([fetch.mock.calls.length, wrapper.mock.calls.length]).toEqual([2, 0])
  })

  test('a publish the module refuses rejects the wrapper\'s next with CwaActionRefused, and one that publishes gives next the live resource', async () => {
    const { fetch, events, manager, store } = setup()
    fetch.mockRejectedValueOnce(Object.assign(new Error('Boom'), { statusCode: 500 }))
    fetch.mockResolvedValueOnce(published)
    const nexts: unknown[] = []
    events.wrap('publish', async (_action, next) => {
      nexts.push(await next().catch(error => error))
    })

    await expect(manager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })).resolves.toBeUndefined()
    store.saveResource({ resource: { '@id': DRAFT, '@type': 'Title', 'publishedResource': LIVE, '_metadata': { persisted: true, publishable: { published: false } } } })
    await manager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })

    expect(nexts[0]).toBeInstanceOf(CwaActionRefused)
    expect(nexts[1]).toMatchObject({ '@id': LIVE })
  })

  test('a publish that fails is not told as published, and the wrapper\'s finally still runs once', async () => {
    const { fetch, events, manager } = setup()
    fetch.mockRejectedValueOnce(Object.assign(new Error('Boom'), { statusCode: 500 }))
    const told = vi.fn()
    const released = vi.fn()
    events.on('cwa:resource:published', told)
    events.wrap('publish', async (_action, next) => {
      try {
        return await next()
      }
      finally {
        released()
      }
    })

    await manager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } })

    expect([told.mock.calls.length, released.mock.calls.length]).toEqual([0, 1])
  })
})
