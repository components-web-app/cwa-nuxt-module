// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h, ref, shallowRef, toRef } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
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
import { CwaResourceTypes, ResourceTypeFromIri } from '#cwa/resources/resource-utils'
import Admin from '#cwa/admin/admin'
import { ComponentGroupReorders } from '#cwa/admin/reorder/component-group-reorder'
import { useCwaResource } from '#cwa/composables/cwa-resource'
import ComponentGroup from '#cwa/templates/components/main/ComponentGroup.vue'
import InfoTab from '#cwa/templates/components/main/admin/resource-manager/_tabs/Info.vue'
import { CwaServices } from '#cwa/cwa-services'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const holder = vi.hoisted(() => ({ cwa: undefined as any }))
mockNuxtImport('useCwa', () => () => holder.cwa)

const confirm = vi.hoisted(() => {
  const answers: string[] = []
  return {
    answers,
    confirmChoice: vi.fn(async (_app: unknown, options: { work?: (choice: string) => Promise<unknown> }) => {
      const answer = answers.shift() ?? 'extra'
      await options.work?.(answer)
      return answer
    }),
    editingNotice: vi.fn(async () => undefined),
  }
})
vi.mock('#cwa/admin/dialogs/resource-confirm', () => ({ confirmChoice: confirm.confirmChoice, editingNotice: confirm.editingNotice }))
vi.mock('#cwa/admin/components/component-trash', async importOriginal => ({
  ...await importOriginal<typeof import('#cwa/admin/components/component-trash')>(),
  hasTrash: async () => false,
}))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/ComponentFocus.vue', () => ({
  default: { name: 'ComponentFocus', render: () => null },
}))

const ROUTE = '/_/routes//'
const PAGE = '/_/pages/page'
const GROUP = '/_/component_groups/group'
const POSITION = '/_/component_positions/position'
const LIVE = '/component/titles/live'
const DRAFT = '/component/titles/draft'

const CwaComponentTitle = defineComponent({
  props: { iri: { type: String, required: true } },
  setup(props) {
    const resource = useCwaResource(toRef(props, 'iri')).getResource()
    return () => h('h2', resource.value?.data?.title)
  },
})

function gate() {
  let open!: () => void
  const opened = new Promise<void>((resolve) => {
    open = resolve
  })
  return { opened, open }
}

function createApi() {
  const state = { draftDeleted: false, liveDeleted: false, deleteAnswer: gate(), positionRead: undefined as ReturnType<typeof gate> | undefined }
  const metadata = (published: boolean) => ({ persisted: true, publishable: { published } })
  const shown = () => state.draftDeleted ? LIVE : DRAFT

  function respond(path: string): unknown {
    switch (path) {
      case '/_/resource_manifest//':
        return { resource_iris: [{ iri: ROUTE, children: [{ iri: PAGE, children: [{ iri: GROUP, children: [{ iri: POSITION, children: [{ iri: shown(), children: [] }] }] }] }] }] }
      case ROUTE:
        return { '@id': ROUTE, '@type': 'Route', 'path': '/', 'page': PAGE, '_metadata': { persisted: true } }
      case PAGE:
        return { '@id': PAGE, '@type': 'Page', 'componentGroups': [GROUP], '_metadata': { persisted: true } }
      case GROUP:
        return { '@id': GROUP, '@type': 'ComponentGroup', 'reference': `top_${PAGE}`, 'componentPositions': state.liveDeleted ? [] : [POSITION], '_metadata': { persisted: true } }
      case POSITION:
        return state.liveDeleted ? undefined : { '@id': POSITION, '@type': 'ComponentPosition', 'componentGroup': GROUP, 'component': shown(), 'sortValue': 0, '_metadata': { persisted: true } }
      case LIVE:
        return state.liveDeleted ? undefined : { '@id': LIVE, '@type': 'Title', 'title': 'Live title', 'componentPositions': [POSITION], ...(state.draftDeleted ? {} : { draftResource: DRAFT }), '_metadata': metadata(true) }
      case DRAFT:
        return state.draftDeleted ? undefined : { '@id': DRAFT, '@type': 'Title', 'title': 'Draft title', 'publishedResource': LIVE, 'componentPositions': [], '_metadata': metadata(false) }
    }
  }

  async function raw(url: string) {
    const path = url.split('?')[0] as string
    await new Promise(resolve => setTimeout(resolve, 2))
    path === POSITION && state.draftDeleted && state.positionRead && await state.positionRead.opened
    const body = respond(path)
    if (!body) {
      throw Object.assign(new Error('Not Found'), { statusCode: 404 })
    }
    return { _data: structuredClone(body), headers: new Headers(), status: 200 }
  }

  async function fetch(url: string, options?: { method?: string }) {
    if (options?.method === 'DELETE') {
      await state.deleteAnswer.opened
      state.draftDeleted ||= url.startsWith(DRAFT)
      state.liveDeleted ||= url.startsWith(LIVE)
    }
    return undefined
  }

  return { state, raw, fetch }
}

