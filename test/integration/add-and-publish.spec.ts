// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h, nextTick, ref, shallowRef, toRef } from 'vue'
import { mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import * as processComposables from '#cwa/utils/process'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import { AdminStore } from '#cwa/storage/stores/admin/admin-store'
import { ErrorStore } from '#cwa/storage/stores/error/error-store'
import FetchStatusManager from '#cwa/api/fetcher/fetch-status-manager'
import Fetcher from '#cwa/api/fetcher/fetcher'
import { Resources } from '#cwa/resources/resources'
import { ResourcesManager } from '#cwa/resources/resources-manager'
import { ResourceTypeFromIri } from '#cwa/resources/resource-utils'
import Admin from '#cwa/admin/admin'
import { ComponentGroupReorders } from '#cwa/admin/reorder/component-group-reorder'
import { useCwaResource } from '#cwa/composables/cwa-resource'
import { useCwaResourceModel } from '#cwa/composables/cwa-resource-model'
import { NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import ComponentGroup from '#cwa/templates/components/main/ComponentGroup.vue'
import { fakeWriteHeaders } from '../utils/fake-write-headers'
import { CwaServices } from '#cwa/cwa-services'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const holder = vi.hoisted(() => ({ cwa: undefined as any }))
mockNuxtImport('useCwa', () => () => holder.cwa)

const ROUTE = '/_/routes//'
const PAGE = '/_/pages/page'
const GROUP = '/_/component_groups/group'
const POSITION = '/_/component_positions/position'
const EXISTING = '/component/titles/existing'
const ADDED_POSITION = '/_/component_positions/added'
const ADDED = '/component/titles/added'

const CwaComponentTitle = defineComponent({
  props: { iri: { type: String, required: true } },
  setup(props) {
    const resource = useCwaResource(toRef(props, 'iri')).getResource()
    return () => h('h2', resource.value?.data?.title)
  },
})

function createApi() {
  const state = { added: false, publish: undefined as unknown, title: undefined as unknown }
  const metadata = (published: boolean) => ({ persisted: true, publishable: { published } })
  const added = () => ({ '@id': ADDED, '@type': 'Title', 'title': 'Typed', 'componentPositions': [ADDED_POSITION], '_metadata': metadata(state.publish === 'now') })

  function respond(url: string): unknown {
    switch (url.split('?')[0]) {
      case '/_/resource_manifest//':
        return { resource_iris: [{ iri: ROUTE, children: [{ iri: PAGE, children: [{ iri: GROUP, children: [{ iri: POSITION, children: [{ iri: EXISTING, children: [] }] }] }] }] }] }
      case ROUTE:
        return { '@id': ROUTE, '@type': 'Route', 'path': '/', 'page': PAGE, '_metadata': { persisted: true } }
      case PAGE:
        return { '@id': PAGE, '@type': 'Page', 'componentGroups': [GROUP], '_metadata': { persisted: true } }
      case GROUP:
        return { '@id': GROUP, '@type': 'ComponentGroup', 'reference': `top_${PAGE}`, 'componentPositions': state.added ? [POSITION, ADDED_POSITION] : [POSITION], '_metadata': { persisted: true } }
      case POSITION:
        return { '@id': POSITION, '@type': 'ComponentPosition', 'componentGroup': GROUP, 'component': EXISTING, 'sortValue': 0, '_metadata': { persisted: true } }
      case EXISTING:
        return { '@id': EXISTING, '@type': 'Title', 'title': 'Existing', 'componentPositions': [POSITION], '_metadata': metadata(true) }
      case ADDED_POSITION:
        return state.added ? { '@id': ADDED_POSITION, '@type': 'ComponentPosition', 'componentGroup': GROUP, 'component': ADDED, 'sortValue': 1, '_metadata': { persisted: true } } : undefined
      case ADDED:
        return state.added ? added() : undefined
    }
  }

  const later = () => new Promise(resolve => setTimeout(resolve, 5))

  async function raw(url: string) {
    await later()
    const body = respond(url)
    if (!body) {
      throw Object.assign(new Error('Not Found'), { statusCode: 404 })
    }
    return { _data: structuredClone(body), headers: new Headers(), status: 200 }
  }

  async function fetch(url: string, options: { method?: string, body?: any }) {
    await later()
    if (options.method === 'POST' && url === '/component/titles') {
      state.added = true
      state.publish = options.body.publishedAt
      state.title = options.body.title
      return added()
    }
    if (url === `${GROUP}/order`) {
      return { sortValues: { [POSITION]: 0, ...(state.added ? { [ADDED_POSITION]: 1 } : {}) } }
    }
    throw Object.assign(new Error('Not Found'), { statusCode: 404 })
  }

  return { state, raw, fetch }
}

let wrapper: VueWrapper<any> | undefined

async function settle() {
  await new Promise(resolve => setTimeout(resolve, 30))
}

async function openPageAdding() {
  ResourceTypeFromIri.setPathPrefix(undefined)
  setActivePinia(createPinia())
  vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: false, isClient: true })
  const api = createApi()
  const resourcesStoreDef = new ResourcesStore('cwa')
  const fetcherStoreDef = new FetcherStore('cwa')
  const adminStoreDef = new AdminStore('cwa')
  const cwaFetch = { setWriteHeader: fakeWriteHeaders().setWriteHeader, fetch: Object.assign(vi.fn(api.fetch), { raw: api.raw }) }
  const $router = { currentRoute: shallowRef({ path: '/', query: {}, meta: {} }) }
  const manager = new FetchStatusManager(fetcherStoreDef, { observeExpiry() {}, connectForMissingPage() {}, liveFor() {} } as never, {} as never, resourcesStoreDef, undefined, { runWithContext: (fn: () => unknown) => fn() } as never)
  const fetcher = new Fetcher(cwaFetch as never, manager, $router as never, resourcesStoreDef)
  const resources = new Resources(resourcesStoreDef, fetcherStoreDef)
  const events = new CwaEvents(CWA_EVENTS)
  const admin = new Admin(adminStoreDef, resourcesStoreDef, resources, {} as never, events)
  const resourcesManager = new ResourcesManager(cwaFetch as never, resourcesStoreDef, manager, new ErrorStore('cwa'), fetcher, admin, resources, { config: { globalProperties: {} } } as never)
  holder.cwa = {
    services: new CwaServices(),
    realtimeConfig: { enabled: false },
    apiUrlBase: 'https://api.test',
    cwaFetch,
    resources,
    resourcesManager,
    admin,
    events,
    componentGroupReorders: new ComponentGroupReorders(admin, resources, resourcesManager),
    auth: { isAdmin: computed(() => true), canEdit: computed(() => true), signedIn: computed(() => true), user: { '@id': '/users/1' }, hasRole: () => true },
    isStaticRender: false,
    addUniquePromise: async (_group: string, _key: string, fn: () => Promise<void>) => fn(),
    fetchResource: (event: any) => fetcher.fetchResource(event),
  }

  await fetcher.fetchRoute({ path: '/', params: {}, matched: [{}], meta: { cwa: { fetch: true } }, query: {}, fullPath: '/' } as never)
  admin.toggleEdit(true)
  wrapper = mount(ComponentGroup, { props: { reference: 'top', location: PAGE }, attachTo: document.body, global: { components: { CwaComponentTitle } } })
  await settle()

  ;(resourcesManager as unknown as { _addResourceEvent: { value: unknown } })._addResourceEvent.value = {
    targetIri: POSITION,
    addAfter: true,
    closest: { position: POSITION, group: GROUP },
  }
  await resourcesManager.setAddResourceEventResource('Title', '/component/titles', true, false, { title: 'Typed' })
  await settle()
  return { api, resourcesManager, wrapper }
}

