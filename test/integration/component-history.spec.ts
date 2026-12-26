// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, createApp, defineComponent, h, markRaw, nextTick, provide, reactive, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { Resources } from '#cwa/resources/resources'
import { ResourcesManager } from '#cwa/resources/resources-manager'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import { ErrorStore } from '#cwa/storage/stores/error/error-store'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { useCwaResourceModel } from '#cwa/composables/cwa-resource-model'
import { CwaServices } from '#cwa/cwa-services'
import CwaUiInput from '#cwa/templates/components/ui/Input.vue'
import CwaUiInlineText from '#cwa/templates/components/ui/InlineText.vue'
import CwaUiManagerTab from '#cwa/templates/components/ui/ManagerTab.vue'
import HistoryTab from '#cwa/templates/components/main/admin/resource-manager/_tabs/component/History.vue'
import InfoTab from '#cwa/templates/components/main/admin/resource-manager/_tabs/Info.vue'
import VersionCta from '#cwa/templates/components/main/admin/resource-manager/_cta/VersionCta.vue'
import { tabMetaOnlyKey } from '#cwa/templates/components/core/ui/field-keys'
import { loadInlineEditor } from '#cwa/templates/components/core/ui/inline-editor-loader'
import { fakeWriteHeaders } from '../utils/fake-write-headers'
import { httpError } from '../utils/http-error'
import { axe } from '../utils/axe'
import { selectedIn } from './realtime-harness'
import { fakeAdmin } from '../utils/fake-admin'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const holder = vi.hoisted(() => ({ cwa: undefined as any, confirm: vi.fn(), show: vi.fn() }))
mockNuxtImport('useCwa', () => () => holder.cwa)
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => holder.cwa }))
vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => holder.confirm }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show: holder.show, dismiss: vi.fn() }) }))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/ComponentFocus.vue', () => ({ default: { name: 'ComponentFocus', render: () => null } }))

const LIVE = '/component/titles/live'
const DRAFT = '/component/titles/draft'
const OTHER = '/component/titles/other'

const mounted: VueWrapper[] = []

function version(number: number, overrides: Record<string, unknown> = {}) {
  return {
    '@id': `/_/change_history_entries/v${number}`,
    'id': `v${number}`,
    'resource': LIVE,
    'resourceType': 'Title',
    'kind': 'update',
    'label': 'Welcome',
    'user': { '@id': '/users/1', 'username': 'alice' },
    'agent': null,
    'changeCount': 1,
    'createdAt': `2026-12-${String(number).padStart(2, '0')}T10:00:00+00:00`,
    'modifiedAt': `2026-12-${String(number).padStart(2, '0')}T10:00:00+00:00`,
    'fields': ['title'],
    'restoredFrom': null,
    'canRestore': true,
    ...overrides,
  }
}

function newestFirst(count: number) {
  return Array.from({ length: count }, (_, index) => version(count - index, count - index === 1 ? { kind: 'create' } : {}))
}

type Answer = (options: any) => unknown