let wrappers: VueWrapper<any>[] = []

async function openPageWithDraftSelected({ places = 1 }: { places?: number } = {}) {
  ResourceTypeFromIri.setPathPrefix(undefined)
  setActivePinia(createPinia())
  const api = createApi()
  const resourcesStoreDef = new ResourcesStore('cwa')
  const fetcherStoreDef = new FetcherStore('cwa')
  const adminStoreDef = new AdminStore('cwa')
  const cwaFetch = { setWriteHeader: () => {}, fetch: Object.assign(vi.fn(api.fetch), { raw: api.raw }) }
  const $router = { currentRoute: shallowRef({ path: '/', query: {}, meta: {} }) }
  const manager = new FetchStatusManager(fetcherStoreDef, { observeExpiry() {}, connectForMissingPage() {}, liveFor() {} } as never, {} as never, resourcesStoreDef, undefined, { runWithContext: (fn: () => unknown) => fn() } as never)
  const fetcher = new Fetcher(cwaFetch as never, manager, $router as never, resourcesStoreDef)
  const resources = new Resources(resourcesStoreDef, fetcherStoreDef)
  const events = new CwaEvents(CWA_EVENTS)
  const admin = new Admin(adminStoreDef, resourcesStoreDef, resources, {} as never, events)
  const resourcesManager = new ResourcesManager(cwaFetch as never, resourcesStoreDef, manager, new ErrorStore('cwa'), fetcher, admin, resources, {} as never)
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
    auth: { isAdmin: computed(() => true), canEdit: computed(() => true), canPublish: computed(() => true), signedIn: computed(() => true), user: { '@id': '/users/1' }, hasRole: () => true },
    isStaticRender: false,
    addUniquePromise: async (_group: string, _key: string, fn: () => Promise<void>) => fn(),
    fetchResource: (event: any) => fetcher.fetchResource(event),
    fetch: () => ({ response: Promise.resolve({ _data: { positionCount: places, pageDataCount: 0, total: places } }), headers: {} }),
  }
  await fetcher.fetchRoute({ path: '/', params: {}, matched: [{}], meta: { cwa: { fetch: true } }, query: {}, fullPath: '/' } as never)
  admin.toggleEdit(true)
  wrappers.push(mount(ComponentGroup, { props: { reference: 'top', location: PAGE }, attachTo: document.body, global: { components: { CwaComponentTitle } } }))
  await vi.waitFor(() => expect(document.body.textContent).toContain('Draft title'))
  const stackManager = admin.resourceStackManager
  const level = (at: string) => ({ iri: at, domElements: ref([document.querySelector('h2') as HTMLElement]), childIris: ref([]) })
  const select = () => stackManager.selectStack([level(DRAFT), level(POSITION), level(GROUP)], 'page')
  await select()
  expect(stackManager.currentIri.value).toBe(DRAFT)
  const info = mount(InfoTab, { attachTo: document.body })
  wrappers.push(info)
  await flushPromises()
  return { api, stackManager, resources, info, select }
}

