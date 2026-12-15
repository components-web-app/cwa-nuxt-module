// @vitest-environment happy-dom
import { describe, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { realtimeHooks, startMercure, stubCwa } from './realtime-harness'

vi.mock('#app/nuxt', () => ({ useNuxtApp: () => ({ vueApp: { _container: null } }) }))

const realtime = realtimeHooks()

const TITLE = '/component/titles/1'
const TEXT = '/component/texts/1'
const OFF_SCREEN = '/component/titles/off-screen'
const NEVER_STORED = '/component/titles/never-stored'
const PAGE = '/_/pages/home'
const OTHER_TAB = { clientId: 'other-tab', userId: '/_/users/2', at: '2026-12-10T10:00:00.250+00:00' }

async function connect(canEdit: boolean) {
  setActivePinia(createPinia())
  const resourcesStoreDef = new ResourcesStore('cwa')
  const resourcesStore = resourcesStoreDef.useStore()
  resourcesStore.saveResource({ resource: { '@id': TITLE, '@type': 'Title', 'title': 'old', '_metadata': { persisted: true, version: 3 } } })
  resourcesStore.saveResource({ resource: { '@id': TEXT, '@type': 'Text', 'text': 'kept', '_metadata': { persisted: true } } })
  resourcesStore.saveResource({ resource: { '@id': OFF_SCREEN, '@type': 'Title', 'title': 'old', '_metadata': { persisted: true } } })
  resourcesStore.resetCurrentResources([TITLE, TEXT])
  const { $cwa, writeHeaders } = stubCwa(resourcesStore, realtime.editor(canEdit), { page: PAGE })
  startMercure({ $cwa, resourcesStoreDef })
  if (canEdit) {
    await vi.waitFor(() => expect(writeHeaders['X-CWA-Client-Id']).toBeDefined())
  }
  await flushPromises()
  return resourcesStore
}

const SEQUENCE = [
  { '@type': 'CwaRealtimeEvent', '@id': TITLE, 'v': 1, 'clientId': 'other-tab', 'user': { id: '/_/users/2', name: 'Sam' }, 'event': 'presence', 'iri': TITLE, 'data': {}, 'sentAt': '2026-12-10T10:00:01Z', 'expiresAt': '2026-12-10T10:00:46Z' },
  { '@id': OFF_SCREEN, '@type': 'Title', 'title': 'off screen', '_metadata': { persisted: true, lastWrite: OTHER_TAB } },
  { '@id': TITLE, '@type': 'Title', 'title': 'stale', '_metadata': { persisted: true, version: 2, lastWrite: OTHER_TAB } },
  { '@id': TITLE, '@type': 'Title', 'title': 'theirs', '_metadata': { persisted: true, version: 4, lastWrite: OTHER_TAB } },
  { '@id': NEVER_STORED, '_metadata': { deleted: true, lastWrite: OTHER_TAB } },
  { '@id': TEXT, '_metadata': { deleted: true, lastWrite: OTHER_TAB } },
]

async function deliverSequence() {
  for (const message of SEQUENCE) {
    await realtime.deliver(message)
  }
}

function shown(resourcesStore: Awaited<ReturnType<typeof connect>>) {
  return Object.fromEntries([TITLE, TEXT, OFF_SCREEN, NEVER_STORED].map((iri) => {
    const data = resourcesStore.current.byId[iri]?.data
    return [iri, data ? { title: data.title, text: data.text } : undefined]
  }))
}

describe('MercureClient: the admin and visitor paths agree on what a message sequence changes', () => {
  test('a visitor who takes the outdated notice\'s update sees what an editor sees applied in place', async () => {
    const visitor = await connect(false)
    await deliverSequence()
    expect(visitor.hasNewResources).toBe(true)
    visitor.mergeNewResources()
    const visitorSees = shown(visitor)

    const editor = await connect(true)
    await deliverSequence()

    expect(editor.hasNewResources).toBe(false)
    expect(shown(editor)).toStrictEqual(visitorSees)
    expect(visitorSees).toStrictEqual({
      [TITLE]: { title: 'theirs', text: undefined },
      [TEXT]: undefined,
      [OFF_SCREEN]: { title: 'old', text: undefined },
      [NEVER_STORED]: undefined,
    })
  })
})