function setup({ draft = false, versions = newestFirst(3), usage = 1, canPublish = true, data = {}, shownTab = 'history' }: { draft?: boolean, versions?: ReturnType<typeof version>[], usage?: number, canPublish?: boolean, data?: Record<string, unknown>, shownTab?: 'history' | 'fields' | 'info' } = {}) {
  setActivePinia(createPinia())
  const storeDef = new ResourcesStore('cwa')
  const store = storeDef.useStore()
  const resources = new Resources(storeDef, new FetcherStore('cwa'))
  const { stackManager, select } = selectedIn(storeDef)
  const admin = reactive({ isEditing: true, emptyStack: vi.fn(), ...fakeAdmin().admin, resourceStackManager: markRaw(stackManager) })
  const listed = { versions }
  const calls: { path: string, method: string, query?: any, body?: any }[] = []
  const answers: Record<string, Answer> = {}
  const api = async (path: string, options: any = {}) => {
    calls.push({ path, method: options.method ?? 'GET', query: options.query, body: options.body })
    const custom = answers[`${options.method ?? 'GET'} ${path.split('?')[0]}`]
    if (custom) {
      return custom(options)
    }
    if (path === '/_/change_history_entries') {
      const page = Number(options.query.page ?? 1)
      const matching = listed.versions.filter(({ kind }) => !options.query.kind || kind === options.query.kind)
      return { totalItems: matching.length, itemsPerPage: 30, page, maxAgeDays: 30, entries: matching.slice((page - 1) * 30, page * 30) }
    }
    const entry = path.match(/change_history_entries\/(v(\d+))(\/restore)?$/)
    if (entry && !entry[3]) {
      return { ...version(Number(entry[2])), before: { title: 'Before' }, after: { title: `Title ${entry[2]}` } }
    }
    const restored = options.query?.version === 'before' ? `Before ${entry?.[2]}` : `Title ${entry?.[2]}`
    if (entry && options.method === 'POST') {
      return { result: 'draft', entry: null, resource: { ...store.getResource(LIVE)!.data, title: restored, _metadata: { ...store.getResource(LIVE)!.data!._metadata, version: 9 } } }
    }
    if (entry) {
      return { changes: { title: { now: 'Current', restored } }, result: 'draft' }
    }
    if (options.method === 'PATCH') {
      return { ...store.getResource(path.split('?')[0]!)!.data, ...options.body }
    }
    throw httpError(404)
  }
  const cwaFetch = { fetch: vi.fn(api), events: new CwaEvents(CWA_EVENTS), ...fakeWriteHeaders() }
  const resourcesManager = new ResourcesManager(cwaFetch as never, storeDef, { primaryFetchPath: undefined, liveFor: vi.fn() } as never, new ErrorStore('cwa'), { fetchBatch: vi.fn() } as never, admin as never, resources, createApp({}))
  holder.cwa = {
    events: cwaFetch.events,
    services: new CwaServices(),
    realtimeConfig: { enabled: false },
    cwaFetch,
    admin,
    resources,
    resourcesManager,
    fetch: ({ path }: { path: string }) => ({ response: Promise.resolve({ _data: path.endsWith('/usage') ? { total: usage, positionCount: usage, pageDataCount: 0 } : {} }) }),
    auth: { user: { '@id': '/users/1' }, canEdit: computed(() => true), canPublish: computed(() => canPublish) },
  }
  const save = (resource: CwaResource) => {
    store.saveResource({ resource })
    store.resetCurrentResources([...new Set([...store.current.currentIds, resource['@id']])])
  }
  save({ '@id': LIVE, '@type': 'Title', 'title': 'Current', 'uiComponent': 'CwaComponentTitleUiBig', ...data, '_metadata': { persisted: true, ...(draft ? { publishable: { published: true, publishedAt: '2026-01-01T00:00:00Z' } } : {}) } } as CwaResource)
  save({ '@id': OTHER, '@type': 'Title', 'title': 'Other', '_metadata': { persisted: true } } as CwaResource)
  draft && save({ '@id': DRAFT, '@type': 'Title', 'title': 'Current draft', 'publishedResource': LIVE, '_metadata': { persisted: true, publishable: { published: false } } } as CwaResource)
  select(LIVE)
  const iri = stackManager.currentIri
  const models: Record<string, any> = {}

  const Page = defineComponent({
    props: { iri: { type: String, required: true }, editable: Boolean },
    setup(props) {
      const at = computed(() => props.iri)
      const title = computed(() => resources.getResource(props.iri).value?.data)
      const model = useCwaResourceModel<string>(at, 'title')
      models[props.iri] = model
      return () => h('div', { 'data-page': props.iri }, [
        h('i', title.value?.uiComponent),
        h('b', props.editable ? [h(CwaUiInlineText, { model: model as never, label: 'Title' })] : title.value?.title),
      ])
    },
  })
  const tab = ref(shownTab)
  const App = defineComponent(() => () => h('div', [
    h(Page, { iri: iri.value ?? LIVE, editable: true, key: 'selected' }),
    h(Page, { iri: OTHER }),
    tab.value === 'history' ? h(HistoryTab) : tab.value === 'info' ? h(InfoTab) : h(CwaUiManagerTab, () => h(CwaUiInput, { field: 'title', label: 'Title' })),
    resources.viewedIri ? h(VersionCta) : null,
  ]))
  const wrapper = mount(App, { attachTo: document.body, global: { stubs: { NuxtLink: true } } })
  mounted.push(wrapper)

  return {
    wrapper, store, calls, answers, admin, select, save, tab, listed, stackManager, resources, resourcesManager, models,
    onPage: (at = iri.value ?? LIVE) => wrapper.get(`[data-page="${at}"] > :last-child`).text(),
    writes: () => calls.filter(({ method }) => method !== 'GET').map(({ path, method, body }) => ({ path, method, body })),
    lists: () => calls.filter(({ path }) => path === '/_/change_history_entries').map(({ query }) => query),
    previews: () => calls.filter(({ path, method }) => method === 'GET' && path.endsWith('/restore')).map(({ path }) => path),
    restores: () => calls.filter(({ path }) => path.endsWith('/restore')).map(({ path, method, query }) => [method, path, query]),
    text: (id: string) => wrapper.get(`[data-testid="${id}"]`).text(),
    position: () => wrapper.find('[data-testid="item-position"]').text(),
    click: async (id: string) => {
      await wrapper.get(`[data-testid="${id}"]`).trigger('click')
      await flushPromises()
    },
    field: () => wrapper.get<HTMLInputElement>('input').element,
  }
}

