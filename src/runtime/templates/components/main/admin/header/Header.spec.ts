// @vitest-environment happy-dom
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref, reactive, computed, nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import Header from './Header.vue'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'
import type Cwa from '#cwa/cwa'
import * as cwaComposable from '#cwa/composables/cwa'
import { hasPageDataTypes } from '#cwa/admin/pages/page-data-presence'
import { CwaResourceApiStatuses, NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import { resourcesConfig } from '#build/cwa-config'
import { formatDateTime } from '#cwa/resources/date-time-input'
import type { MenuItem } from '#cwa/templates/components/core/ui/menu-entries'
import { SHORT_SCREEN_QUERY, useOneBar } from '#cwa/admin/editing/one-bar'
import { SHEET_QUERY } from '#cwa/templates/components/core/ui/sheet-media'
import { axe } from '../../../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../../../test/utils/focus-ring'
import { CwaServices } from '#cwa/cwa-services'

const strandedState = reactive({
  stranded: [] as any[],
  shown: [] as any[],
})

vi.mock('#cwa/admin/components/stranded-component-groups', () => ({
  useStrandedComponentGroups: () => ({
    stranded: computed(() => strandedState.stranded),
    shown: computed(() => strandedState.shown),
  }),
}))

const extensionState = vi.hoisted(() => ({ areas: [] as any[], topBarDefault: undefined as string[] | undefined }))

vi.mock('#build/cwa-extension-areas', () => ({
  get extensionAreas() { return extensionState.areas },
}))

const editModeOption = vi.hoisted(() => ({ startInEditMode: false }))

vi.mock('#build/cwa-admin-options', () => ({
  get topBarDefault() { return extensionState.topBarDefault },
  get startInEditMode() { return editModeOption.startInEditMode },
}))

const warmState = vi.hoisted(() => ({ warm: vi.fn() }))

vi.mock('#cwa/admin/editing/warm-inline-editors', () => ({
  warmInlineEditors: (...args: unknown[]) => warmState.warm(...args),
}))

vi.mock('#cwa/templates/components/core/admin/StrandedComponentGroupsModal.vue', () => ({
  default: {
    name: 'StrandedComponentGroupsModal',
    props: ['groups', 'targets'],
    emits: ['close'],
    template: '<div class="stranded-modal-stub" data-testid="stranded-groups-modal" />',
  },
}))

const pageDataState = vi.hoisted(() => ({ answer: Promise.resolve(true) as Promise<boolean> }))

vi.mock('#cwa/admin/pages/page-data-presence', () => ({
  hasPageDataTypes: vi.fn(() => pageDataState.answer),
}))

const fitState = vi.hoisted(() => ({ available: 10000, more: 40, widths: {} as Record<string, number> }))

vi.mock('./_parts/top-bar-measure', () => ({
  measureTopBar: vi.fn((list: HTMLElement) => ({
    available: fitState.available,
    more: fitState.more,
    widths: Object.fromEntries([...list.querySelectorAll<HTMLElement>('[data-top-bar-id]')]
      .filter(item => !item.hidden)
      .map(item => [item.dataset.topBarId!, fitState.widths[item.dataset.topBarId!] ?? 50])),
  })),
}))

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show: showToast, dismiss: vi.fn() }) }))
const { selectOnPage } = vi.hoisted(() => ({ selectOnPage: vi.fn(() => true) }))
vi.mock('#cwa/admin/editing/manageable-instances', async importOriginal => ({ ...(await importOriginal<object>()), selectOnPage }))

vi.mock('#cwa/templates/components/ui/Menu.vue', () => ({
  default: {
    name: 'CwaUiMenu',
    props: ['items', 'label', 'side', 'align', 'testId'],
    template: '<div class="kit-menu-stub"><slot /></div>',
  },
}))

class FakeResizeObserver {
  static all: FakeResizeObserver[] = []
  observed: Element[] = []
  constructor(public callback: () => void) {
    FakeResizeObserver.all.push(this)
  }

  observe(element: Element) {
    this.observed.push(element)
  }

  unobserve() {}

  disconnect() {
    this.observed = []
  }
}

vi.stubGlobal('ResizeObserver', FakeResizeObserver)

const errorRef = ref<any>(null)
const replaceMock = vi.fn()
const pushMock = vi.fn()

function resolveRoute(to: string | { name: string }) {
  const path = typeof to === 'string' ? to : `/_cwa/${to.name.slice('_cwa-'.length)}`
  return { path, fullPath: path }
}

const mockRouteMeta = reactive<{ cwa?: { admin?: boolean, fetch?: true } }>({ cwa: { fetch: true } })

mockNuxtImport('useError', () => () => errorRef)
const mockRoute = reactive<{ meta: { cwa?: { admin?: boolean } }, matched: object[], fullPath: string, path: string, params: Record<string, string> }>({ matched: [{}], meta: mockRouteMeta, fullPath: '/', path: '/', params: {} })

mockNuxtImport('useRoute', () => () => mockRoute)
mockNuxtImport('useRouter', () => () => ({ replace: replaceMock, push: pushMock, resolve: resolveRoute, currentRoute: { value: mockRoute } }))

function buildResources(overrides: Record<string, any> = {}) {
  return reactive({
    page: { value: { data: { reference: 'My Reference' } } },
    pageData: { value: { data: { 'title': 'My Data Title', '@type': 'BlogData', 'route': null } } },
    isDataPage: { value: false },
    isDynamicPage: { value: false },
    isLoading: { value: false },
    newResource: { value: null },
    currentResources: {},
    layoutIri: { value: '/_/layouts/1' },
    getChildIris: () => [],
    findAllPublishableIris: (iri: string) => [iri],
    displayPageIri: { value: '/_/pages/uuid-self' },
    getResource: () => computed(() => ({ apiState: { status: CwaResourceApiStatuses.SUCCESS } })),
    ...overrides,
  })
}

function buildAdmin(overrides: Record<string, any> = {}) {
  return reactive({
    isEditing: false,
    toggleEdit: vi.fn(),
    resourceStackManager: { showManager: { value: false } },
    ...overrides,
  })
}

function mockCwa({
  resources,
  admin,
  requestCount = 0,
  roles = ['ROLE_SUPER_ADMIN', 'ROLE_ADMIN', 'ROLE_USER_ADMIN', 'ROLE_CMS_ADMIN', 'ROLE_USER'],
  user = { '@id': '/_/users/admin' },
}: {
  resources?: any
  admin?: any
  requestCount?: number
  roles?: string[]
  user?: Record<string, any>
} = {}) {
  const res = resources ?? buildResources()
  const adm = admin ?? buildAdmin()
  const cwa = {
    services: new CwaServices(),
    resources: res,
    admin: adm,
    auth: { user: reactive(user), isAdmin: computed(() => roles.includes('ROLE_CMS_ADMIN')), canEdit: computed(() => roles.includes('ROLE_CMS_ADMIN') || roles.includes('ROLE_CMS_EDITOR')), hasRole: (role: string) => roles.includes(role) },
    resourcesManager: { requestCount: { value: requestCount }, confirmDiscardAddingResource: vi.fn(async () => true) },
  } as unknown as Cwa
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => cwa)
  mockedCwas.push(cwa)
  return { res, adm, cwa }
}

const mockedCwas: Cwa[] = []

function mountHeader(options: { stubs?: Record<string, any>, attachTo?: HTMLElement } = {}) {
  return mount(Header, {
    attachTo: options.attachTo,
    global: {
      stubs: {
        PathSelector: { name: 'PathSelector', template: '<div class="path-selector-stub" />' },
        RequestErrors: { name: 'RequestErrors', template: '<div class="request-errors-stub" />' },
        FailedSaveToasts: { name: 'FailedSaveToasts', template: '<div class="failed-save-toasts-stub" />' },
        Menu: { name: 'Menu', template: '<div class="menu-stub" />' },
        SpinnerTick: { name: 'SpinnerTick', props: ['isLoading', 'isPending'], template: '<div class="spinner-tick-stub" />' },
        OutdatedContentNotice: { name: 'OutdatedContentNotice', template: '<div class="outdated-stub" />' },
        CloneHighlight: { name: 'CloneHighlight', template: '<div class="clone-highlight-stub" />' },
        PresenceIndicator: { name: 'PresenceIndicator', template: '<div class="presence-indicator-stub" />' },
        ResourceLoadingIndicator: { name: 'ResourceLoadingIndicator', template: '<div class="loading-indicator-stub" />' },
        ResourceModalOverlayTemplate: {
          name: 'ResourceModalOverlayTemplate',
          props: ['show'],
          template: '<div class="overlay-stub" :data-show="show"><slot /></div>',
        },
        PageResourceAdminModal: {
          name: 'PageResourceAdminModal',
          props: ['iri', 'resourceType', 'hideViewLink'],
          emits: ['close', 'reload'],
          template: '<div class="page-admin-modal-stub" />',
        },
        CwaUiButton: {
          name: 'CwaUiButton',
          props: { label: String, variant: String, tone: String, size: String, icon: Object, iconOnly: Boolean, loading: Boolean, ariaLabel: String },
          emits: ['click'],
          template: '<button type="button" :aria-label="ariaLabel" @click="$emit(\'click\', $event)">{{ label }}<slot /></button>',
        },
        CwaUiToggle: {
          name: 'CwaUiToggle',
          props: ['modelValue', 'label'],
          template: '<div class="toggle-stub" />',
        },
        CwaUiIconCogIcon: { name: 'CwaUiIconCogIcon', template: '<svg class="cog-icon-stub" />' },
        CwaUiIconWarningIcon: { name: 'CwaUiIconWarningIcon', template: '<svg class="warning-icon-stub" />' },
        NuxtLink: { name: 'NuxtLink', props: ['to'], template: '<a :href="typeof to === \'string\' ? to : JSON.stringify(to)"><slot /></a>' },
        IconLayouts: { name: 'IconLayouts', template: '<svg class="icon-layouts" />' },
        IconPages: { name: 'IconPages', template: '<svg class="icon-pages" />' },
        IconData: { name: 'IconData', template: '<svg class="icon-data" />' },
        IconRoutes: { name: 'IconRoutes', template: '<svg class="icon-routes" />' },
        IconUsers: { name: 'IconUsers', template: '<svg class="icon-users" />' },
        ...options.stubs,
      },
    },
  })
}

