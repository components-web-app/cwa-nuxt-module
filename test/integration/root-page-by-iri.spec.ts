// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, createApp, defineComponent, h, shallowRef } from 'vue'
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
import { CwaServices } from '#cwa/cwa-services'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'
import { CwaPage, CwaRootPage } from '#components'

const holder = vi.hoisted(() => ({ cwa: undefined as any }))
mockNuxtImport('useCwa', () => () => holder.cwa)

const PARENT = '/_/pages/parent'
const CHILD = '/_/pages/child'
const MANIFEST = '/_/resource_manifest/child'

const CwaPageParent = defineComponent({
  setup() {
    return () => h('section', [h('h1', 'Parent page'), h(CwaPage)])
  },
})
const CwaPageChild = defineComponent({
  setup() {
    return () => h('article', 'Child page')
  },
})

const records: Record<string, unknown> = {
  [MANIFEST]: { resource_iris: [{ iri: PARENT, children: [] }, { iri: CHILD, children: [] }] },
  [PARENT]: { '@id': PARENT, '@type': 'Page', 'uiComponent': 'CwaPageParent', 'componentGroups': [], '_metadata': { persisted: true } },
  [CHILD]: { '@id': CHILD, '@type': 'Page', 'uiComponent': 'CwaPageChild', 'parentPage': PARENT, 'componentGroups': [], '_metadata': { persisted: true } },
}

let wrapper: VueWrapper<any> | undefined

async function raw(url: string) {
  await new Promise(resolve => setTimeout(resolve, 5))
  const body = records[url.split('?')[0]!]
  if (!body) {
    throw Object.assign(new Error('Not Found'), { statusCode: 404, status: 404 })
  }
  return { _data: structuredClone(body), headers: new Headers(), status: 200 }
}

async function loadByIri(fetch: { iri: string, manifestPath?: string }) {
  ResourceTypeFromIri.setPathPrefix(undefined)
  setActivePinia(createPinia())
  const resourcesStoreDef = new ResourcesStore('cwa')
  const fetcherStoreDef = new FetcherStore('cwa')
  const cwaFetch = { setWriteHeader() {}, fetch: Object.assign(vi.fn(), { raw }) }
  const $router = { currentRoute: shallowRef({ path: '/share/anything', query: {}, meta: {} }) }
  const manager = new FetchStatusManager(fetcherStoreDef, { observeExpiry() {}, connectForMissingPage() {}, liveFor() {} } as never, {} as never, resourcesStoreDef, undefined, { runWithContext: (fn: () => unknown) => fn() } as never)
  const fetcher = new Fetcher(cwaFetch as never, manager, $router as never, resourcesStoreDef)
  const resources = new Resources(resourcesStoreDef, fetcherStoreDef)
  const events = new CwaEvents(CWA_EVENTS)
  const admin = new Admin(new AdminStore('cwa'), resourcesStoreDef, resources, {} as never, events)
  const resourcesManager = new ResourcesManager(cwaFetch as never, resourcesStoreDef, manager, new ErrorStore('cwa'), fetcher, admin, resources, createApp({}))
  holder.cwa = {
    services: new CwaServices(),
    resources,
    resourcesManager,
    admin,
    events,
    auth: { isAdmin: computed(() => false), canEdit: computed(() => false), signedIn: computed(() => false), user: undefined, hasRole: () => false },
    siteConfig: { config: { siteName: 'Site', fallbackTitle: false } },
    isStaticRender: false,
  }

  await fetcher.fetchRoute({ path: '/share/anything', params: { slug: 'anything' }, matched: [{}], meta: { cwa: { fetch } }, query: {}, fullPath: '/share/anything' } as never)
  wrapper = mount(defineComponent({ setup: () => () => h(CwaRootPage) }), { attachTo: document.body, global: { components: { CwaPageParent, CwaPageChild } } })
  await vi.waitFor(() => expect(wrapper!.text()).not.toBe(''))
  await new Promise(resolve => setTimeout(resolve, 30))
  return wrapper
}

beforeEach(() => {
  vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: false, isClient: true })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.restoreAllMocks()
})

describe('an app\'s own Nuxt page that loads a CWA page by IRI and renders <CwaRootPage />', () => {
  test('shows the named child page inside its parent page, as the manifest nests them', async () => {
    const page = await loadByIri({ iri: CHILD, manifestPath: MANIFEST })

    expect(page.find('section h1').text()).toBe('Parent page')
    expect(page.find('section article').text()).toBe('Child page')
  })

  test('shows only the named page, with no parent page, when it is given no manifestPath', async () => {
    const page = await loadByIri({ iri: CHILD })

    expect(page.find('article').text()).toBe('Child page')
    expect(page.find('section').exists()).toBe(false)
  })
})