beforeEach(async () => {
  process.env.TZ = 'UTC'
  holder.confirm.mockReset().mockResolvedValue(true)
  holder.show.mockReset()
  await loadInlineEditor()
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  holder.cwa?.services.dispose()
  vi.useRealTimers()
})

describe('listing a component\'s versions (#646)', () => {
  test('nothing is read until the History tab is shown, then one page of the component\'s own versions without their values', async () => {
    const view = setup({ shownTab: 'fields' })
    await flushPromises()
    const meta = mount(defineComponent(() => {
      provide(tabMetaOnlyKey, true)
      return () => h(HistoryTab)
    }))
    await flushPromises()
    expect(view.calls).toEqual([])
    meta.unmount()

    view.tab.value = 'history'
    await flushPromises()
    expect(view.lists().at(-1)).toEqual({ resource: LIVE, values: 'false' })
    expect(view.position()).toBe('3 of 3')
    expect(view.wrapper.get('[data-testid="version-details"]').text()).toBe('Current version, from 3 Dec 2026, 10:00Edited by alice')
    expect(view.previews()).toEqual([])
    expect(view.resources.viewedIri).toBeUndefined()
  })

  test('with a draft selected, the versions are still the published component\'s, where the API keeps them', async () => {
    const view = setup({ draft: true })
    await flushPromises()
    expect(view.stackManager.currentIri.value).toBe(DRAFT)
    expect(view.lists()).toEqual([{ resource: LIVE, values: 'false' }])
  })

  test('selecting another component lists that one\'s versions', async () => {
    const view = setup()
    await flushPromises()
    view.select(OTHER)
    await flushPromises()
    expect(view.lists().at(-1)).toEqual({ resource: OTHER, values: 'false' })
  })

  test('selecting another component while the first list is still loading lists the second one\'s versions', async () => {
    const view = setup()
    view.select(OTHER)
    await flushPromises()
    expect(view.lists().at(-1)).toEqual({ resource: OTHER, values: 'false' })
    expect(view.position()).toBe('3 of 3')
  })

  test.each([
    ['once its versions are listed', true],
    ['while its versions are still loading', false],
  ])('a selection that leaves a component and is back on it in the same moment, %s, still lists its versions', async (_, listedFirst) => {
    const view = setup()
    listedFirst && await flushPromises()
    view.select(OTHER)
    view.select(LIVE)
    await flushPromises()
    expect(view.position()).toBe('3 of 3')
    expect(view.wrapper.text()).not.toContain('No changes to this component have been kept')
    expect(view.lists().every(({ resource }) => resource === LIVE)).toBe(true)
  })

  test.each([
    [404, 'The change history isn’t turned on for this site.', false],
    [403, 'Your account can’t see the change history.', false],
    [500, 'The history couldn’t be loaded.', true],
  ])('a %i says why there are no versions', async (status, words, retry) => {
    const view = setup()
    view.answers['GET /_/change_history_entries'] = () => {
      throw httpError(status)
    }
    view.select(OTHER)
    await flushPromises()
    expect(view.wrapper.get('[data-testid="versions-unavailable"]').text()).toBe(words)
    expect(view.wrapper.find('[data-testid="versions-retry"]').exists()).toBe(retry)
  })

  test('a component with no versions kept says so', async () => {
    const view = setup({ versions: [] })
    await flushPromises()
    expect(view.wrapper.get('[data-testid="versions-none"]').text()).toBe('No changes to this component have been kept.')
    expect(view.wrapper.find('[data-testid="item-stepper"]').exists()).toBe(false)
  })
})

