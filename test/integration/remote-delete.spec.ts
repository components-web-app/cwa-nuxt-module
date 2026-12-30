// @vitest-environment happy-dom
import { describe, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { realtimeHooks, selectedIn, startMercure, stubCwa } from './realtime-harness'

const appCwa = vi.hoisted(() => ({ current: undefined as unknown }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => appCwa.current }))
const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => toast }))
vi.mock('#app/nuxt', () => ({ useNuxtApp: () => ({ vueApp: { _container: null } }) }))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/ComponentFocus.vue', () => ({
  default: { name: 'ComponentFocus', render: () => null },
}))

const IRI = '/component/titles/title'
const DRAFT = '/component/titles/draft'
const PAGE = '/_/pages/home'
const OTHER_TAB = { clientId: '5f0c7e2a-9b1d-4c3e-8f4a-6b7c8d9e0f1a', userId: '/_/users/2', at: '2026-12-10T10:00:00.250+00:00' }

const realtime = realtimeHooks()

async function pageWithSelectedComponent({ isAdmin = true, draft = false }: { isAdmin?: boolean, draft?: boolean } = {}) {
  setActivePinia(createPinia())
  const resourcesStoreDef = new ResourcesStore('cwa')
  const resourcesStore = resourcesStoreDef.useStore()
  resourcesStore.saveResource({ resource: { '@id': IRI, '@type': 'Title', 'title': 'Hello', '_metadata': { persisted: true, ...(draft && { publishable: { published: true, publishedAt: '2026-10-01T00:00:00.000Z' } }) } } })
  draft && resourcesStore.saveResource({ resource: { '@id': DRAFT, '@type': 'Title', 'title': 'Hello again', 'publishedResource': IRI, '_metadata': { persisted: true, publishable: { published: false, publishedAt: null } } } })
  resourcesStore.resetCurrentResources(draft ? [IRI, DRAFT] : [IRI])
  const { stackManager } = selectedIn(resourcesStoreDef, IRI)
  const { $cwa, writeHeaders, addError, emptyStack } = stubCwa(resourcesStore, realtime.editor(isAdmin), { page: PAGE, stackManager })
  appCwa.current = $cwa
  startMercure({ $cwa, resourcesStoreDef })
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

describe('MercureClient: another admin\'s delete with the writer echo (api-components-bundle#706)', () => {
  test.each([
    { arrival: 'the writer echo alone', messages: [writerEcho(OTHER_TAB)], together: false },
    { arrival: 'the public delete, then the writer echo, one after another', messages: [publicDelete, writerEcho(OTHER_TAB)], together: false },
    { arrival: 'the public delete and the writer echo together', messages: [publicDelete, writerEcho(OTHER_TAB)], together: true },
  ])('$arrival removes the component once and stores no stub', async ({ messages, together }) => {
    const { resourcesStore, addError, emptyStack } = await pageWithSelectedComponent()

    for (const message of messages) {
      realtime.hub.deliver(message)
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

    realtime.hub.deliver(writerEcho({ ...OTHER_TAB, clientId: writeHeaders['X-CWA-Client-Id']! }))
    await flushPromises()

    expect(resourcesStore.current.byId[IRI]?.data?.title).toBe('Hello')
    expect(resourcesStore.new.byId[IRI]).toBeUndefined()
    expect(emptyStack).not.toHaveBeenCalled()
    expect(addError).not.toHaveBeenCalled()
  })

  test('a delete with no writer, the public delete alone, removes the component as before', async () => {
    const { resourcesStore, addError, emptyStack } = await pageWithSelectedComponent()

    realtime.hub.deliver(publicDelete)
    await flushPromises()

    expect(resourcesStore.current.byId[IRI]).toBeUndefined()
    expect(resourcesStore.new.byId[IRI]).toBeUndefined()
    expect(emptyStack).toHaveBeenCalledOnce()
    expect(removedBySomeoneElse(addError)).toHaveLength(1)
  })

  test('the draft of the selected live component deleted by someone else moves the selection to the live component and says so', async () => {
    const { resourcesStore, addError, emptyStack, stackManager } = await pageWithSelectedComponent({ draft: true })
    expect(stackManager.currentIri.value).toBe(DRAFT)

    realtime.hub.deliver({ '@id': DRAFT })
    await flushPromises()

    expect(resourcesStore.current.byId[DRAFT]).toBeUndefined()
    expect(emptyStack).not.toHaveBeenCalled()
    expect(stackManager.currentIri.value).toBe(IRI)
    expect(toast.show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tone: 'info', title: 'Draft deleted by someone else' }))
    expect(addError).not.toHaveBeenCalled()
  })

  test('a visitor, who only gets the public delete, keeps the component until Update', async () => {
    const { resourcesStore } = await pageWithSelectedComponent({ isAdmin: false })

    realtime.hub.deliver(publicDelete)
    await flushPromises()

    expect(resourcesStore.current.byId[IRI]?.data?.title).toBe('Hello')
    expect(resourcesStore.new.byId[IRI]?.resource).toStrictEqual(publicDelete)
    resourcesStore.mergeNewResources()
    expect(resourcesStore.current.byId[IRI]).toBeUndefined()
  })
})
