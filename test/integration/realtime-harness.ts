import { afterEach, beforeAll, beforeEach, vi } from 'vitest'
import { computed, createApp, ref, shallowRef } from 'vue'
import type { App, ComputedRef, Ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { consola as logger } from 'consola'
import type { NuxtApp } from 'nuxt/app'
import { createPinia, setActivePinia } from 'pinia'
import { MercureStore } from '#cwa/storage/stores/mercure/mercure-store'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import { ErrorStore } from '#cwa/storage/stores/error/error-store'
import { AdminStore } from '#cwa/storage/stores/admin/admin-store'
import * as processComposables from '#cwa/utils/process'
import MercureClient from '#cwa/api/mercure/mercure-client'
import { watchRealtime } from '#cwa/admin/realtime/realtime-start'
import ResourceStackManager from '#cwa/admin/resource-stack-manager'
import { ResourcesManager } from '#cwa/resources/resources-manager'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type { Resources } from '#cwa/resources/resources'
import type Fetcher from '#cwa/api/fetcher/fetcher'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'
import { installFakeEventSource } from '../utils/fake-event-source'
import { fakeWriteHeaders } from '../utils/fake-write-headers'
import { fakeAdmin } from '../utils/fake-admin'

export const HUB = 'https://api.test/.well-known/mercure'

type ResourcesStoreState = ReturnType<ResourcesStore['useStore']>

export function realtimeHooks() {
  const editors: Ref<boolean>[] = []
  let hub!: ReturnType<typeof installFakeEventSource>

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

  return {
    get hub() {
      return hub
    },
    editor(canEdit: boolean) {
      const editor = ref(canEdit)
      editors.push(editor)
      return editor
    },
    async deliver(data: unknown) {
      hub.deliver(data)
      await flushPromises()
    },
  }
}

export function stubCwa(resourcesStore: ResourcesStoreState, canEdit: Ref<boolean>, { page = '/_/pages/home', user = '/_/users/1', stackManager }: { page?: string, user?: string, stackManager?: ResourceStackManager } = {}) {
  const { writeHeaders, setWriteHeader } = fakeWriteHeaders()
  const fetch = vi.fn().mockResolvedValue(undefined)
  const addError = vi.fn()
  const emptyStack = vi.fn()
  const $cwa = {
    services: new CwaServices(),
    events: new CwaEvents(CWA_EVENTS),
    realtimeConfig: undefined as { enabled?: boolean } | undefined,
    apiUrlBase: 'https://api.test',
    cwaFetch: { setWriteHeader, fetch },
    resourcesManager: { isUpdating: () => false, groupWritesSettled: () => Promise.resolve(), addError, onPreconditionFailed: () => () => undefined },
    resources: { displayPageIri: computed(() => page), pageDataIriOf: () => computed(() => undefined), findAllPublishableIris: (iri: string) => resourcesStore.findAllPublishableIris(iri) },
    admin: { resourceStackManager: stackManager ?? { currentIri: computed(() => undefined), resourceStack: computed(() => []), getClosestStackItemByType: () => undefined }, emptyStack },
    auth: { user: { '@id': user }, canEdit: computed(() => canEdit.value) },
  }
  return { $cwa, writeHeaders, fetch, addError, emptyStack }
}

export function selectedIn(resourcesStoreDef: ResourcesStore, iri?: string) {
  const adminStoreDef = new AdminStore('cwa')
  adminStoreDef.useStore().state.isEditing = true
  const stackManager = new ResourceStackManager(adminStoreDef, resourcesStoreDef, {} as Resources, {} as App)
  stackManager.showManager.value = true
  const select = (selected: string | undefined) => {
    (stackManager as unknown as { currentResourceStack: Ref<unknown[]> }).currentResourceStack.value = selected ? [{ iri: selected, domElements: ref([]), childIris: ref([]) }] : []
  }
  iri && select(iri)
  return { stackManager, select }
}

export function startMercure({ $cwa, resourcesStoreDef, fetcherStoreDef, fetcher, requestCount, hub = HUB, $router = { currentRoute: shallowRef({ path: '/', query: {}, meta: {} }) } }: { $cwa: object, resourcesStoreDef: ResourcesStore, fetcherStoreDef?: FetcherStore, fetcher?: Fetcher, requestCount?: ComputedRef<number>, hub?: string, $router?: object }) {
  const mercureStoreDef = new MercureStore('cwa')
  mercureStoreDef.useStore().hub = hub
  const client = new MercureClient(mercureStoreDef, resourcesStoreDef, fetcherStoreDef ?? new FetcherStore('cwa'))
  fetcher && client.setFetcher(fetcher)
  client.setRequestCount(requestCount ?? computed(() => 0))
  client.init()
  const nuxtApp = { $cwa, $router, runWithContext: (fn: () => unknown) => fn() } as unknown as NuxtApp
  watchRealtime({ $cwa: $cwa as Cwa, nuxtApp, resourcesStore: resourcesStoreDef.useStore(), mercureStore: mercureStoreDef.useStore(), setSink: sink => client.setSink(sink) })
  return client
}

export function editingCwa({ isAdmin, realtime = false, fetcher, liveFor = vi.fn() }: { isAdmin: Ref<boolean>, realtime?: boolean, fetcher?: Fetcher, liveFor?: (iri: string) => Promise<string | undefined> | undefined }) {
  setActivePinia(createPinia())
  const resourcesStoreDef = new ResourcesStore('cwa')
  const store = resourcesStoreDef.useStore()
  const api = vi.fn()
  const fetch = vi.fn((path: string, options: unknown) => path === '/_/realtime' ? Promise.resolve(undefined) : api(path, options))
  const { stackManager: resourceStackManager, select } = selectedIn(resourcesStoreDef)
  const adminFake = fakeAdmin()
  const admin = {
    isEditing: true,
    emptyStack: vi.fn(() => {
      select(undefined)
      resourceStackManager.showManager.value = false
    }),
    ...adminFake.admin,
    resourceStackManager,
  }
  const resources = {
    getResource: (iri: string) => computed(() => store.current.byId[iri]),
    displayPageIri: computed(() => '/_/pages/home'),
    isLoading: computed(() => false),
    pageDataIriOf: () => computed(() => undefined),
    findAllPublishableIris: (iri: string) => store.findAllPublishableIris(iri),
  }
  const cwaFetch = { fetch, events: adminFake.events, ...fakeWriteHeaders() }
  const $cwa: Record<string, unknown> = {
    services: new CwaServices(),
    realtimeConfig: realtime ? undefined : { enabled: false },
    apiUrlBase: 'https://api.test',
    cwaFetch,
    admin,
    events: adminFake.events,
    resources,
    auth: { user: { '@id': '/_/users/1' }, canEdit: computed(() => isAdmin.value) },
  }
  const app = createApp({})
  app.config.globalProperties.$cwa = $cwa as never
  const resourcesManager = new ResourcesManager(cwaFetch as never, resourcesStoreDef, { primaryFetchPath: undefined, liveFor } as never, new ErrorStore('cwa'), { fetchBatch: vi.fn() } as never, admin as never, resources as never, app)
  $cwa.resourcesManager = resourcesManager
  const connect = () => startMercure({ $cwa, resourcesStoreDef, fetcher, requestCount: resourcesManager.requestCount })

  function seed(resource: CwaResource) {
    store.saveResource({ resource })
    store.resetCurrentResources([...store.current.currentIds, resource['@id']])
  }

  function sent() {
    return api.mock.calls.map(([path, options]) => ({ path, method: options.method, ifMatch: options.headers['If-Match'], body: options.body }))
  }

  return { $cwa, connect, store, api, resourcesManager, resourceStackManager, select, cwaFetch, seed, sent }
}