describe('viewing an earlier version (#646)', () => {
  test('it is shown in place of that component alone, its tabs show its data, and nothing is saved', async () => {
    const view = setup()
    await flushPromises()
    await view.click('item-previous')
    expect(view.position()).toBe('2 of 3')
    expect(view.onPage()).toBe('Title 2')
    expect(view.onPage(OTHER)).toBe('Other')
    expect(view.wrapper.get('[data-testid="version-viewing"]').text()).toBe('Viewing the version from 2 Dec 2026, 10:00')
    expect(await axe(view.wrapper.element)).toHaveNoViolations()

    view.tab.value = 'fields'
    await nextTick()
    expect(view.resources.viewedIri).toBe(LIVE)
    expect(view.field().value).toBe('Title 2')
    expect(view.field().disabled).toBe(true)
    expect(view.wrapper.html()).not.toContain('contenteditable')
    expect(view.wrapper.find(`[data-page="${LIVE}"] [role="button"]`).exists()).toBe(false)

    view.models[LIVE].model.value = 'Typed into the old version'
    await nextTick()
    await view.resourcesManager.settleUpdates(LIVE)
    await flushPromises()
    expect(view.onPage()).toBe('Title 2')
    expect(view.writes()).toEqual([])
    expect(view.store.getResource(LIVE)?.data?.title).toBe('Current')
    await view.click('version-back')
    expect(view.onPage()).toBe('Current')
  })

  test('each version is read only when it is stepped to, and a second page of the list only when needed', async () => {
    const view = setup({ versions: newestFirst(31) })
    await flushPromises()
    await view.click('item-previous')
    await view.click('item-previous')
    expect(view.previews()).toEqual(['/_/change_history_entries/v30/restore', '/_/change_history_entries/v29/restore'])
    for (let step = 0; step < 27; step++) {
      await view.click('item-previous')
    }
    expect(view.lists().some(query => query.page)).toBe(false)
    await view.click('item-previous')
    expect(view.lists().at(-1)).toEqual({ resource: LIVE, page: '2', values: 'false' })
    expect(view.position()).toBe('1 of 31')
    expect(view.onPage()).toBe('Title 1')
  })

  test('a newer change made since the list was read is counted before stepping back', async () => {
    const view = setup()
    await flushPromises()
    view.listed.versions = newestFirst(4)
    await view.click('item-previous')
    expect(view.position()).toBe('3 of 4')
    expect(view.onPage()).toBe('Title 3')
  })

  test.each<[string, (view: ReturnType<typeof setup>) => unknown]>([
    ['Back to current', view => view.click('version-back')],
    ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    ['stepping to the newest', view => view.click('item-next')],
    ['leaving edit mode', (view) => {
      view.admin.isEditing = false
    }],
    ['selecting another component', view => view.select(OTHER)],
  ])('%s brings the current version back, with what was typed before', async (_, leave) => {
    const view = setup()
    await flushPromises()
    view.models[LIVE].model.value = 'Just typed'
    await nextTick()
    await view.click('item-previous')
    await flushPromises()
    expect(view.writes()).toEqual([{ path: LIVE, method: 'PATCH', body: { title: 'Just typed' } }])
    expect(view.onPage()).toBe('Title 2')
    await leave(view)
    await flushPromises()
    expect(view.resources.viewedIri).toBeUndefined()
    expect(view.resources.getResource(LIVE).value?.data?.title).toBe('Just typed')
    expect(view.writes()).toHaveLength(1)
  })

  test('selecting another component while a version is loading shows neither component\'s earlier version', async () => {
    const view = setup()
    await flushPromises()
    const stepping = view.wrapper.get('[data-testid="item-previous"]').trigger('click')
    view.select(OTHER)
    await stepping
    await flushPromises()
    expect(view.previews()).toEqual([])
    expect(view.resources.viewedIri).toBeUndefined()
    expect(view.position()).toBe('3 of 3')
  })

  test('choosing the published version while the draft\'s earlier version is shown ends it', async () => {
    const view = setup({ draft: true })
    await flushPromises()
    await view.click('item-previous')
    expect(view.resources.viewedIri).toBe(DRAFT)
    view.stackManager.forcePublishedVersion.value = true
    expect(view.resources.viewedIri).toBeUndefined()
    await flushPromises()
    expect(view.onPage()).toBe('Current')
  })

  test('selecting another component while the first one\'s typing is being saved steps neither back', async () => {
    const view = setup()
    await flushPromises()
    let saved!: () => void
    view.answers[`PATCH ${LIVE}`] = ({ body }) => new Promise((resolve) => {
      saved = () => resolve({ ...view.store.getResource(LIVE)!.data, ...body })
    })
    view.models[LIVE].model.value = 'Just typed'
    await nextTick()
    await view.click('item-previous')
    view.tab.value = 'fields'
    await nextTick()
    view.select(OTHER)
    await flushPromises()
    saved()
    await flushPromises()
    expect(view.previews()).toEqual([])
    expect(view.resources.viewedIri).toBeUndefined()
  })

  test('an Escape a dialog is using leaves the version on the page', async () => {
    const view = setup()
    await flushPromises()
    await view.click('item-previous')
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.append(dialog)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    dialog.remove()
    expect(view.resources.viewedIri).toBe(LIVE)
  })

  test('a field whose save fails keeps its text, and the version is not shown until it is sorted out', async () => {
    const view = setup()
    await flushPromises()
    view.answers[`PATCH ${LIVE}`] = () => {
      throw httpError(500)
    }
    view.models[LIVE].model.value = 'Not saved'
    await nextTick()
    await view.click('item-previous')
    await vi.waitFor(() => expect(view.wrapper.find('[data-testid="version-notice"]').exists()).toBe(true))
    expect(view.wrapper.get('[data-testid="version-notice"]').text()).toBe('Save or reset the field that isn’t saved first.')
    expect(view.resources.viewedIri).toBeUndefined()
    expect(view.models[LIVE].model.value).toBe('Not saved')
  })

  test('text the API stores in its own form counts as saved, so an earlier version can be viewed', async () => {
    const view = setup()
    await flushPromises()
    view.answers[`PATCH ${LIVE}`] = ({ body }) => ({ ...view.store.getResource(LIVE)!.data, title: body.title.replace('<br>', '<br />') })
    view.models[LIVE].model.value = 'One<br>two'
    await vi.waitFor(() => expect(view.writes()).toHaveLength(1))
    await flushPromises()
    expect(view.onPage()).toBe('One<br>two')

    await view.click('item-previous')
    expect(view.resources.viewedIri).toBe(LIVE)
    expect(view.wrapper.text()).not.toContain('Save or reset the field')

    await view.click('version-back')
    expect(view.onPage()).toBe('One<br>two')
    expect(view.writes()).toHaveLength(1)
  })

  test('someone else\'s save while it is viewed stays underneath, and shows on return', async () => {
    const view = setup()
    await flushPromises()
    await view.click('item-previous')
    view.save({ ...view.store.getResource(LIVE)!.data!, title: 'From a colleague' })
    await nextTick()
    expect(view.onPage()).toBe('Title 2')
    await view.click('version-back')
    expect(view.onPage()).toBe('From a colleague')
  })

  test('a version compared with the draft shows over the live component with what the draft had in common with it', async () => {
    const view = setup({ draft: true })
    await flushPromises()
    view.stackManager.forcePublishedVersion.value = true
    await flushPromises()
    view.save({ ...view.store.getResource(DRAFT)!.data!, uiComponent: 'CwaComponentTitleUiSmall' })
    await view.click('item-previous')
    expect(view.resources.viewedIri).toBe(LIVE)
    expect(view.resources.getResource(LIVE).value?.data).toMatchObject({ '@id': LIVE, 'title': 'Title 2', 'uiComponent': 'CwaComponentTitleUiSmall' })
    expect(view.resources.getResource(LIVE).value?.data?.publishedResource).toBeUndefined()
  })

  test('a field that can\'t be restored keeps its current value, and the bar says which file is the current one', async () => {
    const view = setup({ data: { html: 'Now' } })
    view.answers['GET /_/change_history_entries/v2/restore'] = () => ({
      changes: { title: { now: 'Current', restored: 'Title 2' }, html: { now: 'Now', restored: null, restorable: false, reason: 'omitted' } },
      result: 'draft',
      files: { restorable: false, reason: 'not_kept', fields: ['image'] },
    })
    await flushPromises()
    await view.click('item-previous')
    expect(view.resources.getResource(LIVE).value?.data).toMatchObject({ title: 'Title 2', html: 'Now' })
    expect(view.wrapper.get('[data-testid="version-notice"]').text()).toBe('Image: the current file is shown. Earlier files aren’t kept.')
  })

  test('a link shows the address it had', async () => {
    const view = setup({ data: { url: '/now', rawPath: null, route: '/_/routes//now' } })
    view.answers['GET /_/change_history_entries/v2/restore'] = () => ({ changes: { route: { now: '/_/routes//now', restored: null }, rawPath: { now: null, restored: '/then' } }, result: 'draft' })
    await flushPromises()
    await view.click('item-previous')
    expect(view.resources.getResource(LIVE).value?.data?.url).toBe('/then')
  })

  test('a change to the go-live date alone shows the current version and says why', async () => {
    const view = setup({ versions: [version(3), version(2, { kind: 'schedule' }), version(1, { kind: 'create' })] })
    await flushPromises()
    await view.click('item-previous')
    expect(view.position()).toBe('2 of 3')
    expect(view.previews()).toEqual([])
    expect(view.wrapper.get('[data-testid="version-notice"]').text()).toBe('Only the go-live date changed here, so there is nothing to show.')
    await view.click('item-previous')
    expect(view.onPage()).toBe('Title 1')
  })

  test('a version that can\'t be read is not shown, and another can still be stepped to', async () => {
    const view = setup()
    view.answers['GET /_/change_history_entries/v2/restore'] = () => {
      throw httpError(500)
    }
    await flushPromises()
    await view.click('item-previous')
    expect(view.wrapper.get('[data-testid="version-notice"]').text()).toBe('This version couldn’t be shown.')
    expect(view.resources.viewedIri).toBeUndefined()
    await view.click('item-previous')
    expect(view.onPage()).toBe('Title 1')
  })

  test('Delete on the Info tab is blocked, because it acts on the component and not the version', async () => {
    const view = setup()
    await flushPromises()
    await view.click('item-previous')
    view.tab.value = 'info'
    await flushPromises()
    expect(view.wrapper.get('[data-testid="component-delete"] button').attributes('aria-disabled')).toBe('true')
  })

  test('What changed reads that version in full and opens it, without the list\'s filters', async () => {
    const view = setup()
    await flushPromises()
    await view.click('item-previous')
    await view.click('version-changes')
    await vi.waitFor(() => expect(document.querySelector('[data-testid="history-entry-change"]')).not.toBeNull())
    expect(view.calls.at(-1)?.path).toBe('/_/change_history_entries/v2')
    expect(document.querySelector('[data-testid="history-filter-resource"]')).toBeNull()
    expect(document.querySelector('[data-testid="history-filter-user"]')).toBeNull()
  })
})