describe('Header', () => {
  afterEach(() => {
    mockedCwas.forEach(cwa => useCloneMode(cwa).end())
    mockedCwas.length = 0
  })

  beforeEach(() => {
    vi.clearAllMocks()
    errorRef.value = null
    mockRouteMeta.cwa = { fetch: true }
    mockRoute.fullPath = '/'
    mockRoute.path = '/'
    pageDataState.answer = Promise.resolve(true)
    fitState.available = 10000
    fitState.more = 40
    fitState.widths = {}
    FakeResizeObserver.all = []
    extensionState.areas = []
    extensionState.topBarDefault = undefined
    editModeOption.startInEditMode = false
    strandedState.stranded = []
    strandedState.shown = []
  })

  describe('stranded component groups warning', () => {
    const strandedGroup = { iri: '/_/component_groups/top', reference: 'top', positions: [] }
    const otherStrandedGroup = { iri: '/_/component_groups/footer', reference: 'footer', positions: [] }
    const shownGroup = { iri: '/_/component_groups/hero', reference: 'hero' }

    test('shows no warning when no attached group is stranded', () => {
      mockCwa()
      const wrapper = mountHeader()
      expect(wrapper.find('[data-testid="stranded-groups-warning"]').exists()).toBe(false)
    })

    test('shows the warning with the count of stranded groups next to the Edit button', () => {
      strandedState.stranded = [strandedGroup, otherStrandedGroup]
      mockCwa()
      const wrapper = mountHeader()
      const warning = wrapper.find('[data-testid="stranded-groups-warning"]')
      expect(warning.exists()).toBe(true)
      expect(warning.text()).toContain('2')
      expect(warning.attributes('aria-label')).toBe('2 component groups attached to this page are not shown on it')
      expect(warning.element.parentElement!.textContent).toContain('Edit')
    })

    test('shows no warning on an admin page', () => {
      strandedState.stranded = [strandedGroup]
      mockRouteMeta.cwa = { admin: true }
      mockCwa()
      const wrapper = mountHeader()
      expect(wrapper.find('[data-testid="stranded-groups-warning"]').exists()).toBe(false)
    })

    test('opens the modal with every stranded group and the shown groups as targets, and closes it', async () => {
      strandedState.stranded = [strandedGroup, otherStrandedGroup]
      strandedState.shown = [shownGroup]
      mockCwa()
      const wrapper = mountHeader()
      expect(wrapper.findComponent({ name: 'StrandedComponentGroupsModal' }).exists()).toBe(false)
      await wrapper.find('[data-testid="stranded-groups-warning"]').trigger('click')
      await flushPromises()
      const modal = wrapper.findComponent({ name: 'StrandedComponentGroupsModal' })
      expect(modal.props('groups')).toEqual([strandedGroup, otherStrandedGroup])
      expect(modal.props('targets')).toEqual([shownGroup])
      modal.vm.$emit('close')
      await flushPromises()
      expect(wrapper.findComponent({ name: 'StrandedComponentGroupsModal' }).exists()).toBe(false)
    })
  })

  test('once mounted it starts loading the inline editor in the background for this app, so pressing Edit swaps text for the editor with no empty frame (#713)', async () => {
    warmState.warm.mockClear()
    const { cwa } = mockCwa()
    mountHeader()
    await flushPromises()
    expect(warmState.warm).toHaveBeenCalledExactlyOnceWith(cwa)
  })

  describe('starting in edit mode (cwa.admin.startInEditMode)', () => {
    function editableAdmin() {
      const admin = buildAdmin()
      admin.toggleEdit = vi.fn((editing?: boolean) => {
        admin.isEditing = editing ?? !admin.isEditing
      })
      return admin
    }

    test('turns edit mode on once the signed-in editor is known on a site page', async () => {
      editModeOption.startInEditMode = true
      const roles = reactive<string[]>([])
      const { adm } = mockCwa({ admin: editableAdmin(), roles })
      mountHeader()
      await flushPromises()
      expect(adm.isEditing).toBe(false)

      roles.push('ROLE_CMS_ADMIN')
      await flushPromises()
      expect(adm.toggleEdit).toHaveBeenCalledWith(true)
      expect(adm.isEditing).toBe(true)
    })

    test('waits for the page to load, as the Edit button does', async () => {
      editModeOption.startInEditMode = true
      const res = buildResources({ isLoading: { value: true } })
      const { adm } = mockCwa({ admin: editableAdmin(), resources: res })
      mountHeader()
      await flushPromises()
      expect(adm.isEditing).toBe(false)

      res.isLoading.value = false
      await flushPromises()
      expect(adm.isEditing).toBe(true)
    })

    test('leaves edit mode off after the admin turns it off, through later navigations', async () => {
      editModeOption.startInEditMode = true
      const res = buildResources()
      const { adm } = mockCwa({ admin: editableAdmin(), resources: res })
      const wrapper = mountHeader()
      await flushPromises()
      expect(adm.isEditing).toBe(true)

      await wrapper.findAll('button').find(button => button.text() === 'Done')!.trigger('click')
      await flushPromises()
      expect(adm.isEditing).toBe(false)

      res.isLoading.value = true
      mockRouteMeta.cwa = { admin: true }
      mockRoute.path = mockRoute.fullPath = '/_cwa/pages'
      await flushPromises()
      res.isLoading.value = false
      mockRouteMeta.cwa = { fetch: true }
      mockRoute.path = mockRoute.fullPath = '/about'
      await flushPromises()
      wrapper.unmount()
      mountHeader()
      await flushPromises()
      expect(adm.isEditing).toBe(false)
    })

    test('changes nothing when the option is off', async () => {
      const { adm } = mockCwa({ admin: editableAdmin() })
      mountHeader()
      await flushPromises()
      expect(adm.toggleEdit).not.toHaveBeenCalled()
      expect(adm.isEditing).toBe(false)
    })

    test('never turns it on for a signed-in user who cannot edit', async () => {
      editModeOption.startInEditMode = true
      const { adm } = mockCwa({ admin: editableAdmin(), roles: ['ROLE_USER_ADMIN', 'ROLE_USER'] })
      mountHeader()
      await flushPromises()
      expect(adm.toggleEdit).not.toHaveBeenCalled()
    })

    test('never turns it on on an admin page, and does once the admin reaches a site page', async () => {
      editModeOption.startInEditMode = true
      mockRouteMeta.cwa = { admin: true }
      mockRoute.path = mockRoute.fullPath = '/_cwa'
      const { adm } = mockCwa({ admin: editableAdmin() })
      mountHeader()
      await flushPromises()
      expect(adm.toggleEdit).not.toHaveBeenCalled()

      mockRouteMeta.cwa = { fetch: true }
      mockRoute.path = mockRoute.fullPath = '/'
      await flushPromises()
      expect(adm.isEditing).toBe(true)
    })
  })

  describe('mount + spacer side effect (onMounted)', () => {
    test('renders the header element and sets the spacer height to the header height', () => {
      mockCwa()
      const wrapper = mountHeader()
      const headerEl = wrapper.find('[ref="header"]').exists()
        ? wrapper.find('[ref="header"]')
        : null
      const refs = wrapper.vm.$refs as Record<string, HTMLElement>
      expect(refs.header).toBeTruthy()
      expect(refs.spacer).toBeTruthy()
      Object.defineProperty(refs.header, 'clientHeight', { value: 72, configurable: true })
      expect(refs.spacer.style.height).toMatch(/px$/)
      void headerEl
    })
  })

  describe('Edit / Done button', () => {
    test('Edit and Done are the kit\'s solid accent button, busy while the page loads', () => {
      mockCwa({ admin: buildAdmin({ isEditing: false }) })
      const wrapper = mountHeader()
      const editBtn = wrapper.findAllComponents({ name: 'CwaUiButton' }).find(b => b.props('label') === 'Edit')!
      expect(editBtn.props('variant')).toBe('solid')
    })

    test.each([
      [false, 'Edit'],
      [true, 'Done'],
    ])('editing %s, the button reads %s in words alone, and on a phone sits flush to the top bar\'s right edge', (isEditing, label) => {
      mockCwa({ admin: buildAdmin({ isEditing }) })
      const wrapper = mountHeader()
      const button = wrapper.findAllComponents({ name: 'CwaUiButton' }).find(b => b.props('label') === label)!

      expect(button.props('icon')).toBeUndefined()
      expect(button.props('variant')).toBe('solid')
      expect(button.classes()).toEqual(expect.arrayContaining(['cwa:max-sm:order-5', 'cwa:max-sm:self-stretch', 'cwa:max-sm:h-auto!']))
      expect(wrapper.get('[data-testid="header-bar"]').classes()).toEqual(expect.arrayContaining(['cwa:max-sm:pr-0', 'cwa:max-sm:pl-0', 'cwa:max-sm:pt-[3px]', 'cwa:max-sm:pb-0']))
    })

    test.each([
      ['a page', {}, 'type-static'],
      ['a template', { isDynamicPage: { value: true } }, 'type-dynamic'],
      ['routed page data', { isDataPage: { value: true }, pageData: { value: { data: { route: '/_/routes/r' } } } }, 'success'],
      ['unrouted page data', { isDataPage: { value: true }, pageData: { value: { data: {} } } }, 'warning'],
    ])('editing %s tints the top bar with 15 percent of its page type\'s colour, fading in and out, under its contents', async (_name, resources, colour) => {
      const admin = buildAdmin({ isEditing: false })
      mockCwa({ admin, resources: buildResources(resources) })
      const wrapper = mountHeader()
      const bar = () => wrapper.get('[data-testid="header-bar"]').classes()

      expect(bar()).toEqual(expect.arrayContaining([`cwa:before:bg-${colour}`, `cwa:after:bg-${colour}`, 'cwa:after:opacity-0', 'cwa:after:absolute', 'cwa:after:inset-0', 'cwa:after:transition-opacity', 'cwa:after:duration-700', 'cwa:after:ease-in-out', 'cwa:motion-reduce:after:transition-none']))
      expect(wrapper.get('[data-testid="header-bar"] > div').classes()).toContain('cwa:relative')

      admin.isEditing = true
      await nextTick()
      expect(bar()).toContain('cwa:after:opacity-15')
      expect(bar()).not.toContain('cwa:after:opacity-0')
    })

    test('an admin page is never tinted, even in edit mode', () => {
      mockCwa({ admin: buildAdmin({ isEditing: true }) })
      mockRouteMeta.cwa = { admin: true }
      mockRoute.path = mockRoute.fullPath = '/_cwa/pages'
      const wrapper = mountHeader()

      expect(wrapper.get('[data-testid="header-bar"]').classes()).not.toContain('cwa:after:opacity-15')
    })

    test('on a phone the top bar reads, left to right: menu, page settings, the status icons, the count, then Edit', () => {
      mockCwa({
        admin: buildAdmin({ isEditing: false }),
        resources: buildResources({ currentResources: { '/component/a?draft': { data: { _metadata: { publishable: { published: false } } } } } }),
      })
      const wrapper = mountHeader()
      const order = (selector: string) => wrapper.get(selector).classes().find(name => name.startsWith('cwa:max-sm:order-'))

      expect(order('[data-testid="header-menu"]')).toBe('cwa:max-sm:order-1')
      expect(wrapper.get('[data-testid="header-menu"]').classes()).toContain('cwa:max-sm:self-stretch')
      expect(order('[data-testid="header-centre"]')).toBe('cwa:max-sm:order-2')
      expect(wrapper.get('[data-testid="header-centre"]').classes()).toContain('cwa:max-sm:justify-start')
      expect(order('[data-testid="unpublished-count"]')).toBe('cwa:max-sm:order-4')
      expect(order('[data-testid="header-presence"]')).toBe('cwa:max-sm:order-3')
      expect(wrapper.get('[data-testid="header-presence"]').find('.presence-indicator-stub').exists()).toBe(true)
      expect(wrapper.get('[data-testid="header-presence"]').classes()).toContain('cwa:empty:hidden')
      expect(wrapper.get('[data-testid="header-start"]').classes()).toContain('cwa:max-sm:contents')
      expect(wrapper.get('[data-testid="header-end"]').classes()).toContain('cwa:max-sm:contents')
    })

    test.each([false, true])('editing %s, the count of unpublished drafts on the page, and a component not added yet, sits beside Edit and Done as its own button; at none it is not shown', async (isEditing) => {
      const resources = buildResources({
        currentResources: {
          '/component/a?draft': { data: { _metadata: { publishable: { published: false } } } },
          '/component/b': { data: { _metadata: { publishable: { published: true } } } },
        },
      })
      mockCwa({ admin: buildAdmin({ isEditing }), resources })
      const wrapper = mountHeader()
      const label = isEditing ? 'Done' : 'Edit'
      const button = () => wrapper.findAllComponents({ name: 'CwaUiButton' }).find(b => b.props('label') === label)!
      const count = () => wrapper.get('[data-testid="unpublished-count"]')

      expect(count().text()).toBe('1')
      expect(count().element.tagName).toBe('BUTTON')
      expect(count().attributes('aria-label')).toBe('1 unpublished on this page')
      expect(count().classes()).toEqual(expect.arrayContaining(['cwa:max-sm:self-stretch', 'cwa:pointer-coarse:min-h-hit', 'cwa:min-w-11', 'cwa:justify-center']))
      expect(button().props('ariaLabel')).toBeUndefined()

      resources.newResource = { value: { data: {} } }
      await nextTick()
      expect(count().text()).toBe('2')
      expect(count().attributes('aria-label')).toBe('2 unpublished on this page')

      resources.currentResources = {}
      resources.newResource = { value: null }
      await nextTick()
      expect(wrapper.find('[data-testid="unpublished-count"]').exists()).toBe(false)
    })

    test.each([false, true])('editing %s, the count opens the list of what is unpublished, named as the add dialog names them, and choosing one selects it on the page', async (isEditing) => {
      const [[type, config]] = Object.entries(resourcesConfig).filter(([, each]) => (each as any).name)
      const future = '2999-01-01T10:00:00.000Z'
      const resources = buildResources({
        currentResources: {
          '/component/a?draft': { data: { '@type': type, '_metadata': { publishable: { published: false } } } },
          '/component/s?draft': { data: { '@type': 'Unconfigured', 'publishedAt': future, '_metadata': { publishable: { published: false } } } },
        },
      })
      resources.newResource = { value: { data: { '@type': type } } }
      mockCwa({ admin: buildAdmin({ isEditing }), resources })
      const wrapper = mountHeader()
      const menu = wrapper.findAllComponents({ name: 'CwaUiMenu' }).find(each => each.props('label') === 'Unpublished on this page')!

      expect(menu.find('[data-testid="unpublished-count"]').exists()).toBe(true)
      expect(menu.props('items').map((item: MenuItem) => item.dot)).toEqual(['cwa:bg-warning', 'cwa:bg-accent-fg', 'cwa:bg-warning'])
      expect(menu.props('items').map(({ label, description }: MenuItem) => ({ label, description }))).toEqual([
        { label: (config as any).name, description: 'Draft' },
        { label: 'Unconfigured', description: `Scheduled ${formatDateTime(future)}` },
        { label: (config as any).name, description: 'Not added yet' },
      ])

      await menu.props('items')[0].onSelect()
      expect(selectOnPage).toHaveBeenCalledWith(expect.anything(), '/component/a?draft', expect.any(Function))
      await menu.props('items')[2].onSelect()
      expect(selectOnPage).toHaveBeenLastCalledWith(expect.anything(), NEW_RESOURCE_IRI, expect.any(Function))
    })

    test.each([[false, 'Edit'], [true, 'Done']])('editing %s, on a wide screen %s is at the far left with the count of unpublished drafts to its right', (isEditing, label) => {
      mockCwa({ admin: buildAdmin({ isEditing }), resources: buildResources({ currentResources: { '/component/a': { data: { '@type': 'Text', '_metadata': { publishable: { published: false } } } } } }) })
      const start = mountHeader().get('[data-testid="header-start"]')
      const [first, second] = start.findAll('button')

      expect(first!.text()).toBe(label)
      expect(second!.attributes('data-testid')).toBe('unpublished-count')
    })

    test('a draft in the layout says so in the list, also when its position holds the live version, and one that is not showing is named in a message', async () => {
      const draft = (type: string) => ({ data: { '@type': type, '_metadata': { publishable: { published: false } } } })
      const children: Record<string, string[]> = { '/_/layouts/1': ['/_/component_groups/1'], '/_/component_groups/1': ['/component/live'] }
      mockCwa({ resources: buildResources({
        currentResources: { '/component/draft': draft('Logo'), '/component/page': draft('Text') },
        getChildIris: (iri: string) => children[iri] ?? [],
        findAllPublishableIris: (iri: string) => iri === '/component/draft' ? ['/component/live', '/component/draft'] : [iri],
      }) })
      const wrapper = mountHeader()
      const items = wrapper.findAllComponents({ name: 'CwaUiMenu' }).find(each => each.props('label') === 'Unpublished on this page')!.props('items') as MenuItem[]

      expect(items.map(({ label, description }) => [label, description])).toEqual([['Logo', 'Draft · in the layout'], ['Text', 'Draft']])

      await items[0]!.onSelect!()
      const [, , onMissing] = selectOnPage.mock.lastCall as unknown as [unknown, string, () => void]
      expect(showToast).not.toHaveBeenCalled()
      onMissing()
      expect(showToast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Logo isn’t showing on this page' }))
    })

    test('a content editor gets Edit, but not the page settings, which only a content admin can change (#634)', () => {
      mockCwa({
        roles: ['ROLE_CMS_EDITOR', 'ROLE_USER'],
        admin: buildAdmin({ isEditing: false }),
        resources: buildResources({ page: { value: { data: { reference: 'About Us' } } } }),
      })
      const wrapper = mountHeader()
      expect(wrapper.findAllComponents({ name: 'CwaUiButton' }).map(button => button.props('label'))).toContain('Edit')
      expect(wrapper.find('[data-testid="page-settings"]').exists()).toBe(false)
    })

    test('shows "Edit" when not editing and calls toggleEdit on click', async () => {
      const { adm } = mockCwa({ admin: buildAdmin({ isEditing: false }) })
      const wrapper = mountHeader()
      const editBtn = wrapper.findAllComponents({ name: 'CwaUiButton' })
        .find(b => b.text().trim() === 'Edit')
      expect(editBtn).toBeTruthy()
      await editBtn!.trigger('click')
      expect(adm.toggleEdit).toHaveBeenCalled()
    })

    test.each([
      [false, 'Keep editing stays in edit mode with the new component still selected'],
      [true, 'Discard leaves edit mode'],
    ])('Done with a new component not yet added asks to discard it first: %s, %s', async (discard) => {
      const { adm, cwa } = mockCwa({ admin: buildAdmin({ isEditing: true }) })
      const confirm = vi.mocked(cwa.resourcesManager.confirmDiscardAddingResource)
      let answer!: (value: boolean) => void
      confirm.mockReturnValueOnce(new Promise((resolve) => {
        answer = resolve
      }))
      const wrapper = mountHeader()
      await wrapper.findAll('button').find(button => button.text().trim() === 'Done')!.trigger('click')
      expect(confirm).toHaveBeenCalledTimes(1)
      expect(adm.toggleEdit).not.toHaveBeenCalled()
      answer(discard)
      await flushPromises()
      if (discard) {
        expect(adm.toggleEdit).toHaveBeenCalledWith(false)
      }
      else {
        expect(adm.toggleEdit).not.toHaveBeenCalled()
      }
    })

    test('Done leaves edit mode while the page is loading, as straight after Permanently delete draft its position is read again (#857)', async () => {
      const { adm } = mockCwa({ admin: buildAdmin({ isEditing: true }), resources: buildResources({ isLoading: { value: true } }) })
      const wrapper = mountHeader({ stubs: { CwaUiButton: false } })
      await wrapper.findAll('button').find(button => button.text().trim() === 'Done')!.trigger('click')
      await flushPromises()
      expect(adm.toggleEdit).toHaveBeenCalledWith(false)
    })

    test('Edit still waits for the page to load', async () => {
      const { adm } = mockCwa({ admin: buildAdmin({ isEditing: false }), resources: buildResources({ isLoading: { value: true } }) })
      const wrapper = mountHeader({ stubs: { CwaUiButton: false } })
      await wrapper.findAll('button').find(button => button.text().trim() === 'Edit')!.trigger('click')
      await flushPromises()
      expect(adm.toggleEdit).not.toHaveBeenCalled()
    })

    test('Edit never asks about a new component', async () => {
      const { adm, cwa } = mockCwa({ admin: buildAdmin({ isEditing: false }) })
      const wrapper = mountHeader()
      await wrapper.findAll('button').find(button => button.text().trim() === 'Edit')!.trigger('click')
      expect(cwa.resourcesManager.confirmDiscardAddingResource).not.toHaveBeenCalled()
      expect(adm.toggleEdit).toHaveBeenCalledWith(true)
    })

    test('shows "Done" when editing', () => {
      mockCwa({ admin: buildAdmin({ isEditing: true }) })
      const wrapper = mountHeader()
      const labels = wrapper.findAllComponents({ name: 'CwaUiButton' }).map(b => b.text().trim())
      expect(labels).toContain('Done')
      expect(labels).not.toContain('Edit')
    })

    test('Edit button is not rendered on an admin page', () => {
      mockRouteMeta.cwa = { admin: true }
      mockCwa()
      const wrapper = mountHeader()
      const labels = wrapper.findAllComponents({ name: 'CwaUiButton' }).map(b => b.text().trim())
      expect(labels).not.toContain('Edit')
      expect(labels).not.toContain('Done')
    })

    test('Edit button is not rendered on an error page', () => {
      errorRef.value = { statusCode: 500 }
      mockCwa()
      const wrapper = mountHeader()
      const labels = wrapper.findAllComponents({ name: 'CwaUiButton' }).map(b => b.text().trim())
      expect(labels).not.toContain('Edit')
    })
  })

  describe('focus order follows what is seen', () => {
    test('Edit, then the page settings, then the menu, as they sit left to right', () => {
      mockCwa({
        admin: buildAdmin({ isEditing: false }),
        resources: buildResources({ page: { value: { data: { reference: 'About Us' } } } }),
      })
      const wrapper = mountHeader()
      const edit = wrapper.findAll('button').find(button => button.text().trim() === 'Edit')!.element
      const settings = wrapper.get('[data-testid="page-settings"]').element
      const menu = wrapper.get('.menu-stub').element
      expect(edit.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(settings.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    test('while editing, Done comes before the path selector', () => {
      mockCwa({ admin: buildAdmin({ isEditing: true, resourceStackManager: { showManager: { value: true } } }) })
      const wrapper = mountHeader()
      const done = wrapper.findAll('button').find(button => button.text().trim() === 'Done')!.element
      const selector = wrapper.get('.path-selector-stub').element
      expect(done.compareDocumentPosition(selector) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
  })

  describe('edit page label / button', () => {
    test('shows the page reference as the edit-page button label when not editing', () => {
      mockCwa({
        admin: buildAdmin({ isEditing: false }),
        resources: buildResources({ page: { value: { data: { reference: 'About Us' } } } }),
      })
      const wrapper = mountHeader()
      expect(wrapper.text()).toContain('About Us')
    })

    test('uses the page data title when on a data page', () => {
      mockCwa({
        admin: buildAdmin({ isEditing: false }),
        resources: buildResources({
          isDataPage: { value: true },
          pageData: { value: { data: { 'title': 'Latest News', '@type': 'NewsData' } } },
        }),
      })
      const wrapper = mountHeader()
      expect(wrapper.text()).toContain('Latest News')
    })

    test('falls back to "Data Page" when on a data page with no title', () => {
      mockCwa({
        admin: buildAdmin({ isEditing: false }),
        resources: buildResources({
          isDataPage: { value: true },
          pageData: { value: { data: { 'title': '', '@type': 'NewsData' } } },
        }),
      })
      const wrapper = mountHeader()
      expect(wrapper.text()).toContain('Data Page')
    })

    test('clicking the edit-page label opens the page admin modal', async () => {
      mockCwa({ admin: buildAdmin({ isEditing: false }) })
      const wrapper = mountHeader()
      expect(wrapper.findComponent({ name: 'PageResourceAdminModal' }).exists()).toBe(false)
      const button = wrapper.findAllComponents({ name: 'CwaUiButton' }).find(b => b.props('label') === 'My Reference')
      expect(button).toBeTruthy()
      expect(button!.props('ariaLabel')).toBe('Page settings: My Reference')
      await button!.trigger('click')
      expect(wrapper.findComponent({ name: 'PageResourceAdminModal' }).exists()).toBe(true)
    })

    test('the edit-page button is hidden while editing', () => {
      mockCwa({ admin: buildAdmin({ isEditing: true }) })
      const wrapper = mountHeader()
      expect(wrapper.text()).not.toContain('My Reference')
    })
  })

  describe('the prompt to select a component', () => {
    const PROMPT = 'Select a component to edit'
    const prompt = (wrapper: ReturnType<typeof mountHeader>) => wrapper.find('[data-testid="select-prompt"]')

    function mockPage({ isEditing = true, showManager = false, navigationDisabled = isEditing } = {}) {
      const admin = buildAdmin({ isEditing, resourceStackManager: { showManager: { value: showManager } } })
      const { cwa } = mockCwa({ admin })
      const state = reactive({ navigationDisabled })
      Object.defineProperty(cwa, 'navigationDisabled', { get: () => state.navigationDisabled })
      return { admin, cwa, state }
    }

    test('fills the path selector\'s place in edit mode while nothing is selected, gives way to it on a selection, and returns once nothing is selected', async () => {
      const { admin } = mockPage()
      const wrapper = mountHeader()
      const centre = wrapper.get('[data-testid="header-centre"]')

      expect(centre.text()).toBe(PROMPT)

      admin.resourceStackManager.showManager.value = true
      await nextTick()
      expect(prompt(wrapper).exists()).toBe(false)
      expect(centre.find('.path-selector-stub').exists()).toBe(true)

      admin.resourceStackManager.showManager.value = false
      await nextTick()
      expect(centre.text()).toBe(PROMPT)
    })

    test('is not there before Edit or after Done, when the page settings are', async () => {
      const { admin, state } = mockPage({ isEditing: false })
      const wrapper = mountHeader()
      const setEditing = async (editing: boolean) => {
        admin.isEditing = state.navigationDisabled = editing
        await nextTick()
      }

      expect(prompt(wrapper).exists()).toBe(false)
      expect(wrapper.find('[data-testid="page-settings"]').exists()).toBe(true)

      await setEditing(true)
      expect(prompt(wrapper).exists()).toBe(true)
      expect(wrapper.find('[data-testid="page-settings"]').exists()).toBe(false)

      await setEditing(false)
      expect(prompt(wrapper).exists()).toBe(false)
    })

    test.each([
      ['an admin page', () => { mockRouteMeta.cwa = { admin: true } }],
      ['an error page', () => { errorRef.value = { statusCode: 404 } }],
    ])('is never on %s, even in edit mode', (_name, visit) => {
      mockPage({ navigationDisabled: true })
      visit()

      expect(prompt(mountHeader()).exists()).toBe(false)
    })

    test('is never on an app page CWA cannot edit, as it has nothing to select', () => {
      mockPage({ navigationDisabled: false })

      expect(prompt(mountHeader()).exists()).toBe(false)
    })

    test.each([false, true])('move %s, is not there while cloning or moving, when a click places the component, and returns once that ends', async (move) => {
      const { cwa } = mockPage()
      const clone = useCloneMode(cwa)
      const wrapper = mountHeader()
      expect(prompt(wrapper).exists()).toBe(true)

      clone.start('/component/a', 'Title', move ? { positionIri: '/_/component_positions/1', fromLayout: false, from: { componentPosition: '/_/component_positions/1' } } : undefined)
      await nextTick()
      expect(prompt(wrapper).exists()).toBe(false)

      clone.end()
      await nextTick()
      expect(prompt(wrapper).exists()).toBe(true)
    })

    test('is one muted line, at the left of a phone\'s top bar and cut short rather than pushing Done off it, and in the middle of the window from tablet width', () => {
      mockPage()
      const wrapper = mountHeader()

      expect(prompt(wrapper).classes()).toEqual(expect.arrayContaining(['cwa:truncate', 'cwa:min-w-0', 'cwa:text-fg-muted', 'cwa:max-sm:pl-4']))
      expect(wrapper.get('[data-testid="header-centre"]').classes()).toEqual(expect.arrayContaining([
        'cwa:max-sm:order-2', 'cwa:max-sm:min-w-0', 'cwa:max-sm:flex-1', 'cwa:max-sm:justify-start',
        'cwa:sm:absolute', 'cwa:sm:left-1/2', 'cwa:sm:-translate-x-1/2',
      ]))
    })

    test('is plain text a screen reader can read but is never told of, so it does not talk over a selection\'s announcement', async () => {
      mockPage()
      const wrapper = mountHeader({ attachTo: document.body })

      expect(prompt(wrapper).attributes('role')).toBeUndefined()
      expect(prompt(wrapper).attributes('aria-hidden')).toBeUndefined()
      expect(prompt(wrapper).element.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull()
      expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
      wrapper.unmount()
    })
  })

  describe('PathSelector', () => {
    test('renders PathSelector while editing when the resource stack manager is showing', () => {
      mockCwa({
        admin: buildAdmin({ isEditing: true, resourceStackManager: { showManager: { value: true } } }),
      })
      const wrapper = mountHeader()
      expect(wrapper.findComponent({ name: 'PathSelector' }).exists()).toBe(true)
    })

    test('does not render PathSelector when the manager is hidden', () => {
      mockCwa({
        admin: buildAdmin({ isEditing: true, resourceStackManager: { showManager: { value: false } } }),
      })
      const wrapper = mountHeader()
      expect(wrapper.findComponent({ name: 'PathSelector' }).exists()).toBe(false)
    })
  })

  describe('admin nav links', () => {
    test('renders the admin navigation links when on an admin page', async () => {
      mockRouteMeta.cwa = { admin: true }
      mockCwa()
      const wrapper = mountHeader()
      await flushPromises()
      const hrefs = wrapper.findAll('a').map(a => a.attributes('href'))
      expect(hrefs).toEqual(
        expect.arrayContaining(['/_cwa/layouts', '/_cwa/pages', '/_cwa/data', '/_cwa/routes', '/_cwa/users']),
      )
    })

    test('does not render admin nav links on a normal page', () => {
      mockCwa()
      const wrapper = mountHeader()
      const hrefs = wrapper.findAll('a').map(a => a.attributes('href'))
      expect(hrefs).not.toContain('/_cwa/layouts')
    })
  })

  describe('Skip to content (#518)', () => {
    const skip = (wrapper: ReturnType<typeof mountHeader>) => wrapper.findAll('a').filter(link => link.text() === 'Skip to content')

    test('on an admin page the first thing to tab to is Skip to content, a link to the admin page\'s main, shown only while focused', async () => {
      mockRouteMeta.cwa = { admin: true }
      mockCwa()
      const wrapper = mountHeader()
      await flushPromises()
      const links = skip(wrapper)
      expect(links).toHaveLength(1)
      expect(links[0]!.attributes('href')).toBe('#cwa-admin-main')
      expect(links[0]!.element).toBe(wrapper.element.querySelector('a, button, input, select, textarea, [tabindex]'))
      expect(links[0]!.classes()).toEqual(expect.arrayContaining(['cwa:sr-only', 'cwa:focus-visible:not-sr-only']))
    })

    test('Skip to content moves focus into the main landmark without changing the URL\'s hash, which picks a tab on Site settings', async () => {
      mockRouteMeta.cwa = { admin: true }
      mockCwa()
      const main = document.createElement('main')
      main.id = 'cwa-admin-main'
      main.tabIndex = -1
      document.body.append(main)
      const wrapper = mountHeader({ attachTo: document.body })
      await flushPromises()
      const hash = window.location.hash
      await skip(wrapper)[0]!.trigger('click')
      expect(document.activeElement).toBe(main)
      expect(window.location.hash).toBe(hash)
      expect(pushMock).not.toHaveBeenCalled()
      main.remove()
    })

    test('on a site page Skip to content is the first thing to tab to, and moves focus to the page area without changing the URL (#658)', async () => {
      mockCwa()
      const area = document.createElement('div')
      area.setAttribute('data-cwa-page-area', '')
      document.body.append(area)
      const wrapper = mountHeader({ attachTo: document.body })
      await flushPromises()
      const links = skip(wrapper)
      expect(links).toHaveLength(1)
      expect(links[0]!.element).toBe(wrapper.element.querySelector('a, button, input, select, textarea, [tabindex]'))
      expect(links[0]!.classes()).toEqual(expect.arrayContaining(['cwa:sr-only', 'cwa:focus-visible:not-sr-only']))
      expect(area.hasAttribute('tabindex')).toBe(false)

      const hash = window.location.hash
      await links[0]!.trigger('click')
      expect(document.activeElement).toBe(area)
      expect(area.getAttribute('tabindex')).toBe('-1')
      expect(window.location.hash).toBe(hash)
      expect(pushMock).not.toHaveBeenCalled()

      area.blur()
      expect(area.hasAttribute('tabindex')).toBe(false)
      wrapper.unmount()
      area.remove()
    })

    test('in edit mode on a site page, Skip to content is never taken as a site link: its click stops at the header, so no link menu opens (#714)', async () => {
      mockCwa({ admin: buildAdmin({ isEditing: true }) })
      const area = document.createElement('div')
      area.setAttribute('data-cwa-page-area', '')
      document.body.append(area)
      const root = document.createElement('div')
      const rootClick = vi.fn()
      root.addEventListener('click', rootClick)
      document.body.append(root)
      const wrapper = mountHeader({ attachTo: root })
      await flushPromises()
      await skip(wrapper)[0]!.trigger('click')
      expect(document.activeElement).toBe(area)
      expect(rootClick).not.toHaveBeenCalled()
      wrapper.unmount()
      root.remove()
      area.remove()
    })

    test('the page area keeps a tabindex of its own after Skip to content leaves it (#658)', async () => {
      mockCwa()
      const area = document.createElement('div')
      area.setAttribute('data-cwa-page-area', '')
      area.tabIndex = 0
      document.body.append(area)
      const wrapper = mountHeader({ attachTo: document.body })
      await flushPromises()
      await skip(wrapper)[0]!.trigger('click')
      expect(document.activeElement).toBe(area)
      area.blur()
      expect(area.getAttribute('tabindex')).toBe('0')
      wrapper.unmount()
      area.remove()
    })
  })

  describe('landmarks (#658)', () => {
    test('on a site page the header is a region named Site editor', async () => {
      mockCwa()
      const wrapper = mountHeader({ attachTo: document.body })
      await flushPromises()
      const header = wrapper.get('[data-testid="header-bar"]')
      expect(header.attributes('role')).toBe('region')
      expect(header.attributes('aria-label')).toBe('Site editor')
      expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
      wrapper.unmount()
    })

    test('on an admin page the header is no region, as its Admin navigation already names it', async () => {
      mockRouteMeta.cwa = { admin: true }
      mockCwa()
      const wrapper = mountHeader()
      await flushPromises()
      expect(wrapper.get('[data-testid="header-bar"]').attributes('role')).toBeUndefined()
      expect(wrapper.find('nav[aria-label="Admin"]').exists()).toBe(true)
    })
  })

  describe('View site (#518)', () => {
    const viewSite = (wrapper: ReturnType<typeof mountHeader>) => wrapper.findAllComponents({ name: 'CwaUiButton' }).filter(button => button.props('label') === 'View site')

    test('on an admin page View site sits where Edit sits on the site, a labelled button at every width since a phone\'s header has nothing else, and goes back to the site page the admin was on', async () => {
      mockCwa()
      mockRoute.fullPath = '/blog/first?tag=news'
      const wrapper = mountHeader()
      mockRouteMeta.cwa = { admin: true }
      mockRoute.fullPath = '/_cwa/pages'
      await flushPromises()
      const buttons = viewSite(wrapper)
      expect(buttons).toHaveLength(1)
      const [button] = buttons
      expect(button!.props('iconOnly')).toBe(false)
      expect(button!.props('icon')).toBeTruthy()
      expect(button!.classes().filter(name => /sm:hidden/.test(name))).toEqual([])
      expect(wrapper.get('[data-testid="header-centre"]').element.contains(button!.element)).toBe(false)
      expect(button!.element.compareDocumentPosition(wrapper.get('[data-testid="header-centre"]').element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      await button!.trigger('click')
      expect(pushMock).toHaveBeenCalledWith('/blog/first?tag=news')
      expect(wrapper.findAll('button').map(button => button.text())).not.toContain('Edit')
    })

    test('remembers the site page when the header is mounted again in the admin area, and never an error page', async () => {
      mockCwa()
      mockRoute.fullPath = '/about'
      mountHeader().unmount()
      errorRef.value = { statusCode: 404 }
      mockRoute.fullPath = '/missing'
      mountHeader().unmount()
      errorRef.value = null
      mockRouteMeta.cwa = { admin: true }
      mockRoute.fullPath = '/_cwa/pages'
      await viewSite(mountHeader())[0]!.trigger('click')
      expect(pushMock).toHaveBeenCalledWith('/about')
    })

    test('goes to the home page when no site page has been seen', async () => {
      mockRouteMeta.cwa = { admin: true }
      mockCwa()
      await viewSite(mountHeader())[0]!.trigger('click')
      expect(pushMock).toHaveBeenCalledWith('/')
    })

    describe('on an error page', () => {
      const states = reactive<Record<string, { data?: Record<string, unknown>, apiState: { status: number } }>>({})

      function mockSite({ navigationDisabled = false } = {}) {
        const { cwa } = mockCwa({ resources: buildResources({ getResource: (iri: string) => computed(() => states[iri]) }) })
        Object.assign(cwa, { navigationDisabled, followsRedirect: () => !navigationDisabled })
      }

      async function goTo(path: string, status: number, data?: Record<string, unknown>) {
        states[`/_/routes/${path}`] = { data, apiState: { status: CwaResourceApiStatuses.IN_PROGRESS } }
        mockRoute.fullPath = mockRoute.path = path
        await flushPromises()
        states[`/_/routes/${path}`]!.apiState.status = status
        await flushPromises()
      }

      beforeEach(() => {
        Object.keys(states).forEach(key => delete states[key])
      })

      test('goes to the last page that loaded, not the one that failed, even once the error is cleared', async () => {
        mockSite()
        const wrapper = mountHeader()
        await goTo('/about', CwaResourceApiStatuses.SUCCESS)
        await goTo('/missing', CwaResourceApiStatuses.ERROR)
        errorRef.value = { statusCode: 404 }
        await flushPromises()
        await viewSite(wrapper)[0]!.trigger('click')
        expect(pushMock).toHaveBeenLastCalledWith('/about')

        errorRef.value = null
        await flushPromises()
        wrapper.unmount()
        errorRef.value = { statusCode: 404 }
        await viewSite(mountHeader())[0]!.trigger('click')
        expect(pushMock).toHaveBeenLastCalledWith('/about')
      })

      test('goes back to an app\'s own page, which the API has no route for', async () => {
        mockSite()
        mockRouteMeta.cwa = undefined
        mockRoute.fullPath = mockRoute.path = '/search'
        const wrapper = mountHeader()
        mockRouteMeta.cwa = { fetch: true }
        await goTo('/missing', CwaResourceApiStatuses.ERROR)
        errorRef.value = { statusCode: 404 }
        await flushPromises()
        await viewSite(wrapper)[0]!.trigger('click')
        expect(pushMock).toHaveBeenLastCalledWith('/search')
      })

      test('never goes back to a redirect whose target failed', async () => {
        mockSite()
        const wrapper = mountHeader()
        await goTo('/about', CwaResourceApiStatuses.SUCCESS)
        await goTo('/old', CwaResourceApiStatuses.SUCCESS, { redirectPath: '/new' })
        await goTo('/new', CwaResourceApiStatuses.ERROR)
        errorRef.value = { statusCode: 500 }
        await flushPromises()
        await viewSite(wrapper)[0]!.trigger('click')
        expect(pushMock).toHaveBeenLastCalledWith('/about')
      })

      test('a redirect an admin stays on while editing is a page that loaded', async () => {
        mockSite({ navigationDisabled: true })
        const wrapper = mountHeader()
        await goTo('/old', CwaResourceApiStatuses.SUCCESS, { redirectPath: '/new' })
        mockRouteMeta.cwa = { admin: true }
        mockRoute.fullPath = mockRoute.path = '/_cwa/pages'
        await flushPromises()
        await viewSite(wrapper)[0]!.trigger('click')
        expect(pushMock).toHaveBeenLastCalledWith('/old')
      })

      test('goes home when the last page that loaded is the one that now fails', async () => {
        mockSite()
        const wrapper = mountHeader()
        await goTo('/about', CwaResourceApiStatuses.SUCCESS)
        errorRef.value = { statusCode: 500 }
        await flushPromises()
        await viewSite(wrapper)[0]!.trigger('click')
        expect(pushMock).toHaveBeenLastCalledWith('/')
      })

      test('loads the page again when the home page is the one that failed', async () => {
        const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
        mockSite()
        errorRef.value = { statusCode: 404 }
        await viewSite(mountHeader())[0]!.trigger('click')
        expect(reload).toHaveBeenCalledOnce()
        expect(pushMock).not.toHaveBeenCalled()
        reload.mockRestore()
      })
    })

    test('shows on an error page, where Edit does not', () => {
      errorRef.value = { statusCode: 500 }
      mockCwa()
      expect(viewSite(mountHeader())).toHaveLength(1)
    })

    test('a page of the site keeps Edit and has no View site', () => {
      mockCwa()
      const wrapper = mountHeader()
      expect(viewSite(wrapper)).toHaveLength(0)
      expect(wrapper.findAll('button').map(button => button.text())).toContain('Edit')
    })
  })

  describe('the admin top bar', () => {
    const centreLinks = (wrapper: ReturnType<typeof mountHeader>) => wrapper.findAll('[data-testid="header-centre"] a').map(link => [link.attributes('href'), link.find('.cwa\\:sr-only').text()])
    const shop = { segment: 'shop', label: 'Shop', icon: '<svg id="shop-icon" />', topBar: true, pages: [{ path: '', label: 'Orders', role: 'ROLE_ADMIN' }] }

    async function mountAdminBar(path = '/_cwa/pages') {
      mockRouteMeta.cwa = { admin: true }
      mockRoute.fullPath = path
      mockRoute.path = path
      const wrapper = mountHeader()
      await flushPromises()
      return wrapper
    }

    test('starts with a link named Dashboard that goes to the Dashboard', async () => {
      mockCwa()
      const wrapper = await mountAdminBar()
      const home = wrapper.get('[data-testid="header-centre"] a')
      expect(home.attributes('href')).toBe('/_cwa')
      expect(home.text()).toBe('Dashboard')
      expect(home.get('[data-testid="top-bar-home-icon"]').attributes('aria-hidden')).toBe('true')
    })

    test('after the Dashboard link come Pages and Data, an extension that asks for the top bar with its icon, then Routes, Layouts and Users', async () => {
      extensionState.areas = [shop]
      mockCwa()
      const wrapper = await mountAdminBar()
      expect(centreLinks(wrapper)).toEqual([
        ['/_cwa', 'Dashboard'],
        ['/_cwa/pages', 'Pages'],
        ['/_cwa/data', 'Data'],
        ['{"name":"_cwa-shop"}', 'Shop'],
        ['/_cwa/routes', 'Routes'],
        ['/_cwa/layouts', 'Layouts'],
        ['/_cwa/users', 'Users'],
      ])
      expect(wrapper.find('[data-testid="header-centre"] #shop-icon').exists()).toBe(true)
    })

    test('follows the developer\'s default when the admin has chosen nothing, keeping the Dashboard link first', async () => {
      extensionState.areas = [shop]
      extensionState.topBarDefault = ['routes', 'ext:shop']
      mockCwa()
      expect(centreLinks(await mountAdminBar())).toEqual([
        ['/_cwa', 'Dashboard'],
        ['/_cwa/routes', 'Routes'],
        ['{"name":"_cwa-shop"}', 'Shop'],
      ])
    })

    test('follows the admin\'s own list over the developer\'s, and changes as soon as it is saved', async () => {
      extensionState.areas = [shop]
      extensionState.topBarDefault = ['routes']
      const { cwa } = mockCwa({ user: { '@id': '/_/users/admin', 'adminPreferences': { topBar: ['ext:shop', 'pages'] } } })
      const wrapper = await mountAdminBar()
      expect(centreLinks(wrapper)).toEqual([
        ['/_cwa', 'Dashboard'],
        ['{"name":"_cwa-shop"}', 'Shop'],
        ['/_cwa/pages', 'Pages'],
      ])
      cwa.auth.user!.adminPreferences = { topBar: ['data'] }
      await flushPromises()
      expect(centreLinks(wrapper)).toEqual([
        ['/_cwa', 'Dashboard'],
        ['/_cwa/data', 'Data'],
      ])
    })

    test('Data is left out until the API documentation says the site has page data types', async () => {
      let answer!: (value: boolean) => void
      pageDataState.answer = new Promise((resolve) => {
        answer = resolve
      })
      const { cwa } = mockCwa()
      const wrapper = await mountAdminBar()
      expect(vi.mocked(hasPageDataTypes)).toHaveBeenCalledWith(cwa)
      expect(centreLinks(wrapper).map(([, label]) => label)).not.toContain('Data')
      answer(true)
      await flushPromises()
      expect(centreLinks(wrapper).map(([, label]) => label)).toContain('Data')
    })

    test('Data stays out when the site has no page data types', async () => {
      pageDataState.answer = Promise.resolve(false)
      mockCwa()
      expect(centreLinks(await mountAdminBar()).map(([, label]) => label)).toEqual(['Dashboard', 'Pages', 'Routes', 'Layouts', 'Users'])
    })

    test('the Dashboard link and the quick links are one landmark named Admin', async () => {
      mockCwa()
      const wrapper = await mountAdminBar()
      const nav = wrapper.get('nav[aria-label="Admin"]')
      expect(nav.findAll('a')).toHaveLength(centreLinks(wrapper).length)
      expect(nav.findAll('a')[0]!.text()).toBe('Dashboard')
    })

    test.each([
      ['/_cwa', 'Dashboard'],
      ['/_cwa/pages', 'Pages'],
      ['/_cwa/pages/some-page-id', 'Pages'],
      ['/_cwa/shop/orders', 'Shop'],
    ])('on %s only the %s link is the current page', async (path, current) => {
      extensionState.areas = [shop]
      mockCwa()
      const wrapper = await mountAdminBar(path)
      const marked = wrapper.findAll('nav[aria-label="Admin"] a').filter(link => link.attributes('aria-current') === 'page').map(link => link.text())
      expect(marked).toEqual([current])
    })

    test('the built-in icons are hidden from assistive technology, and every link shows a focus ring and is a full target on touch', async () => {
      mockCwa()
      const wrapper = await mountAdminBar()
      const links = wrapper.findAll('nav[aria-label="Admin"] a')
      expect(links.map(link => !!link.find('svg').element.closest('[aria-hidden="true"]'))).toEqual(links.map(() => true))
      for (const link of links) {
        expect(link.classes()).toEqual(expect.arrayContaining(['cwa:outline-transparent', 'cwa:focus-visible:outline-2', 'cwa:focus-visible:outline-accent-fg', 'cwa:pointer-coarse:min-h-hit', 'cwa:pointer-coarse:min-w-hit']))
        expect(link.classes()).not.toContain('cwa:outline-none')
      }
      expect(wrapper.get('nav[aria-label="Admin"] ul').classes()).toContain('cwa:pointer-coarse:gap-x-2')
    })

    test('on an admin page the bar is one row, so the links take the room between View site and the menu and never sit over them', async () => {
      mockCwa()
      const wrapper = await mountAdminBar()
      const centre = wrapper.get('[data-testid="header-centre"]')
      expect(centre.classes()).toEqual(expect.arrayContaining(['cwa:flex', 'cwa:flex-1', 'cwa:min-w-0']))
      expect(centre.classes()).not.toContain('cwa:sm:absolute')
    })

    test('a page of the site keeps its centred page settings', () => {
      mockCwa()
      expect(mountHeader().get('[data-testid="header-centre"]').classes()).toContain('cwa:sm:absolute')
    })

    test('below sm on an admin page the links and the menu give way to the bottom bar', async () => {
      mockCwa()
      const wrapper = await mountAdminBar()
      expect(wrapper.get('[data-testid="header-centre"]').classes()).toContain('cwa:max-sm:hidden')
      expect(wrapper.get('.menu-stub').element.parentElement!.classList).toContain('cwa:max-sm:hidden')
    })

    test('a page of the site keeps the menu at every width, as the way into the admin', () => {
      mockCwa()
      const wrapper = mountHeader()
      expect(wrapper.get('.menu-stub').element.parentElement!.classList).not.toContain('cwa:max-sm:hidden')
    })

    test('an error page keeps the menu at every width, where no bottom bar shows', () => {
      errorRef.value = { statusCode: 404 }
      mockCwa()
      const wrapper = mountHeader()
      expect(wrapper.get('.menu-stub').element.parentElement!.classList).not.toContain('cwa:max-sm:hidden')
      expect(wrapper.get('[data-testid="header-centre"]').classes()).not.toContain('cwa:max-sm:hidden')
    })
  })

  describe('the quick links that do not fit (#518)', () => {
    const items = (wrapper: ReturnType<typeof mountHeader>) => wrapper.findAll('[data-top-bar-id]')
    const shownLabels = (wrapper: ReturnType<typeof mountHeader>) => items(wrapper).filter(item => !(item.element as HTMLElement).hidden).map(item => item.find('.cwa\\:sr-only').text())
    const hiddenLabels = (wrapper: ReturnType<typeof mountHeader>) => items(wrapper).filter(item => (item.element as HTMLElement).hidden).map(item => item.find('.cwa\\:sr-only').text())
    const more = (wrapper: ReturnType<typeof mountHeader>) => wrapper.findComponent({ name: 'CwaUiMenu' })

    async function mountAdminBar(path = '/_cwa/layouts') {
      mockRouteMeta.cwa = { admin: true }
      mockRoute.fullPath = path
      mockRoute.path = path
      const wrapper = mountHeader()
      await flushPromises()
      return wrapper
    }

    test('when every link fits, all show and there is no More', async () => {
      fitState.available = 250
      mockCwa()
      const wrapper = await mountAdminBar()
      expect(shownLabels(wrapper)).toEqual(['Pages', 'Data', 'Routes', 'Layouts', 'Users'])
      expect(more(wrapper).exists()).toBe(false)
      expect(wrapper.find('[aria-label="More quick links"]').exists()).toBe(false)
    })

    test('the links that do not fit are hidden, so Tab skips them, and More quick links lists exactly those in order', async () => {
      fitState.available = 249
      mockCwa()
      const wrapper = await mountAdminBar()
      expect(shownLabels(wrapper)).toEqual(['Pages', 'Data', 'Routes', 'Layouts'])
      expect(hiddenLabels(wrapper)).toEqual(['Users'])
      fitState.available = 170
      FakeResizeObserver.all.at(-1)!.callback()
      await flushPromises()
      expect(shownLabels(wrapper)).toEqual(['Pages', 'Layouts'])
      const menu = more(wrapper)
      expect(menu.props('label')).toBe('More quick links')
      expect(menu.props('items').map((item: { label: string }) => item.label)).toEqual(['Data', 'Routes', 'Users'])
      const trigger = menu.get('button')
      expect(trigger.attributes('aria-label')).toBe('More quick links')
      expect(trigger.get('svg').attributes('aria-hidden')).toBe('true')
      expect(trigger.classes()).toEqual(expect.arrayContaining(['cwa:outline-transparent', 'cwa:focus-visible:outline-2', 'cwa:pointer-coarse:min-h-hit', 'cwa:pointer-coarse:min-w-hit']))
      menu.props('items')[1].onSelect()
      expect(pushMock).toHaveBeenCalledWith('/_cwa/routes')
    })

    test('the current area takes the last place that shows, never the More menu', async () => {
      fitState.available = 170
      mockCwa()
      const wrapper = await mountAdminBar('/_cwa/users/some-user')
      expect(shownLabels(wrapper)).toEqual(['Pages', 'Users'])
      expect(more(wrapper).props('items').map((item: { label: string }) => item.label)).toEqual(['Data', 'Routes', 'Layouts'])
    })

    test('measures again when the bar or a link is resized, keeping the width of a link while it is hidden', async () => {
      fitState.available = 120
      mockCwa()
      const wrapper = await mountAdminBar()
      expect(shownLabels(wrapper)).toEqual(['Layouts'])
      const observer = FakeResizeObserver.all.at(-1)!
      const list = wrapper.get('nav[aria-label="Admin"] ul').element
      expect(observer.observed).toContain(list)
      expect(observer.observed).toEqual(expect.arrayContaining(items(wrapper).map(item => item.element)))
      fitState.available = 200
      observer.callback()
      await flushPromises()
      expect(shownLabels(wrapper)).toEqual(['Pages', 'Data', 'Layouts'])
      fitState.available = 250
      FakeResizeObserver.all.at(-1)!.callback()
      await flushPromises()
      expect(shownLabels(wrapper)).toEqual(['Pages', 'Data', 'Routes', 'Layouts', 'Users'])
      expect(more(wrapper).exists()).toBe(false)
    })

    test('measures again when the links change', async () => {
      fitState.available = 170
      const { cwa } = mockCwa({ user: { '@id': '/_/users/admin', 'adminPreferences': { topBar: ['pages'] } } })
      const wrapper = await mountAdminBar()
      expect(shownLabels(wrapper)).toEqual(['Pages'])
      fitState.widths = { routes: 200 }
      cwa.auth.user!.adminPreferences = { topBar: ['pages', 'routes'] }
      await flushPromises()
      expect(shownLabels(wrapper)).toEqual(['Pages'])
      expect(more(wrapper).props('items').map((item: { label: string }) => item.label)).toEqual(['Routes'])
    })
  })

  describe('editing controls (SpinnerTick vs Menu)', () => {
    test('shows the SpinnerTick (not the Menu) while editing', () => {
      mockCwa({ admin: buildAdmin({ isEditing: true }) })
      const wrapper = mountHeader()
      expect(wrapper.findComponent({ name: 'SpinnerTick' }).exists()).toBe(true)
      expect(wrapper.findComponent({ name: 'Menu' }).exists()).toBe(false)
    })

    test('shows the Menu (not the SpinnerTick) when not editing', () => {
      mockCwa({ admin: buildAdmin({ isEditing: false }) })
      const wrapper = mountHeader()
      expect(wrapper.findComponent({ name: 'Menu' }).exists()).toBe(true)
      expect(wrapper.findComponent({ name: 'SpinnerTick' }).exists()).toBe(false)
    })

    test.each([
      ['an admin page', { admin: true }, null],
      ['an error page', { admin: false }, { statusCode: 404 }],
    ])('%s in edit mode has the Menu, with the SpinnerTick beside it only while something is saving', (_name, meta, error) => {
      mockRouteMeta.cwa = meta
      errorRef.value = error
      mockCwa({ admin: buildAdmin({ isEditing: true }) })
      const idle = mountHeader()
      expect(idle.findComponent({ name: 'Menu' }).exists()).toBe(true)
      expect(idle.findComponent({ name: 'SpinnerTick' }).exists()).toBe(false)
      idle.unmount()

      mockCwa({ admin: buildAdmin({ isEditing: true }), requestCount: 1 })
      const saving = mountHeader()
      expect(saving.findComponent({ name: 'Menu' }).exists()).toBe(true)
      expect(saving.findComponent({ name: 'SpinnerTick' }).props('isLoading')).toBe(true)
    })

    test('SpinnerTick is-loading reflects resourcesManager.requestCount > 0', () => {
      mockCwa({ admin: buildAdmin({ isEditing: true }), requestCount: 3 })
      const wrapper = mountHeader()
      expect(wrapper.findComponent({ name: 'SpinnerTick' }).props('isLoading')).toBe(true)
    })

    test('SpinnerTick is-loading is false when requestCount is 0', () => {
      mockCwa({ admin: buildAdmin({ isEditing: true }), requestCount: 0 })
      const wrapper = mountHeader()
      expect(wrapper.findComponent({ name: 'SpinnerTick' }).props('isLoading')).toBe(false)
    })

    test('SpinnerTick is-pending reflects a pending newResource', () => {
      mockCwa({
        admin: buildAdmin({ isEditing: true }),
        resources: buildResources({ newResource: { value: { '@id': '/component/new' } } }),
      })
      const wrapper = mountHeader()
      expect(wrapper.findComponent({ name: 'SpinnerTick' }).props('isPending')).toBe(true)
    })
  })

  describe('highlightClass', () => {
    function classOf(wrapper: ReturnType<typeof mountHeader>) {
      const refs = wrapper.vm.$refs as Record<string, HTMLElement>
      return refs.header.className
    }

    test('is a 3px strip, as tall as Nuxt\'s loading indicator', () => {
      mockCwa()
      const wrapper = mountHeader()
      expect(classOf(wrapper)).toContain('cwa:before:h-[3px]')
      expect(classOf(wrapper)).not.toContain('cwa:before:h-0.5')
    })

    test('uses the yellow accent for a dynamic page', () => {
      mockCwa({ resources: buildResources({ isDynamicPage: { value: true } }) })
      const wrapper = mountHeader()
      expect(classOf(wrapper)).toContain('cwa:before:bg-type-dynamic')
    })

    test('uses green for a data page that has a route', () => {
      mockCwa({
        resources: buildResources({
          isDataPage: { value: true },
          pageData: { value: { data: { title: 'x', route: '/_/routes/uuid' } } },
        }),
      })
      const wrapper = mountHeader()
      expect(classOf(wrapper)).toContain('cwa:before:bg-success')
    })

    test('uses orange for a data page with no route', () => {
      mockCwa({
        resources: buildResources({
          isDataPage: { value: true },
          pageData: { value: { data: { title: 'x', route: null } } },
        }),
      })
      const wrapper = mountHeader()
      expect(classOf(wrapper)).toContain('cwa:before:bg-warning')
    })

    test('uses the stone accent on an admin page', () => {
      mockRouteMeta.cwa = { admin: true }
      mockCwa()
      const wrapper = mountHeader()
      expect(classOf(wrapper)).toContain('cwa:before:bg-stone-400')
    })

    test('uses the blue accent on a normal page', () => {
      mockCwa()
      const wrapper = mountHeader()
      expect(classOf(wrapper)).toContain('cwa:before:bg-type-static')
    })
  })

  describe('editPageResourceType passed to the modal', () => {
    test('is "Page" for a normal page', async () => {
      mockCwa({ admin: buildAdmin({ isEditing: false }) })
      const wrapper = mountHeader()
      await wrapper.get('[data-testid="page-settings"]').trigger('click')
      expect(wrapper.findComponent({ name: 'PageResourceAdminModal' }).props('resourceType')).toBe('Page')
    })

    test('is the page-data @type for a data page', async () => {
      mockCwa({
        admin: buildAdmin({ isEditing: false }),
        resources: buildResources({
          isDataPage: { value: true },
          pageData: { value: { data: { 'title': 'News', '@type': 'NewsData', 'route': null } } },
        }),
      })
      const wrapper = mountHeader()
      await wrapper.get('[data-testid="page-settings"]').trigger('click')
      expect(wrapper.findComponent({ name: 'PageResourceAdminModal' }).props('resourceType')).toBe('NewsData')
    })
  })

  describe('modal close / reload handlers', () => {
    test('@close closes the page settings dialog', async () => {
      mockCwa({ admin: buildAdmin({ isEditing: false }) })
      const wrapper = mountHeader()
      await wrapper.get('[data-testid="page-settings"]').trigger('click')
      expect(wrapper.findComponent({ name: 'PageResourceAdminModal' }).exists()).toBe(true)
      await wrapper.findComponent({ name: 'PageResourceAdminModal' }).vm.$emit('close')
      expect(wrapper.findComponent({ name: 'PageResourceAdminModal' }).exists()).toBe(false)
    })

    test('@reload navigates to the admin pages view', async () => {
      mockCwa({ admin: buildAdmin({ isEditing: false }) })
      const wrapper = mountHeader()
      await wrapper.get('[data-testid="page-settings"]').trigger('click')
      await wrapper.findComponent({ name: 'PageResourceAdminModal' }).vm.$emit('reload')
      expect(replaceMock).toHaveBeenCalledWith('/_cwa/pages')
    })

    test('@reload does not navigate once the modal has already taken us to an admin page', async () => {
      mockCwa({ admin: buildAdmin({ isEditing: false }) })
      const wrapper = mountHeader()
      await wrapper.get('[data-testid="page-settings"]').trigger('click')
      mockRouteMeta.cwa = { admin: true }
      await wrapper.findComponent({ name: 'PageResourceAdminModal' }).vm.$emit('reload')
      expect(replaceMock).not.toHaveBeenCalled()
    })
  })

  describe('clone mode', () => {
    const SOURCE_IRI = '/component/html_contents/source-uuid'

    test('shows the Cloning bar with the source name and Cancel while cloning, Cancel named for where focus goes as the mode starts (#656)', async () => {
      const { cwa } = mockCwa({ admin: buildAdmin({ isEditing: true }) })
      const wrapper = mountHeader()
      expect(wrapper.find('[data-testid="clone-mode-bar"]').exists()).toBe(false)
      useCloneMode(cwa).start(SOURCE_IRI, 'Hero text')
      await flushPromises()
      const bar = wrapper.find('[data-testid="clone-mode-bar"]')
      expect(bar.exists()).toBe(true)
      expect(bar.text()).toContain('Cloning: Hero text')
      expect(bar.find('button').text()).toBe('Cancel')
      expect(bar.find('[data-testid="clone-mode-cancel"]').element).toBe(bar.find('button').element)
    })

    test.each([
      ['a clone', undefined, 'Cloning: Body Text — “Shared source component”'],
      ['a move', { positionIri: '/_/component_positions/p1', fromLayout: false, from: { componentPosition: '/_/component_positions/p1' } }, 'Moving: Body Text — “Shared source component”'],
    ] as const)('in %s the bar names the content as well as its type', async (_label, move, expected) => {
      const { cwa } = mockCwa({ admin: buildAdmin({ isEditing: true }) })
      useCloneMode(cwa).start(SOURCE_IRI, 'Body Text', move, { excerpt: 'Shared source component' })
      const wrapper = mountHeader()
      await flushPromises()
      expect(wrapper.find('[data-testid="clone-mode-source"]').text()).toBe(expected)
    })

    test('with no excerpt, as for an image, the bar names only the type', async () => {
      const { cwa } = mockCwa({ admin: buildAdmin({ isEditing: true }) })
      useCloneMode(cwa).start(SOURCE_IRI, 'Image')
      const wrapper = mountHeader()
      await flushPromises()
      expect(wrapper.find('[data-testid="clone-mode-source"]').text()).toBe('Cloning: Image')
    })

    test('a move says Moving in the bar', async () => {
      const { cwa } = mockCwa({ admin: buildAdmin({ isEditing: true }) })
      useCloneMode(cwa).start(SOURCE_IRI, 'Hero text', { positionIri: '/_/component_positions/p1', fromLayout: false, from: { componentPosition: '/_/component_positions/p1' } })
      const wrapper = mountHeader()
      await flushPromises()
      expect(wrapper.find('[data-testid="clone-mode-bar"]').text()).toContain('Moving: Hero text')
      expect(wrapper.find('[data-testid="clone-mode-bar"]').text()).not.toContain('Cloning')
    })

    test('the Cloning bar sits in the header row, never over the layout below the header', async () => {
      const { cwa } = mockCwa({ admin: buildAdmin({ isEditing: true }) })
      useCloneMode(cwa).start(SOURCE_IRI, 'Hero text')
      const wrapper = mountHeader()
      await flushPromises()
      const refs = wrapper.vm.$refs as Record<string, HTMLElement>
      const bar = refs.header.querySelector('[data-testid="clone-mode-bar"]')!
      expect(bar.className).not.toContain('cwa:top-full')
      expect(bar.className).not.toContain('cwa:absolute')
      expect(bar.parentElement!.parentElement).toBe(refs.header.firstElementChild)
    })

    test.each([
      ['an error page', () => {
        errorRef.value = { statusCode: 404 }
      }],
      ['an admin page', () => {
        mockRouteMeta.cwa = { admin: true }
      }],
    ])('on %s, reached by Visit, the Cloning bar and its Cancel still show while clone mode is on', async (_label, arrive) => {
      arrive()
      const { cwa } = mockCwa({ admin: buildAdmin({ isEditing: true }) })
      useCloneMode(cwa).start(SOURCE_IRI, 'Hero text')
      const wrapper = mountHeader()
      await flushPromises()
      const bar = wrapper.find('[data-testid="clone-mode-bar"]')
      expect(bar.exists()).toBe(true)
      await bar.find('button').trigger('click')
      expect(useCloneMode(cwa).source.value).toBeUndefined()
    })

    test('the Cloning bar\'s help is one short line, as a click anywhere opens the placement menu and a link\'s Visit is in it', async () => {
      const { cwa } = mockCwa({ admin: buildAdmin({ isEditing: true }) })
      useCloneMode(cwa).start(SOURCE_IRI, 'Hero text')
      const wrapper = mountHeader()
      await flushPromises()
      expect(wrapper.find('[data-testid="clone-mode-hint"]').text()).toBe('Click where it should go')
    })

    test('mounts the clone highlight only while cloning or flashing what was placed', async () => {
      const { cwa } = mockCwa({ admin: buildAdmin({ isEditing: true }) })
      const wrapper = mountHeader()
      expect(wrapper.findComponent({ name: 'CloneHighlight' }).exists()).toBe(false)
      useCloneMode(cwa).start(SOURCE_IRI, 'Hero text')
      await flushPromises()
      expect(wrapper.findComponent({ name: 'CloneHighlight' }).exists()).toBe(true)
      useCloneMode(cwa).end()
      useCloneMode(cwa).showPlaced('/_/component_positions/new')
      await flushPromises()
      expect(wrapper.findComponent({ name: 'CloneHighlight' }).exists()).toBe(true)
      useCloneMode(cwa).start(SOURCE_IRI, 'Hero text')
      useCloneMode(cwa).end()
      await flushPromises()
      expect(wrapper.findComponent({ name: 'CloneHighlight' }).exists()).toBe(false)
    })

    test('Cancel in the Cloning bar ends clone mode', async () => {
      const { cwa } = mockCwa({ admin: buildAdmin({ isEditing: true }) })
      useCloneMode(cwa).start(SOURCE_IRI, 'Hero text')
      const wrapper = mountHeader()
      await wrapper.find('[data-testid="clone-mode-bar"] button').trigger('click')
      expect(useCloneMode(cwa).source.value).toBeUndefined()
      expect(wrapper.find('[data-testid="clone-mode-bar"]').exists()).toBe(false)
    })

    test('clone mode shows no Enable Navigation toggle', async () => {
      const { cwa } = mockCwa({ admin: buildAdmin({ isEditing: true }) })
      useCloneMode(cwa).start(SOURCE_IRI, 'Hero text')
      const wrapper = mountHeader()
      await flushPromises()
      expect(wrapper.text()).not.toContain('Enable Navigation')
      expect(wrapper.findComponent({ name: 'CwaUiToggle' }).exists()).toBe(false)
    })
  })

  describe('always-present children', () => {
    test('renders RequestErrors, OutdatedContentNotice and ResourceLoadingIndicator', () => {
      mockCwa()
      const wrapper = mountHeader()
      expect(wrapper.findComponent({ name: 'RequestErrors' }).exists()).toBe(true)
      expect(wrapper.findComponent({ name: 'OutdatedContentNotice' }).exists()).toBe(true)
      expect(wrapper.findComponent({ name: 'ResourceLoadingIndicator' }).exists()).toBe(true)
    })

    test.each([
      { name: 'on a page outside edit mode', admin: false, isEditing: false },
      { name: 'on a page in edit mode', admin: false, isEditing: true },
      { name: 'on an admin page', admin: true, isEditing: false },
    ])('shows who else is here $name (#429)', async ({ admin, isEditing }) => {
      mockRouteMeta.cwa = { admin }
      mockCwa({ admin: buildAdmin({ isEditing }) })
      const wrapper = mountHeader()
      await flushPromises()

      expect(wrapper.find('.presence-indicator-stub').exists()).toBe(true)
    })

    test.each([
      { name: 'in edit mode', isEditing: true },
      { name: 'outside edit mode, where no bar shows the field', isEditing: false },
    ])('loads the toasts for saves that failed out of the bar\'s reach $name (#461)', async ({ isEditing }) => {
      mockCwa({ admin: buildAdmin({ isEditing }) })
      const wrapper = mountHeader()
      await flushPromises()

      expect(wrapper.find('.failed-save-toasts-stub').exists()).toBe(true)
    })
  })

  void computed
})

describe('the header for the narrow admin roles (bundle #611)', () => {
  afterEach(() => {
    mockRouteMeta.cwa = { fetch: true }
    errorRef.value = null
  })

  const adminLinks = (wrapper: ReturnType<typeof mountHeader>) => wrapper.findAll('[data-testid="header-centre"] a .cwa\\:sr-only').map(label => label.text())

  test('on an admin page a content admin who is not a user admin gets the content areas and no Users', async () => {
    mockRouteMeta.cwa = { admin: true }
    mockCwa({ roles: ['ROLE_CMS_ADMIN', 'ROLE_USER'] })
    const wrapper = mountHeader()
    await flushPromises()
    expect(adminLinks(wrapper)).toEqual(['Dashboard', 'Pages', 'Data', 'Routes', 'Layouts'])
  })

  test('on an admin page a user admin who cannot edit content gets Users alone', async () => {
    mockRouteMeta.cwa = { admin: true }
    mockCwa({ roles: ['ROLE_USER_ADMIN', 'ROLE_USER'] })
    const wrapper = mountHeader()
    await flushPromises()
    expect(adminLinks(wrapper)).toEqual(['Dashboard', 'Users'])
  })

  test('on a page of the site a user admin who cannot edit content gets no Edit and no page settings', () => {
    mockCwa({ roles: ['ROLE_USER_ADMIN', 'ROLE_USER'] })
    const wrapper = mountHeader()
    expect(wrapper.findAll('button').map(button => button.text())).not.toContain('Edit')
    expect(wrapper.find('[data-testid="page-settings"]').exists()).toBe(false)
    expect(wrapper.find('.menu-stub').exists()).toBe(true)
  })

  test('on a page of the site a content admin gets Edit', () => {
    mockCwa({ roles: ['ROLE_CMS_ADMIN', 'ROLE_USER'] })
    expect(mountHeader().findAll('button').map(button => button.text())).toContain('Edit')
  })
})

describe('Header on a short screen (#659)', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(72)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    vi.restoreAllMocks()
  })

  function screen(short: boolean) {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: short && query === SHORT_SCREEN_QUERY, media: query, addEventListener() {}, removeEventListener() {} })))
  }

  function editing(showManager: boolean) {
    return mockCwa({ admin: buildAdmin({ isEditing: true, resourceStackManager: { showManager: { value: showManager } } }) })
  }

  const tab = (wrapper: ReturnType<typeof mountHeader>) => wrapper.find('[data-testid="header-tab"]')
  const spacerHeight = (wrapper: ReturnType<typeof mountHeader>) => (wrapper.vm.$refs.spacer as HTMLElement).style.height

  test('while the bar is open the header tucks away to a tab at the top, out of reach of the keyboard, and gives the page its height back', async () => {
    screen(true)
    const { cwa } = editing(true)
    const wrapper = mountHeader({ attachTo: document.body })
    await flushPromises()

    const button = tab(wrapper)
    const header = wrapper.get('[data-testid="header-bar"]')
    expect(button.element.tagName).toBe('BUTTON')
    expect(button.attributes('aria-label')).toBe('Admin header')
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(wrapper.get(`[id="${button.attributes('aria-controls')}"]`).attributes('inert')).toBeDefined()
    expect(header.classes()).toContain('cwa:-translate-y-full')
    expect(spacerHeight(wrapper)).toBe('0px')
    expect(useOneBar(cwa).managerTucked.value).toBe(false)
    expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
    wrapper.unmount()
  })

  test('tapping the tab brings the header back and tucks the bar; tapping it again gives the bar back', async () => {
    screen(true)
    const { cwa } = editing(true)
    const wrapper = mountHeader({ attachTo: document.body })
    await flushPromises()

    await tab(wrapper).trigger('click')
    expect(tab(wrapper).attributes('aria-expanded')).toBe('true')
    expect(wrapper.get(`[id="${tab(wrapper).attributes('aria-controls')}"]`).attributes('inert')).toBeUndefined()
    expect(wrapper.get('[data-testid="header-bar"]').classes()).not.toContain('cwa:-translate-y-full')
    expect(spacerHeight(wrapper)).toBe('72px')
    expect(useOneBar(cwa).managerTucked.value).toBe(true)

    await tab(wrapper).trigger('click')
    expect(tab(wrapper).attributes('aria-expanded')).toBe('false')
    expect(useOneBar(cwa).managerTucked.value).toBe(false)
    wrapper.unmount()
  })

  test('the tab draws a focus ring, and the header slides only when motion is welcome', async () => {
    screen(true)
    editing(true)
    const wrapper = mountHeader()
    await flushPromises()

    expect(drawsFocusRing(tab(wrapper).classes())).toBe(true)
    expect(wrapper.get('[data-testid="header-bar"]').classes()).toEqual(expect.arrayContaining(['cwa:transition-[translate]', 'cwa:motion-reduce:transition-none']))
  })

  test('nothing changes at a normal height, or on a short screen with the bar closed', async () => {
    for (const [short, open] of [[false, true], [true, false]] as const) {
      screen(short)
      editing(open)
      const wrapper = mountHeader()
      await flushPromises()

      expect(tab(wrapper).exists()).toBe(false)
      expect(wrapper.find('[inert]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="header-bar"]').classes()).not.toContain('cwa:-translate-y-full')
      expect(spacerHeight(wrapper)).toBe('72px')
      wrapper.unmount()
    }
  })
})

describe('Header on a phone while the manager bar is open', () => {
  let scrollY = 0

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(72)
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === SHEET_QUERY, media: query, addEventListener() {}, removeEventListener() {} })))
    scrollY = 0
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
    vi.spyOn(window, 'scrollBy').mockImplementation(((_x: number, y: number) => {
      scrollY = Math.max(0, scrollY + y)
    }) as typeof window.scrollBy)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    vi.restoreAllMocks()
  })

  function open(initially: boolean) {
    const mocked = mockCwa({ admin: buildAdmin({ isEditing: true, resourceStackManager: { showManager: { value: initially } } }) })
    return { ...mocked, showManager: mocked.adm.resourceStackManager.showManager as { value: boolean } }
  }

  const spacerHeight = (wrapper: ReturnType<typeof mountHeader>) => (wrapper.vm.$refs.spacer as HTMLElement).style.height

  function laidOut(wrapper: ReturnType<typeof mountHeader>, anchoring: boolean) {
    const spacer = wrapper.vm.$refs.spacer as HTMLElement
    let height = parseFloat(spacer.style.height) || 0
    vi.spyOn(spacer, 'getBoundingClientRect').mockImplementation(() => {
      const now = parseFloat(spacer.style.height) || 0
      if (anchoring && now !== height) {
        scrollY = Math.max(0, scrollY + now - height)
      }
      height = now
      return { top: -scrollY, bottom: now - scrollY, left: 0, right: 390, width: 390, height: now, x: 0, y: -scrollY, toJSON: () => ({}) } as DOMRect
    })
    return () => spacer.getBoundingClientRect().bottom
  }

  test.each([
    ['a browser that holds the page itself as the header\'s space goes (Safari)', true],
    ['a browser that does not', false],
  ])('in %s, the page stays exactly where it is on screen each time a component is selected and the bar closed again, so it never drifts', async (_, anchoring) => {
    const { showManager } = open(false)
    const wrapper = mountHeader({ attachTo: document.body })
    await flushPromises()
    scrollY = 500
    const pageTop = laidOut(wrapper, anchoring)
    const before = pageTop()

    for (let time = 0; time < 3; time++) {
      showManager.value = true
      await flushPromises()
      expect(pageTop()).toBe(before)
      showManager.value = false
      await flushPromises()
      expect(pageTop()).toBe(before)
    }
    expect(scrollY).toBe(500)
    wrapper.unmount()
  })

  test.each([
    ['a browser that holds the page itself as the header\'s space goes (Safari)', true],
    ['a browser that does not', false],
  ])('at the top of a page in %s, the page moves up with the header and back down to the same place with it', async (_, anchoring) => {
    const { showManager } = open(false)
    const wrapper = mountHeader({ attachTo: document.body })
    await flushPromises()
    scrollY = 30
    const pageTop = laidOut(wrapper, anchoring)

    showManager.value = true
    await flushPromises()
    expect(pageTop()).toBe(0)

    showManager.value = false
    await flushPromises()
    expect(pageTop()).toBe(42)
    expect(scrollY).toBe(30)
    wrapper.unmount()
  })

  test('the header slides away with no tab, out of reach, giving up its space, and comes back the same way', async () => {
    const { showManager } = open(false)
    const wrapper = mountHeader({ attachTo: document.body })
    await flushPromises()

    showManager.value = true
    await flushPromises()
    const header = wrapper.get('[data-testid="header-bar"]')
    expect(header.classes()).toContain('cwa:-translate-y-full')
    expect(wrapper.find('[data-testid="header-tab"]').exists()).toBe(false)
    expect(header.find('[inert]').exists()).toBe(true)
    expect(spacerHeight(wrapper)).toBe('0px')

    showManager.value = false
    await flushPromises()
    expect(header.classes()).not.toContain('cwa:-translate-y-full')
    expect(spacerHeight(wrapper)).toBe('72px')
    wrapper.unmount()
  })
})

