// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { consola as logger } from 'consola'
import { computed, ref, shallowRef } from 'vue'
import type { App, Ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import type { NuxtApp } from 'nuxt/app'
import { MercureStore } from '#cwa/storage/stores/mercure/mercure-store'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import { AdminStore } from '#cwa/storage/stores/admin/admin-store'
import * as processComposables from '#cwa/composables/process'
import MercureClient from '#cwa/api/mercure/mercure-client'
import { watchRealtime } from '#cwa/admin/realtime/realtime-start'
import ResourceStackManager from '#cwa/admin/resource-stack-manager'
import type Resources from '#cwa/resources/resources'
import { installFakeEventSource } from '../../../../test/utils/fake-event-source'
import { fakeWriteHeaders } from '../../../../test/utils/fake-write-headers'
import { CwaServices } from '#cwa/cwa-services'

const appCwa = vi.hoisted(() => ({ current: undefined as unknown }))
vi.mock('#cwa/composables/public/cwa', () => ({ useCwa: () => appCwa.current }))
vi.mock('#app/nuxt', () => ({ useNuxtApp: () => ({ vueApp: { _container: null } }) }))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/ComponentFocus.vue', () => ({
  default: { name: 'ComponentFocus', render: () => null },
}))

const IRI = '/component/titles/title'
const DRAFT = '/component/titles/draft'
const PAGE = '/_/pages/home'
const OTHER_TAB = { clientId: '5f0c7e2a-9b1d-4c3e-8f4a-6b7c8d9e0f1a', userId: '/_/users/2', at: '2026-12-10T10:00:00.250+00:00' }

let hub: ReturnType<typeof installFakeEventSource>
const admins: Ref<boolean>[] = []

async function pageWithSelectedComponent({ isAdmin = true, draft = false }: { isAdmin?: boolean, draft?: boolean } = {}) {
  setActivePinia(createPinia())
  const mercureStoreDef = new MercureStore('cwa')
  mercureStoreDef.useStore().hub = 'https://api.test/.well-known/mercure'
  const resourcesStoreDef = new ResourcesStore('cwa')
  const resourcesStore = resourcesStoreDef.useStore()
  resourcesStore.saveResource({ resource: { '@id': IRI, '@type': 'Title', 'title': 'Hello', '_metadata': { persisted: true, ...(draft && { publishable: { published: true, publishedAt: '2026-10-01T00:00:00.000Z' } }) } } })
  draft && resourcesStore.saveResource({ resource: { '@id': DRAFT, '@type': 'Title', 'title': 'Hello again', 'publishedResource': IRI, '_metadata': { persisted: true, publishable: { published: false, publishedAt: null } } } })
  resourcesStore.resetCurrentResources(draft ? [IRI, DRAFT] : [IRI])
  const adminStoreDef = new AdminStore('cwa')
  adminStoreDef.useStore().state.isEditing = true
  const stackManager = new ResourceStackManager(adminStoreDef, resourcesStoreDef, {} as Resources, {} as App)
  stackManager.showManager.value = true
  ;(stackManager as unknown as { currentResourceStack: Ref<unknown[]> }).currentResourceStack.value = [{ iri: IRI, domElements: ref([]), childIris: ref([]) }]
  const admin = ref(isAdmin)
  admins.push(admin)
  const { writeHeaders, setWriteHeader } = fakeWriteHeaders()
  const addError = vi.fn()
  const emptyStack = vi.fn()
  const $cwa = {
    services: new CwaServices(),
    apiUrlBase: 'https://api.test',
    cwaFetch: { setWriteHeader, fetch: vi.fn().mockResolvedValue(undefined) },
    resources: { displayPageIri: computed(() => PAGE), pageDataIriOf: () => computed(() => undefined), findAllPublishableIris: (iri: string) => resourcesStore.findAllPublishableIris(iri) },
    admin: { resourceStackManager: stackManager, emptyStack },
    resourcesManager: { isUpdating: () => false, groupWritesSettled: () => Promise.resolve(), addError, onPreconditionFailed: () => () => undefined },
    auth: { user: { '@id': '/_/users/1' }, get canEdit() {
      return computed(() => admin.value)
    } },
  }
  appCwa.current = $cwa
  const $router = { currentRoute: shallowRef({ path: '/', meta: {} }) }
  const client = new MercureClient(mercureStoreDef, resourcesStoreDef, new FetcherStore('cwa', resourcesStoreDef))
  client.setRequestCount(computed(() => 0))
  client.init()
  watchRealtime({ $cwa: $cwa as never, nuxtApp: { $cwa, $router } as unknown as NuxtApp, resourcesStore: resourcesStoreDef.useStore(), mercureStore: mercureStoreDef.useStore(), setSink: sink => client.setSink(sink) })
  if (isAdmin) {
    await vi.waitFor(() => expect(writeHeaders['X-CWA-Client-Id']).toBeDefined())
  }
  await flushPromises()
  return { resourcesStore, writeHeaders, addError, emptyStack, stackManager }
}