async function permanentlyDeleteDraft(info: VueWrapper<any>) {
  await info.find('[data-testid="component-delete"] button').trigger('click')
  await vi.waitFor(() => expect(confirm.confirmChoice).toHaveBeenCalled())
  await flushPromises()
}

beforeEach(() => {
  vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isServer: false, isClient: true })
})

afterEach(async () => {
  wrappers.forEach(wrapper => wrapper.unmount())
  wrappers = []
  await flushPromises()
  confirm.confirmChoice.mockClear()
  confirm.answers.splice(0)
  vi.restoreAllMocks()
})

describe('a click straight after Permanently delete draft (#857)', () => {
  test('selecting the text while the delete is still being sent keeps it selected, on the live component, once the draft is gone', async () => {
    const { api, stackManager, info, select } = await openPageWithDraftSelected()
    await permanentlyDeleteDraft(info)

    await select()
    api.state.deleteAnswer.open()

    await vi.waitFor(() => expect(document.body.textContent).toContain('Live title'))
    await flushPromises()
    expect(stackManager.showManager.value).toBe(true)
    expect(stackManager.currentIri.value).toBe(LIVE)
  })

  test('with no click after it, the component stays selected on its live version (#860)', async () => {
    const { api, stackManager, info } = await openPageWithDraftSelected()
    await permanentlyDeleteDraft(info)

    api.state.deleteAnswer.open()

    await vi.waitFor(() => expect(document.body.textContent).toContain('Live title'))
    await flushPromises()
    expect(stackManager.showManager.value).toBe(true)
    expect(stackManager.currentIri.value).toBe(LIVE)
  })

  test('the draft chosen over the live version in the bar still ends on the live version (#860)', async () => {
    const { api, stackManager, info } = await openPageWithDraftSelected()
    stackManager.forcePublishedVersion.value = false
    await permanentlyDeleteDraft(info)

    api.state.deleteAnswer.open()

    await vi.waitFor(() => expect(document.body.textContent).toContain('Live title'))
    await flushPromises()
    expect(stackManager.forcePublishedVersion.value).toBeUndefined()
    expect(stackManager.currentIri.value).toBe(LIVE)
  })

  test.each([
    ['Permanently delete draft', 'extra', 'Live title'],
    ['Permanently delete', 'go', ''],
  ])('a click on another part of the page while %s is sent keeps that selected', async (_label, choice, after) => {
    confirm.answers.push(choice)
    const { api, stackManager, info } = await openPageWithDraftSelected()
    await permanentlyDeleteDraft(info)

    await stackManager.selectStack([{ iri: GROUP, domElements: ref([document.querySelector('h2') as HTMLElement]), childIris: ref([]) }], 'page')
    api.state.deleteAnswer.open()

    await vi.waitFor(() => expect(document.querySelector('h2')?.textContent ?? '').toBe(after))
    await flushPromises()
    expect(stackManager.currentIri.value).toBe(GROUP)
  })

  test('deleting the whole component, which leaves the page, still ends the selection', async () => {
    confirm.answers.push('go')
    const { api, stackManager, info } = await openPageWithDraftSelected()
    await permanentlyDeleteDraft(info)

    api.state.deleteAnswer.open()

    await vi.waitFor(() => expect(document.body.textContent).not.toContain('title'))
    await flushPromises()
    expect(stackManager.currentIri.value).toBeUndefined()
  })

  test.each([
    ['Permanently delete, which deletes it everywhere', 1, 'go'],
    ['Remove from here', 2, 'extra'],
  ])('clicking the same component again while %s is sent still ends the selection', async (_label, places, choice) => {
    confirm.answers.push(choice)
    const { api, stackManager, info, select } = await openPageWithDraftSelected({ places })
    await permanentlyDeleteDraft(info)

    await select()
    expect(stackManager.currentIri.value).toBe(DRAFT)
    api.state.deleteAnswer.open()

    await vi.waitFor(() => expect(confirm.confirmChoice).toHaveBeenCalled())
    await vi.waitFor(() => expect(stackManager.currentIri.value).toBeUndefined())
  })

  test('clicking the same component again by its live address while Permanently delete is sent still ends the selection', async () => {
    confirm.answers.push('go')
    const { api, stackManager, info } = await openPageWithDraftSelected()
    await permanentlyDeleteDraft(info)

    await stackManager.selectStack([LIVE, POSITION, GROUP].map(at => ({ iri: at, domElements: ref([document.querySelector('h2') as HTMLElement]), childIris: ref([]) })), 'page')
    expect(stackManager.currentIri.value).toBe(DRAFT)
    api.state.deleteAnswer.open()

    await vi.waitFor(() => expect(document.body.textContent).not.toContain('title'))
    await flushPromises()
    expect(stackManager.showManager.value).toBe(false)
  })

  test('selecting the deleted component\'s position while Permanently delete is sent still ends the selection', async () => {
    confirm.answers.push('go')
    const { api, stackManager, info } = await openPageWithDraftSelected()
    await permanentlyDeleteDraft(info)

    await stackManager.selectStack([POSITION, GROUP].map(at => ({ iri: at, domElements: ref([document.querySelector('h2') as HTMLElement]), childIris: ref([]) })), 'page')
    expect(stackManager.currentIri.value).toBe(POSITION)
    api.state.deleteAnswer.open()

    await vi.waitFor(() => expect(document.body.textContent).not.toContain('title'))
    await flushPromises()
    expect(stackManager.showManager.value).toBe(false)
  })

  test('selecting the same component in another place while Remove from here is sent keeps it selected there', async () => {
    confirm.answers.push('extra')
    const { api, stackManager, info } = await openPageWithDraftSelected({ places: 2 })
    await permanentlyDeleteDraft(info)

    const elsewhere = '/_/component_positions/elsewhere'
    await stackManager.selectStack([DRAFT, elsewhere, GROUP].map(at => ({ iri: at, domElements: ref([document.querySelector('h2') as HTMLElement]), childIris: ref([]) })), 'page')
    api.state.deleteAnswer.open()

    await vi.waitFor(() => expect(info.find('[data-testid="component-delete"] button').attributes('aria-busy')).toBeUndefined())
    await flushPromises()
    expect(stackManager.currentIri.value).toBe(DRAFT)
    expect(stackManager.getClosestStackItemByType(CwaResourceTypes.COMPONENT_POSITION)).toBe(elsewhere)
  })

  test('a new selection inside the deleted draft keeps the draft or live choice made on it', async () => {
    const { api, stackManager, info } = await openPageWithDraftSelected()
    await permanentlyDeleteDraft(info)

    await stackManager.selectStack([{ iri: '/component/titles/inner', domElements: ref([document.querySelector('h2') as HTMLElement]), childIris: ref([]) }, { iri: DRAFT, domElements: ref([]), childIris: ref([]) }], 'page')
    await flushPromises()
    stackManager.forcePublishedVersion.value = false
    await flushPromises()
    expect(stackManager.forcePublishedVersion.value).toBe(false)
    api.state.deleteAnswer.open()

    await vi.waitFor(() => expect(document.body.textContent).toContain('Live title'))
    await flushPromises()
    expect(stackManager.forcePublishedVersion.value).toBe(false)
    expect(stackManager.resourceStack.value.map(item => item.iri)).toEqual(['/component/titles/inner', LIVE])
  })

  test('the page counts as loading while the deleted draft\'s position is read again, the moment Done must still work', async () => {
    const { api, resources, info } = await openPageWithDraftSelected()
    api.state.positionRead = gate()
    await permanentlyDeleteDraft(info)
    expect(resources.isLoading.value).toBe(false)

    api.state.deleteAnswer.open()

    await vi.waitFor(() => expect(resources.isLoading.value).toBe(true))
    api.state.positionRead.open()
    await vi.waitFor(() => expect(resources.isLoading.value).toBe(false))
  })
})