describe('Header keeps focus clear of itself (#657)', () => {
  const html = () => document.documentElement.style

  beforeEach(() => {
    html().removeProperty('scroll-padding-top')
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.dataset.testid === 'header-tab' ? 24 : 72
    })
  })

  afterEach(() => {
    html().removeProperty('scroll-padding-top')
    mockRouteMeta.cwa = { fetch: true }
    vi.unstubAllGlobals()
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    vi.restoreAllMocks()
  })

  function screen(short: boolean) {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: short && query === SHORT_SCREEN_QUERY, media: query, addEventListener() {}, removeEventListener() {} })))
  }

  test('on a site page the browser scrolls a focused element clear of the header, and is left as it was once the header goes (sign-out unmounts it)', async () => {
    screen(false)
    mockCwa()
    const wrapper = mountHeader()
    await flushPromises()

    expect(html().scrollPaddingTop).toBe('72px')

    wrapper.unmount()
    expect(html().scrollPaddingTop).toBe('')
  })

  test('on an admin page the padding comes from the header too', async () => {
    screen(false)
    mockRouteMeta.cwa = { admin: true }
    mockCwa()
    const wrapper = mountHeader()
    await flushPromises()

    expect(html().scrollPaddingTop).toBe('72px')
    wrapper.unmount()
  })

  test('while the header is tucked on a short screen, only its tab covers the page, so only the tab\'s height is kept clear', async () => {
    screen(true)
    const { cwa } = mockCwa({ admin: buildAdmin({ isEditing: true, resourceStackManager: { showManager: { value: true } } }) })
    const wrapper = mountHeader()
    await flushPromises()

    expect(html().scrollPaddingTop).toBe('24px')

    useOneBar(cwa).show('header')
    await flushPromises()
    expect(html().scrollPaddingTop).toBe('72px')

    useOneBar(cwa).show('manager')
    await flushPromises()
    expect(html().scrollPaddingTop).toBe('24px')
    wrapper.unmount()
  })

  test('gives back the app\'s own scroll padding on <html> once the header goes', async () => {
    screen(false)
    html().setProperty('scroll-padding-top', '5rem')
    mockCwa()
    const wrapper = mountHeader()
    await flushPromises()

    expect(html().scrollPaddingTop).toBe('72px')
    wrapper.unmount()
    expect(html().scrollPaddingTop).toBe('5rem')
  })
})