const publicDelete = { '@id': IRI }
const writerEcho = (lastWrite: Record<string, string>) => ({ '@id': IRI, '_metadata': { deleted: true, lastWrite } })

function removedBySomeoneElse(addError: ReturnType<typeof vi.fn>) {
  return addError.mock.calls.filter(([error]) => error.detail === 'The component you had selected was removed by someone else.')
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
  admins.splice(0).forEach((admin) => {
    admin.value = false
  })
  await flushPromises()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('MercureClient: another admin\'s delete with the writer echo (api-components-bundle#706)', () => {
  test.each([
    { arrival: 'the writer echo alone', messages: [writerEcho(OTHER_TAB)], together: false },
    { arrival: 'the public delete, then the writer echo, one after another', messages: [publicDelete, writerEcho(OTHER_TAB)], together: false },
    { arrival: 'the public delete and the writer echo together', messages: [publicDelete, writerEcho(OTHER_TAB)], together: true },
  ])('$arrival removes the component once and stores no stub', async ({ messages, together }) => {
    const { resourcesStore, addError, emptyStack } = await pageWithSelectedComponent()

    for (const message of messages) {
      hub.deliver(message)
      together || await flushPromises()
    }
    await flushPromises()

    expect(resourcesStore.current.byId[IRI]).toBeUndefined()
    expect(resourcesStore.current.currentIds).not.toContain(IRI)
    expect(resourcesStore.new.byId[IRI]).toBeUndefined()
    expect(emptyStack).toHaveBeenCalledOnce()
    expect(removedBySomeoneElse(addError)).toHaveLength(1)
  })

  test('this tab\'s own delete coming back is recognised by its client id, and does nothing more', async () => {
    const { resourcesStore, writeHeaders, addError, emptyStack } = await pageWithSelectedComponent()

    hub.deliver(writerEcho({ ...OTHER_TAB, clientId: writeHeaders['X-CWA-Client-Id']! }))
    await flushPromises()

    expect(resourcesStore.current.byId[IRI]?.data?.title).toBe('Hello')
    expect(resourcesStore.new.byId[IRI]).toBeUndefined()
    expect(emptyStack).not.toHaveBeenCalled()
    expect(addError).not.toHaveBeenCalled()
  })

  test('a delete with no writer, the public delete alone, removes the component as before', async () => {
    const { resourcesStore, addError, emptyStack } = await pageWithSelectedComponent()

    hub.deliver(publicDelete)
    await flushPromises()

    expect(resourcesStore.current.byId[IRI]).toBeUndefined()
    expect(resourcesStore.new.byId[IRI]).toBeUndefined()
    expect(emptyStack).toHaveBeenCalledOnce()
    expect(removedBySomeoneElse(addError)).toHaveLength(1)
  })

  test('the draft of the selected live component deleted by someone else empties the selection and says so', async () => {
    const { resourcesStore, addError, emptyStack, stackManager } = await pageWithSelectedComponent({ draft: true })
    expect(stackManager.currentIri.value).toBe(DRAFT)

    hub.deliver({ '@id': DRAFT })
    await flushPromises()

    expect(resourcesStore.current.byId[DRAFT]).toBeUndefined()
    expect(emptyStack).toHaveBeenCalledOnce()
    expect(addError.mock.calls.map(([error]) => error.detail)).toEqual(['The draft you had selected was removed by someone else.'])
  })

  test('a visitor, who only gets the public delete, keeps the component until Update', async () => {
    const { resourcesStore } = await pageWithSelectedComponent({ isAdmin: false })

    hub.deliver(publicDelete)
    await flushPromises()

    expect(resourcesStore.current.byId[IRI]?.data?.title).toBe('Hello')
    expect(resourcesStore.new.byId[IRI]?.resource).toStrictEqual(publicDelete)
    resourcesStore.mergeNewResources()
    expect(resourcesStore.current.byId[IRI]).toBeUndefined()
  })
})