describe('restoring the version on the page (#646)', () => {
  const restoring = async (options: Parameters<typeof setup>[0] = {}) => {
    const view = setup(options)
    await flushPromises()
    await view.click('item-previous')
    return view
  }
  const POST = { path: '/_/change_history_entries/v2/restore', method: 'POST', body: {} }
  const confirmed = () => holder.confirm.mock.calls[0]![0].lines.map((line: { text: string }) => line.text)

  test('it asks, restores once, and shows the restored component as the current one', async () => {
    const view = await restoring()
    await view.click('version-restore')
    expect(holder.confirm).toHaveBeenCalledOnce()
    expect(confirmed()[0]).toBe('It comes back as a draft. Visitors see it only once it is published.')
    expect(view.writes()).toEqual([POST])
    expect(view.resources.viewedIri).toBeUndefined()
    expect(view.store.getResource(LIVE)?.data?.title).toBe('Title 2')
    expect(view.onPage()).toBe('Title 2')
    expect(view.models[LIVE].readOnly.value).toBe(false)
  })

  test('the restored component is stored before its fields can be edited again', async () => {
    const view = await restoring()
    const seen: unknown[] = []
    const stop = view.store.$onAction(({ name, after }) => {
      name === 'saveResource' && after(() => seen.push(view.models[LIVE].readOnly.value))
    })
    await view.click('version-restore')
    stop()
    expect(seen).toEqual([true])
  })

  test('a live component restored as a new draft moves the selection to that draft', async () => {
    const view = await restoring({ draft: false })
    view.answers['POST /_/change_history_entries/v2/restore'] = () => ({
      result: 'draft',
      entry: null,
      resource: { '@id': DRAFT, '@type': 'Title', 'title': 'Title 2', 'publishedResource': LIVE, '_metadata': { persisted: true, publishable: { published: false } } },
    })
    await view.click('version-restore')
    expect(view.stackManager.currentIri.value).toBe(DRAFT)
    expect(view.onPage()).toBe('Title 2')
  })

  test('from What changed on the current version, typing not saved yet is saved before it is compared and restored', async () => {
    const view = setup()
    await flushPromises()
    await view.click('version-changes')
    await vi.waitFor(() => expect(document.querySelector('[data-testid="history-open-restore"]')).not.toBeNull())
    const press = async (id: string) => {
      document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.click()
      await flushPromises()
    }
    view.models[LIVE].model.value = 'Just typed'
    await nextTick()
    await press('history-open-restore')
    const order = view.calls.slice(-2).map(({ path, method }) => `${method} ${path}`)
    expect(order).toEqual([`PATCH ${LIVE}`, 'GET /_/change_history_entries/v3/restore'])
    await press('history-restore')
    expect(view.writes().map(({ method }) => method)).toEqual(['PATCH', 'POST'])
    expect(view.store.getResource(LIVE)?.data?.title).toBe('Title 3')
  })

  test('refusing the question restores nothing and stays on the version', async () => {
    holder.confirm.mockResolvedValue(false)
    const view = await restoring()
    await view.click('version-restore')
    expect(view.writes()).toEqual([])
    expect(view.resources.viewedIri).toBe(LIVE)
  })

  test.each([
    [3, 'This is used in 3 places. Restoring changes it in all of them.'],
    [1, undefined],
  ])('used in %i places, the question says %s', async (usage, words) => {
    const view = await restoring({ usage })
    await view.click('version-restore')
    expect(confirmed().find((line: string) => line.startsWith('This is used'))).toBe(words)
  })

  test.each([
    ['draft', undefined, 1],
    ['live', 'true', 0],
  ])('someone who can\'t publish, restoring to %s', async (result, blocked, writes) => {
    const view = setup({ canPublish: false })
    view.answers['GET /_/change_history_entries/v2/restore'] = () => ({ changes: { title: { now: 'Current', restored: 'Title 2' } }, result })
    await flushPromises()
    await view.click('item-previous')
    expect(view.wrapper.get('[data-testid="version-restore"]').attributes('aria-disabled')).toBe(blocked)
    await view.click('version-restore')
    expect(view.writes()).toHaveLength(writes)
  })

  test('when someone else changes it first, nothing is restored, it says so, and the comparison is read again', async () => {
    const view = await restoring()
    view.answers['POST /_/change_history_entries/v2/restore'] = () => {
      throw httpError(409, { reason: 'changed' })
    }
    view.answers['GET /_/change_history_entries/v2/restore'] = () => ({ changes: { title: { now: 'Theirs', restored: 'Title 2 again' } }, result: 'draft' })
    await view.click('version-restore')
    expect(view.store.getResource(LIVE)?.data?.title).toBe('Current')
    expect(holder.show).toHaveBeenCalledWith(expect.objectContaining({ tone: 'warning', title: 'Someone changed it while this version was being restored. Nothing was restored.' }))
    expect(view.previews()).toHaveLength(2)
    expect(view.onPage()).toBe('Title 2 again')
  })
})