afterEach(async () => {
  wrapper?.unmount()
  wrapper = undefined
  await settle()
  vi.restoreAllMocks()
})

describe('Add and publish', () => {
  test.each([
    { action: 'Add and publish', publish: true },
    { action: 'Add draft', publish: false },
  ])('$action goes straight from what was typed to the added component, with no spinner or empty frame', async ({ publish }) => {
    const { api, resourcesManager, wrapper } = await openPageAdding()
    expect(wrapper.text()).toBe('ExistingTyped')

    const frames: string[] = []
    const observer = new MutationObserver(() => {
      frames.push(wrapper.element.querySelector('[role="status"]') ? `${wrapper.text()} (spinner)` : wrapper.text())
    })
    observer.observe(wrapper.element.parentElement!, { childList: true, subtree: true, characterData: true, attributes: true })

    const created = await resourcesManager.addResourceAction(publish)
    await settle()
    observer.disconnect()

    expect(api.state.publish).toBe(publish ? 'now' : null)
    expect(created?.['@id']).toBe(ADDED)
    expect(frames.filter(frame => frame !== 'ExistingTyped')).toEqual([])
    expect(wrapper.text()).toBe('ExistingTyped')
    expect(wrapper.findAllComponents(CwaComponentTitle).map(title => title.props('iri'))).toEqual([EXISTING, ADDED])
  })

  test.each([
    { action: 'Add and publish', publish: true },
    { action: 'Add draft', publish: false },
    { action: 'Add', publish: undefined },
  ])('$action pressed right after typing sends what was typed, without waiting for the save delay', async ({ publish }) => {
    const { api, resourcesManager } = await openPageAdding()
    let title!: ReturnType<typeof useCwaResourceModel<string>>
    const field = mount(defineComponent({
      setup() {
        title = useCwaResourceModel<string>(ref(NEW_RESOURCE_IRI), 'title', { debounceTime: 60000 })
        return () => null
      },
    }))

    title.model.value = 'Typed just before Add'
    await nextTick()
    await resourcesManager.addResourceAction(publish)

    expect(api.state.title).toBe('Typed just before Add')
    field.unmount()
  })
})
