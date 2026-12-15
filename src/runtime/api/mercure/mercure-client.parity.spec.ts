// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { consola as logger } from 'consola'
import { computed, ref, shallowRef } from 'vue'
import type { Ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import type { NuxtApp } from 'nuxt/app'
import { MercureStore } from '#cwa/storage/stores/mercure/mercure-store'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import * as processComposables from '#cwa/composables/process'
import MercureClient from '#cwa/api/mercure/mercure-client'
import { watchRealtime } from '#cwa/admin/realtime/realtime-start'
import { installFakeEventSource } from '../../../../test/utils/fake-event-source'
import { fakeWriteHeaders } from '../../../../test/utils/fake-write-headers'
import { CwaServices } from '#cwa/cwa-services'

vi.mock('#app/nuxt', () => ({ useNuxtApp: () => ({ vueApp: { _container: null } }) }))

const TITLE = '/component/titles/1'
const TEXT = '/component/texts/1'
const OFF_SCREEN = '/component/titles/off-screen'
const NEVER_STORED = '/component/titles/never-stored'
const PAGE = '/_/pages/home'
const OTHER_TAB = { clientId: 'other-tab', userId: '/_/users/2', at: '2026-12-10T10:00:00.250+00:00' }

let hub: ReturnType<typeof installFakeEventSource>
const editors: Ref<boolean>[] = []

async function connect(canEdit: boolean) {
  setActivePinia(createPinia())
  const mercureStoreDef = new MercureStore('cwa')
  mercureStoreDef.useStore().hub = 'https://api.test/.well-known/mercure'
  const resourcesStoreDef = new ResourcesStore('cwa')
  const resourcesStore = resourcesStoreDef.useStore()
  resourcesStore.saveResource({ resource: { '@id': TITLE, '@type': 'Title', 'title': 'old', '_metadata': { persisted: true, version: 3 } } })
  resourcesStore.saveResource({ resource: { '@id': TEXT, '@type': 'Text', 'text': 'kept', '_metadata': { persisted: true } } })
  resourcesStore.saveResource({ resource: { '@id': OFF_SCREEN, '@type': 'Title', 'title': 'old', '_metadata': { persisted: true } } })
  resourcesStore.resetCurrentResources([TITLE, TEXT])
  const editor = ref(canEdit)
  editors.push(editor)
  const { writeHeaders, setWriteHeader } = fakeWriteHeaders()
  const $cwa = {
    services: new CwaServices(),
    apiUrlBase: 'https://api.test',
    cwaFetch: { setWriteHeader, fetch: vi.fn().mockResolvedValue(undefined) },
    resourcesManager: { isUpdating: () => false, groupWritesSettled: () => Promise.resolve(), onPreconditionFailed: () => () => undefined },
    resources: { displayPageIri: computed(() => PAGE), pageDataIriOf: () => computed(() => undefined), findAllPublishableIris: (iri: string) => resourcesStore.findAllPublishableIris(iri) },
    admin: { resourceStackManager: { currentIri: computed(() => undefined), resourceStack: computed(() => []), getClosestStackItemByType: () => undefined }, emptyStack: vi.fn() },
    auth: { user: { '@id': '/_/users/1' }, get canEdit() {
      return computed(() => editor.value)
    } },
  }
  const $router = { currentRoute: shallowRef({ path: '/', meta: {} }) }
  const client = new MercureClient(mercureStoreDef, resourcesStoreDef, new FetcherStore('cwa', resourcesStoreDef))
  client.setRequestCount(computed(() => 0))
  client.init()
  watchRealtime({ $cwa: $cwa as never, nuxtApp: { $cwa, $router } as unknown as NuxtApp, resourcesStore, mercureStore: mercureStoreDef.useStore(), setSink: sink => client.setSink(sink) })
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
    hub.deliver(message)
    await flushPromises()
  }
}

function shown(resourcesStore: Awaited<ReturnType<typeof connect>>) {
  return Object.fromEntries([TITLE, TEXT, OFF_SCREEN, NEVER_STORED].map((iri) => {
    const data = resourcesStore.current.byId[iri]?.data
    return [iri, data ? { title: data.title, text: data.text } : undefined]
  }))
}

beforeAll(() => {
  logger.wrapAll()
  logger.mockTypes(() => vi.fn())
})

beforeEach(() => {
  vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: false, isClient: true })
  hub = installFakeEventSource()
})

afterEach(async () => {
  editors.splice(0).forEach((editor) => {
    editor.value = false
  })
  await flushPromises()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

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