describe('the version before the oldest change kept, and publishes (api-components-bundle#819)', () => {
  test('a history that starts with an edit then a publish, as a fixture\'s does, offers the wording from before the edit as the oldest step and restores it with version=before', async () => {
    const view = setup({ versions: [version(2, { kind: 'publish' }), version(1)] })
    await flushPromises()
    expect(view.position()).toBe('2 of 2')
    await view.click('item-previous')
    expect(view.position()).toBe('1 of 2')
    expect(view.onPage()).toBe('Before 1')
    expect(view.text('version-details')).toBe('Before 1 Dec 2026, 10:00As it was before it was edited by alice')
    expect(view.text('version-viewing')).toBe('Viewing the version from before 1 Dec 2026, 10:00')
    await view.click('version-restore')
    expect(holder.confirm.mock.calls[0]![0].title).toBe('Restore “Welcome” as it was before this change?')
    expect(view.restores()).toEqual([
      ['GET', '/_/change_history_entries/v1/restore', { version: 'before' }],
      ['POST', '/_/change_history_entries/v1/restore', { version: 'before' }],
    ])
    expect(view.store.getResource(LIVE)?.data?.title).toBe('Before 1')
  })

  test('What changed on the step before the oldest change opens that change, whose Restore restores the state before it', async () => {
    const view = setup({ versions: [version(2), version(1)] })
    await flushPromises()
    await view.click('item-previous')
    await view.click('item-previous')
    await view.click('version-changes')
    await vi.waitFor(() => expect(document.querySelector('[data-testid="history-open-restore"]')).not.toBeNull())
    expect(view.calls.at(-1)?.path).toBe('/_/change_history_entries/v1')
    const press = async (id: string) => {
      document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.click()
      await flushPromises()
    }
    expect(document.querySelector('[data-testid="history-open-restore"]')!.textContent!.trim()).toBe('Restore the version before this change')
    await press('history-open-restore')
    await press('history-restore')
    expect(view.restores().slice(-2)).toEqual([
      ['GET', '/_/change_history_entries/v1/restore', { version: 'before' }],
      ['POST', '/_/change_history_entries/v1/restore', { version: 'before' }],
    ])
  })

  test('a history that starts with a create offers no step before it', async () => {
    const view = setup({ versions: [version(2), version(1, { kind: 'create' })] })
    await flushPromises()
    expect(view.position()).toBe('2 of 2')
    await view.click('item-previous')
    expect(view.onPage()).toBe('Title 1')
    expect(view.wrapper.get('[data-testid="item-previous"]').attributes('aria-disabled')).toBe('true')
    expect(view.restores().every(([, , query]) => query === undefined)).toBe(true)
  })

  test('a publish is a Published marker on the version it published, never a version of its own', async () => {
    const view = setup({ versions: [version(5), version(4, { kind: 'publish' }), version(3), version(2, { kind: 'publish' }), version(1, { kind: 'create' })] })
    await flushPromises()
    expect(view.position()).toBe('3 of 3')
    expect(view.wrapper.find('[data-testid="version-published"]').exists()).toBe(false)
    await view.click('item-previous')
    expect(view.onPage()).toBe('Title 3')
    expect(view.text('version-published')).toBe('Published')
    await view.click('item-previous')
    expect(view.onPage()).toBe('Title 1')
    expect(view.text('version-published')).toBe('Published')
    expect(view.previews()).toEqual(['/_/change_history_entries/v3/restore', '/_/change_history_entries/v1/restore'])
  })

  test('the current version is the newest change to its content, marked Published when a publish came after it', async () => {
    const view = setup({ versions: [version(3, { kind: 'publish' }), version(2), version(1, { kind: 'create' })] })
    await flushPromises()
    expect(view.position()).toBe('2 of 2')
    expect(view.text('version-details')).toBe('Current version, from 2 Dec 2026, 10:00Edited by alice')
    expect(view.text('version-published')).toBe('Published')
  })

  test('over more than one page, publishes and a create are counted by the API, so every step is known before the last page is read', async () => {
    const versions = newestFirst(31).map(entry => entry.id === 'v31' ? { ...entry, kind: 'publish' } : entry.id === 'v1' ? { ...entry, kind: 'update' } : entry)
    const view = setup({ versions })
    await flushPromises()
    expect(view.lists()).toEqual(expect.arrayContaining([
      { resource: LIVE, values: 'false', kind: 'publish' },
      { resource: LIVE, values: 'false', kind: 'create' },
    ]))
    expect(view.position()).toBe('31 of 31')
    for (let step = 0; step < 29; step++) {
      await view.click('item-previous')
    }
    expect(view.position()).toBe('2 of 31')
    expect(view.onPage()).toBe('Title 1')
    await view.click('item-previous')
    expect(view.position()).toBe('1 of 31')
    expect(view.onPage()).toBe('Before 1')
    expect(view.restores().at(-1)).toEqual(['GET', '/_/change_history_entries/v1/restore', { version: 'before' }])
  })

  test('a history whose oldest kept entry is a publish (#842) offers the published wording as the oldest step, marked Published, restored with version=before on the edit after the publish', async () => {
    const view = setup({ versions: [version(2), version(1, { kind: 'publish' })] })
    await flushPromises()
    expect(view.position()).toBe('2 of 2')
    await view.click('item-previous')
    expect(view.position()).toBe('1 of 2')
    expect(view.onPage()).toBe('Before 2')
    expect(view.text('version-published')).toBe('Published')
    expect(view.text('version-details')).toBe('Before 2 Dec 2026, 10:00As it was before it was edited by alice')
    expect(view.wrapper.get('[data-testid="item-previous"]').attributes('aria-disabled')).toBe('true')
    await view.click('version-restore')
    expect(view.restores()).toEqual([
      ['GET', '/_/change_history_entries/v2/restore', { version: 'before' }],
      ['POST', '/_/change_history_entries/v2/restore', { version: 'before' }],
    ])
    expect(view.store.getResource(LIVE)?.data?.title).toBe('Before 2')
  })

  test.each([
    ['an edit, a publish and an edit', [version(3), version(2, { kind: 'publish' }), version(1)], [['v3', undefined, false], ['v1', undefined, true], ['v1', 'before', false]]],
    ['publishes in a row before the oldest edit', [version(3), version(2, { kind: 'publish' }), version(1, { kind: 'publish' })], [['v3', undefined, false], ['v3', 'before', true]]],
    ['a create under a publish', [version(3), version(2, { kind: 'publish' }), version(1, { kind: 'create' })], [['v3', undefined, false], ['v1', undefined, true]]],
    ['edits with no create', [version(2), version(1)], [['v2', undefined, false], ['v1', undefined, false], ['v1', 'before', false]]],
  ])('a history of %s offers one step per content change and a publish only as a marker (#842)', async (_, versions, expected) => {
    const view = setup({ versions })
    await flushPromises()
    expect(view.position()).toBe(`${expected.length} of ${expected.length}`)
    const shown: unknown[] = [[expected[0]![0], undefined, view.wrapper.find('[data-testid="version-published"]').exists()]]
    for (let step = 1; step < expected.length; step++) {
      await view.click('item-previous')
      const [, path, query] = view.restores().at(-1)!
      shown.push([String(path).match(/v\d+/)![0], (query as { version?: string } | undefined)?.version, view.wrapper.find('[data-testid="version-published"]').exists()])
    }
    expect(view.wrapper.get('[data-testid="item-previous"]').attributes('aria-disabled')).toBe('true')
    expect(shown).toEqual(expected)
  })

  test('a history of one page asks for no counts', async () => {
    const view = setup()
    await flushPromises()
    expect(view.lists()).toEqual([{ resource: LIVE, values: 'false' }])
  })

  test.each([422, 400])('a %i for the version before is said in words', async (status) => {
    const view = setup({ versions: [version(2), version(1)] })
    view.answers['GET /_/change_history_entries/v1/restore'] = () => {
      throw httpError(status, { detail: 'version must be after or before.' })
    }
    await flushPromises()
    await view.click('item-previous')
    await view.click('item-previous')
    expect(view.text('version-notice')).toBe('There is no earlier version to show.')
    expect(view.resources.viewedIri).toBeUndefined()
  })
})
