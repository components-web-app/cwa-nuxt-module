// @vitest-environment happy-dom
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { computed, createCommentVNode, defineAsyncComponent, h, inject, onBeforeUnmount, onMounted, reactive, ref, nextTick } from 'vue'
import type { VNode } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { CwaUserRoles } from '#cwa/storage/stores/auth/state'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'
import type Cwa from '#cwa/cwa'
import { announceKey } from '#cwa/templates/components/core/ui/field-keys'
import { barActionKey } from '#cwa/admin/editing/action-focus'
import { ErrorType } from '#cwa/storage/stores/error/state'
import { consola } from 'consola'
import CwaUiManagerTab from '#cwa/templates/components/ui/ManagerTab.vue'
import Group from './_tabs/group/Group.vue'
import { SHORT_SCREEN_QUERY, useOneBar } from '#cwa/admin/editing/one-bar'
import { axe } from '../../../../../../../test/utils/axe'
import { drag, onPhone, stubVisualViewport } from '../../../../../../../test/utils/sheet-media'
import { fakeSetFieldState } from '../../../../../../../test/utils/fake-field-states'
import { CwaServices } from '#cwa/cwa-services'

vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/ClonePlacementMenu.vue', () => ({
  __esModule: true,
  default: {
    name: 'ClonePlacementMenu',
    props: ['stack', 'type', 'point', 'link'],
    template: '<div class="clone-placement-menu-stub" />',
  },
}))

vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/LinkMenu.vue', () => ({
  __esModule: true,
  default: {
    name: 'LinkMenu',
    props: ['stack', 'type', 'point', 'link', 'edit'],
    template: '<div class="link-menu-stub" />',
  },
}))

vi.mock('#cwa/admin/editing/edit-on-click', async importOriginal => ({
  ...await importOriginal<typeof import('#cwa/admin/editing/edit-on-click')>(),
  replayEditClick: vi.fn(async () => {}),
}))

enableAutoUnmount(afterEach)

const selectOriginal = vi.hoisted(() => ({ fn: (() => {}) as (index: number) => void }))

const resolverState = vi.hoisted(() => ({
  allMeta: null as any,
  ops: null as any,
}))

vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/data-resolver', () => ({
  useDataResolver: vi.fn((allMeta: any, ops: any) => {
    resolverState.allMeta = allMeta
    resolverState.ops = ops
  }),
}))

vi.mock('#cwa/composables/internal/transitions', () => ({
  useTransitions: () => ({ slideUp: { enterFromClass: 'slide-up-from' } }),
}))

const confirmState = vi.hoisted(() => ({ reveal: vi.fn(async () => ({ isCanceled: false })) }))

vi.mock('#cwa/admin/dialogs/confirm-dialog', () => ({
  createConfirmDialog: vi.fn(async () => ({ reveal: confirmState.reveal })),
}))

vi.mock('#cwa/templates/components/core/ui/Confirm.vue', () => ({ default: {} }))

vi.mock('#app/nuxt', async importOriginal => ({
  ...await importOriginal<typeof import('#app/nuxt')>(),
  useNuxtApp: () => ({ vueApp: {} }),
}))

const cwaState = vi.hoisted(() => ({ cwa: null as any }))
const ctaState: { render: () => VNode } = { render: () => h('div', { class: 'cta-stub' }) }

const { useCwa } = vi.hoisted(() => ({
  useCwa: vi.fn(() => cwaState.cwa),
}))

mockNuxtImport('useCwa', () => useCwa)
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => cwaState.cwa }))

function makeStackManager(overrides: Record<string, any> = {}) {
  return {
    currentStackItem: ref<any>(null),
    showManager: ref(false),
    isContextPopulating: ref(true),
    isPopulating: ref(false),
    completeStack: vi.fn(),
    selectStackIndex: vi.fn(),
    restorePreviousStack: vi.fn(),
    switchScope: vi.fn(async () => true),
    resetStack: vi.fn(),
    isEditingLayout: ref(false),
    resourceStack: ref<{ iri: string }[]>([]),
    contextStack: ref<{ iri: string, displayName?: string }[]>([{ iri: '/component/1', displayName: 'Rich text' }, { iri: '/_/pages/home' }]),
    currentIri: ref<string | undefined>('/component/1'),
    resetTabs: vi.fn(),
    getState: vi.fn(),
    setState: vi.fn(),
    getClosestStackItemByType: vi.fn(),
    ...overrides,
  }
}

function makeCwa(opts: {
  isEditing?: boolean
  navigationDisabled?: boolean
  hasRole?: boolean
  canEdit?: boolean
  stackManager?: ReturnType<typeof makeStackManager>
} = {}) {
  const stackManager = opts.stackManager ?? makeStackManager()
  return {
    services: new CwaServices(),
    navigationDisabled: opts.navigationDisabled ?? opts.isEditing ?? false,
    admin: {
      isEditing: opts.isEditing ?? false,
      resourceStackManager: stackManager,
      emitRedraw: vi.fn(),
      emptyStack: vi.fn(() => {
        stackManager.showManager.value = false
      }),
    },
    auth: {
      user: { '@id': '/_/users/admin' },
      hasRole: vi.fn((role: string) => (opts.hasRole ?? false) && role === CwaUserRoles.CMS_ADMIN),
      isAdmin: computed(() => opts.hasRole ?? false),
      canEdit: computed(() => opts.hasRole ?? opts.canEdit ?? false),
    },
    resources: {
      displayPageIri: { value: undefined },
      isIriPublishableEquivalent: vi.fn(() => false),
      getResource: vi.fn(() => ({ value: undefined })),
    },
  }
}

function pressOn(target: Element) {
  const root = target.getRootNode() as Element
  document.body.append(root)
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  root.remove()
}

async function mountManager(attachTo?: HTMLElement, stubs: Record<string, unknown> = {}) {
  const { default: ResourceManager } = await import('./ResourceManager.vue')
  return mount(ResourceManager, {
    attachTo,
    global: {
      stubs: {
        ResourceLoadingIndicator: { template: '<div class="rli-stub" />' },
        ManagerTabs: {
          name: 'ManagerTabs',
          props: ['tabs', 'idPrefix', 'label'],
          methods: { resetTabs() {}, selectOriginal: (index: number) => selectOriginal.fn(index), fieldsInOrder() {
            return (this as unknown as { tabs: { fields?: string[] }[] }).tabs.flatMap(tab => tab.fields ?? [])
          } },
          template: '<div class="manager-tabs-stub" @click="$emit(\'click\', 1)"><button v-for="(tab, index) of tabs" :id="`${idPrefix}-tab-${index}`" type="button">{{ tab?.name }}</button></div>',
        },
        ResourceManagerContextMenu: {
          name: 'ResourceManagerContextMenu',
          props: ['modelValue', 'point'],
          template: '<div class="context-menu-stub" />',
        },
        ResourceManagerCtaButton: { render: () => ctaState.render() },
        BarSummary: { name: 'BarSummary', emits: ['show'], template: '<button type="button" class="bar-summary-stub" data-testid="bar-summary">Saved</button>' },
        ComponentUsageBadge: { template: '<span class="usage-badge-stub" />' },
        SharedInstancesHighlight: { template: '<div class="shared-instances-stub" />' },
        PeerOutlines: { template: '<div class="peer-outlines-stub" />' },
        DraftMarkers: { template: '<div class="draft-markers-stub" />' },
        HoverOutline: { template: '<div class="hover-outline-stub" />' },
        AddComponentDialog: { template: '<div class="add-dialog-stub" />' },
        Transition: false,
        ...stubs,
      },
    },
  })
}

describe('ResourceManager', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resolverState.allMeta = null
    resolverState.ops = null
  })

  afterEach(() => {
    cwaState.cwa && useCloneMode(cwaState.cwa as Cwa).end()
  })

  describe('showSpacer / showManager rendering', () => {
    test('does not render the manager or spacer when showManager is false', async () => {
      cwaState.cwa = makeCwa({ stackManager: makeStackManager({ showManager: ref(false) }) })
      const wrapper = await mountManager()
      expect(wrapper.find('#cwa-manager-spacer').exists()).toBe(false)
    })

    test('renders the spacer when showManager is true and there is a current stack item', async () => {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1' }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      expect(wrapper.find('#cwa-manager-spacer').exists()).toBe(true)
    })

    test('renders the spacer whenever showManager is true (currentStackItem ref is always truthy)', async () => {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref(null),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      expect(wrapper.find('#cwa-manager-spacer').exists()).toBe(true)
    })

    test('the saving line above the bar sits on the notifications layer, above the page overlay and outlines, as the header\'s does', async () => {
      const stackManager = makeStackManager({ showManager: ref(true), currentStackItem: ref({ iri: '/component/1' }) })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      resolverState.allMeta.value = [{ name: 'Tab' }]
      await nextTick()
      const line = wrapper.get('.rli-stub')
      expect(line.classes()).toContain('cwa:z-notifications')
      expect(line.classes()).toContain('cwa:bottom-full')
    })
  })

  describe('manager tabs holder', () => {
    test('renders ManagerTabs and the selected tab when allTabsMeta is populated', async () => {
      const selectedTab = { name: 'SelectedTab', render: () => null }
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [selectedTab] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()

      resolverState.allMeta.value = [{ component: 'Tab1' }]
      await nextTick()

      expect(wrapper.findComponent({ name: 'ManagerTabs' }).exists()).toBe(true)
      expect(wrapper.findComponent({ name: 'ManagerTabs' }).props('tabs')).toHaveLength(1)
    })

    test('shows the usage badge directly to the left of the CTA, in the same row', async () => {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()

      resolverState.allMeta.value = [{ component: 'Tab1' }]
      await nextTick()

      const badge = wrapper.find('.usage-badge-stub')
      expect(badge.exists()).toBe(true)
      expect(badge.element.nextElementSibling?.classList.contains('cta-stub')).toBe(true)
    })

    test.each([
      ['a component', '/component/1', false, true],
      ['a position', '/_/component_positions/1', false, false],
      ['a component while cloning', '/component/1', true, false],
    ])('outlines the other copies of the selection only for %s outside clone mode', async (_label, iri, cloning, shown) => {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri, managerTabs: [] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      cloning && useCloneMode(cwaState.cwa).start('/component/source')
      const wrapper = await mountManager()
      await flushPromises()

      expect(wrapper.find('.shared-instances-stub').exists()).toBe(shown)
      cloning && useCloneMode(cwaState.cwa).end()
    })

    test.each([
      ['editing', true, false, true],
      ['not editing', false, false, false],
      ['cloning', true, true, false],
    ])('outlines what other admins have selected only while %s (#429)', async (_label, isEditing, cloning, shown) => {
      cwaState.cwa = makeCwa({ isEditing })
      cloning && useCloneMode(cwaState.cwa).start('/component/source')
      const wrapper = await mountManager()
      await flushPromises()

      expect(wrapper.find('.peer-outlines-stub').exists()).toBe(shown)
      cloning && useCloneMode(cwaState.cwa).end()
    })

    test.each([
      ['editing', true, false, true],
      ['not editing', false, false, false],
      ['cloning', true, true, false],
    ])('marks drafts only while editing, never while cloning: %s (#531)', async (_label, isEditing, cloning, shown) => {
      cwaState.cwa = makeCwa({ isEditing })
      cloning && useCloneMode(cwaState.cwa).start('/component/source')
      const wrapper = await mountManager()
      await flushPromises()

      expect(wrapper.find('.draft-markers-stub').exists()).toBe(shown)
      cloning && useCloneMode(cwaState.cwa).end()
    })

    test.each([
      ['editing', true, false, true],
      ['not editing', false, false, false],
      ['cloning', true, true, true],
    ])('outlines the component under the pointer only while %s', async (_label, isEditing, cloning, shown) => {
      cwaState.cwa = makeCwa({ isEditing })
      cloning && useCloneMode(cwaState.cwa).start('/component/source')
      const wrapper = await mountManager()
      await flushPromises()

      expect(wrapper.find('.hover-outline-stub').exists()).toBe(shown)
      cloning && useCloneMode(cwaState.cwa).end()
    })

    test('the pinned status sits in the tab row ahead of the usage badge and the CTA, and voices what a tab announces, so the region outlives the tab (#459)', async () => {
      const AnnouncingTab = {
        name: 'AnnouncingTab',
        setup() {
          const announce = inject(announceKey)!
          onMounted(() => announce('Set to 6, the highest position'))
          return () => h('div')
        },
      }
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [AnnouncingTab] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      resolverState.allMeta.value = [{ name: 'Tab' }]
      await nextTick()
      await new Promise(resolve => setTimeout(resolve, 150))

      const pin = wrapper.get('[data-testid="manager-pin"]')
      expect(pin.element.firstElementChild?.classList.contains('bar-summary-stub')).toBe(true)
      expect(pin.find('.usage-badge-stub').exists()).toBe(true)
      const region = wrapper.get('[data-testid="bar-live-region"]')
      expect(region.attributes('aria-live')).toBe('polite')
      expect(region.text()).toBe('Set to 6, the highest position')
    })

    test('the bar\'s live region stays in the page while the bar is hidden, so what an action that empties the selection announces is still heard (#656)', async () => {
      const AnnouncingTab = {
        name: 'AnnouncingTab',
        setup() {
          const announce = inject(announceKey)!
          onBeforeUnmount(() => announce('Published'))
          return () => h('div')
        },
      }
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [AnnouncingTab] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      resolverState.allMeta.value = [{ name: 'Tab' }]
      await nextTick()

      stackManager.showManager.value = false
      await nextTick()
      await new Promise(resolve => setTimeout(resolve, 150))

      expect(wrapper.find('[data-testid="manager-bar"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="bar-live-region"]').text()).toBe('Published')
    })

    describe('what replaces the bar\'s action (#656)', () => {
      afterEach(() => {
        ctaState.render = () => h('div', { class: 'cta-stub' })
      })

      async function barActionAfter(render: () => VNode) {
        ctaState.render = render
        let found: (() => HTMLElement | undefined) | undefined
        const ReadingTab = {
          name: 'ReadingTab',
          setup() {
            found = inject(barActionKey)
            return () => h('div')
          },
        }
        cwaState.cwa = makeCwa({ stackManager: makeStackManager({ showManager: ref(true), currentStackItem: ref({ iri: '/component/1', managerTabs: [ReadingTab] }) }) })
        await mountManager()
        resolverState.allMeta.value = [{ name: 'Tab' }]
        await nextTick()
        return found!()
      }

      test('is the CTA when it is one button', async () => {
        const action = await barActionAfter(() => h('button', { 'type': 'button', 'data-testid': 'component-menu' }, 'Publish now'))
        expect(action?.textContent).toBe('Publish now')
      })

      test('is the CTA\'s first enabled button when it is a split button whose main action has gone', async () => {
        const action = await barActionAfter(() => h('div', { 'data-testid': 'component-menu' }, [h('button', { type: 'button', disabled: true }, 'Busy'), h('button', { type: 'button' }, 'More actions')]))
        expect(action?.textContent).toBe('More actions')
      })

      test('is the bar status when there is no CTA left', async () => {
        const action = await barActionAfter(() => h('div', { class: 'cta-stub' }))
        expect(action?.classList.contains('bar-summary-stub')).toBe(true)
      })
    })

    test('the tab row is the control height every field shares plus the CTA inset and the bar\'s line, the hit size on touch, the row below takes the rest of the bar\'s height so it never changes, and the CTA group\'s and the tab group\'s one inset is 0 on touch and below 40rem (#459)', async () => {
      cwaState.cwa = makeCwa({ stackManager: makeStackManager({ showManager: ref(true), currentStackItem: ref({ iri: '/component/1', managerTabs: [] }) }) })
      const wrapper = await mountManager()
      resolverState.allMeta.value = [{ name: 'Tab' }]
      await nextTick()

      expect(wrapper.get('[data-testid="manager-bar"]').classes()).toContain('cwa:pointer-coarse:[--cwa-spacing-manager:7rem]')
      expect(wrapper.get('[data-testid="manager-bar"]').classes().filter(c => /manager-(tabs|row)/.test(c))).toEqual([])
      const holder = wrapper.get('[data-testid="manager-pin"]').element.parentElement!
      expect(holder.classList).toContain('cwa:[--cwa-spacing-manager-tabs:calc(var(--cwa-spacing-control)+2*var(--cwa-spacing-cta-inset)+1px)]')
      expect(holder.classList).toContain('cwa:pointer-coarse:[--cwa-spacing-manager-tabs:calc(var(--cwa-spacing-hit)+1px)]')
      expect(holder.classList).toContain('cwa:[--cwa-spacing-manager-row:calc(var(--cwa-spacing-manager)-var(--cwa-spacing-manager-tabs))]')
      expect(wrapper.get('[data-testid="manager-pin"]').classes()).toEqual(expect.arrayContaining([
        'cwa:pt-cta-inset',
        'cwa:pr-cta-inset',
        'cwa:gap-cta-inset',
      ]))
      const tabs = wrapper.get('.manager-tabs-stub').element
      expect(tabs.classList).toContain('cwa:box-border')
      expect(tabs.classList).toContain('cwa:pt-cta-inset')
      expect(tabs.classList).toContain('cwa:pb-[calc(var(--cwa-spacing-cta-inset)+1px)]')
      expect(tabs.parentElement!.classList).not.toContain('cwa:pt-cta-inset')
      const row = wrapper.get('[data-testid="manager-pin"]').element.parentElement!
      expect(row.contains(tabs)).toBe(true)
      expect(row.classList).toContain('cwa:pointer-coarse:[--cwa-spacing-cta-inset:0px]')
      expect(row.classList).toContain('cwa:@max-[40rem]:[--cwa-spacing-cta-inset:0px]')
    })

    test('showing a field from the status selects the tab that holds it and focuses its control (#459)', async () => {
      const calls: number[] = []
      selectOriginal.fn = index => calls.push(index)
      const FieldTab = { name: 'FieldTab', render: () => h('div', { 'data-cwa-field': 'title' }, [h('input', { 'data-testid': 'title-input' })]) }
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [FieldTab, FieldTab] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager(document.body)
      resolverState.allMeta.value = [{ name: 'Publish', fields: [] }, { name: 'Content', fields: ['title'] }]
      await nextTick()

      wrapper.findComponent({ name: 'BarSummary' }).vm.$emit('show', 'title')
      await flushPromises()

      expect(calls).toEqual([1])
      expect(document.activeElement).toBe(wrapper.get('[data-testid="title-input"]').element)
      wrapper.unmount()
    })

    test('a disabled Publish going to a field selects the tab that holds it and focuses its control, as the status does', async () => {
      const { focusFirstField } = await import('#cwa/admin/saving/write-violations')
      const calls: number[] = []
      selectOriginal.fn = index => calls.push(index)
      const FieldTab = { name: 'FieldTab', render: () => h('div', { 'data-cwa-field': 'rawPath' }, [h('input', { 'data-testid': 'url-input' })]) }
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [FieldTab, FieldTab] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager(document.body)
      resolverState.allMeta.value = [{ name: 'Publish', fields: [] }, { name: 'Link', fields: ['rawPath'] }]
      await nextTick()

      focusFirstField(cwaState.cwa, ['rawPath'])
      await flushPromises()

      expect(calls).toEqual([1])
      expect(document.activeElement).toBe(wrapper.get('[data-testid="url-input"]').element)
      wrapper.unmount()
    })

    test('a refused write of the selected resource has its violations put on its tab fields, and the tab holding the first is shown without moving focus (#461)', async () => {
      const { unclaimedViolations } = await import('#cwa/admin/saving/write-violations')
      const calls: number[] = []
      selectOriginal.fn = index => calls.push(index)
      const FieldTab = { name: 'FieldTab', render: () => h('div') }
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [FieldTab, FieldTab] }),
      })
      const cwa = makeCwa({ stackManager })
      const selected = reactive({ data: { '@id': '/component/1' } })
      cwaState.cwa = { ...cwa, resourcesManager: { onWriteSaved: () => () => undefined, setFieldState: fakeSetFieldState(() => selected) }, resources: { ...cwa.resources, getResource: () => ({ value: selected }), findAllPublishableIris: (iri: string) => [iri] } }
      const wrapper = await mountManager(document.body)
      resolverState.allMeta.value = [{ name: 'Publish', fields: [] }, { name: 'Upload', fields: ['file'] }]
      await nextTick()
      const outside = document.createElement('button')
      document.body.append(outside)
      outside.focus()

      const left = unclaimedViolations(cwaState.cwa, {
        type: ErrorType.VALIDATION,
        statusCode: 422,
        detail: '',
        violations: [{ property: 'file', message: 'Upload a file.' }, { property: 'credit', message: 'Too long.' }],
        timestamp: 1,
        event: { endpoint: '/component/1', data: { publishedAt: 'now' } },
      })

      expect(left).toEqual([{ property: 'credit', message: 'Too long.' }])
      expect(calls).toEqual([1])
      await vi.waitFor(() => expect(selected).toHaveProperty('fieldStates.file.status', 'error'))
      expect(document.activeElement).toBe(outside)
      wrapper.unmount()
      outside.remove()
      expect(unclaimedViolations(cwaState.cwa, {
        type: ErrorType.VALIDATION,
        statusCode: 422,
        detail: '',
        violations: [{ property: 'file', message: 'Upload a file.' }],
        timestamp: 2,
        event: { endpoint: '/component/1', data: { publishedAt: 'now' } },
      })).toHaveLength(1)
    })

    test('the shown tab is a tabpanel labelled by the selected tab, and the tablist is named for the selection (#461)', async () => {
      const FieldTab = { name: 'FieldTab', render: () => h('div') }
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', displayName: 'Body Text', managerTabs: [FieldTab, FieldTab] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      resolverState.allMeta.value = [{ name: 'Publish', fields: [] }, { name: 'Content', fields: [] }]
      await nextTick()

      const tabs = wrapper.findComponent({ name: 'ManagerTabs' })
      const prefix = tabs.props('idPrefix') as string
      expect(prefix).toBeTruthy()
      expect(tabs.props('label')).toBe('Body Text settings')
      const panel = wrapper.get('[data-testid="manager-tab-panel"]')
      expect(panel.attributes('role')).toBe('tabpanel')
      expect(panel.attributes('id')).toBe(`${prefix}-panel`)
      expect(panel.attributes('aria-labelledby')).toBe(`${prefix}-tab-0`)

      tabs.vm.$emit('click', 1)
      await nextTick()
      expect(panel.attributes('aria-labelledby')).toBe(`${prefix}-tab-1`)
      wrapper.unmount()
    })

    test('the bar is a region named for the selection, so a screen reader can jump to it from anywhere on the page (#658)', async () => {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', displayName: 'Body Text', managerTabs: [{ name: 'FieldTab', render: () => h('div') }] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager(document.body)
      resolverState.allMeta.value = [{ name: 'Publish', fields: [] }]
      await nextTick()

      const bar = wrapper.get('[data-testid="manager-bar"]')
      expect(bar.attributes('role')).toBe('region')
      expect(bar.attributes('aria-label')).toBe('Body Text settings')
      expect(await axe(bar.element as HTMLElement)).toHaveNoViolations()
      wrapper.unmount()
    })

    test('while a text field in the bar has focus and the keyboard is up, its content is padded by how far the bar runs below what shows, so it sits on the keyboard; focus moving to a button in the bar drops the padding at once, as the keyboard is closing', async () => {
      vi.stubGlobal('innerHeight', 800)
      const viewport = stubVisualViewport({ height: 800 })
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', displayName: 'Body Text', managerTabs: [{ name: 'FieldTab', render: () => h('div') }] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const outside = document.body.appendChild(document.createElement('button'))
      const wrapper = await mountManager(document.body)
      resolverState.allMeta.value = [{ name: 'Publish', fields: [] }]
      await nextTick()
      const bar = wrapper.get('[data-testid="manager-bar"]').element as HTMLElement
      vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue({ top: 650, bottom: 800, left: 0, right: 390, width: 390, height: 150, x: 0, y: 650, toJSON: () => ({}) })
      const button = wrapper.get('[data-testid="bar-summary"]').element as HTMLElement
      const field = bar.appendChild(document.createElement('input'))

      viewport.resize({ height: 500 })
      await nextTick()
      expect(bar.style.paddingBottom).toBe('')

      field.focus()
      await nextTick()
      expect(bar.style.paddingBottom).toBe('300px')

      viewport.resize({ height: 420, offsetTop: 30 })
      await nextTick()
      expect(bar.style.paddingBottom).toBe('380px')

      viewport.resize({ height: 800, offsetTop: 0 })
      await nextTick()
      expect(bar.style.paddingBottom).toBe('')

      viewport.resize({ height: 500 })
      await nextTick()
      outside.focus()
      await nextTick()
      expect(bar.style.paddingBottom).toBe('')
      expect(viewport.listening()).toBe(0)

      field.focus()
      await nextTick()
      expect(bar.style.paddingBottom).toBe('300px')
      button.focus()
      await nextTick()
      expect(bar.style.paddingBottom).toBe('')

      field.focus()
      await nextTick()
      wrapper.unmount()
      expect(viewport.listening()).toBe(0)
      outside.remove()
    })

    test('the bar\'s own surface carries on below it, so nothing of the page shows between it and the browser\'s toolbar', async () => {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', displayName: 'Title', managerTabs: [{ name: 'FieldTab', render: () => h('div') }] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      resolverState.allMeta.value = [{ name: 'Publish', fields: [] }]
      await nextTick()

      expect(wrapper.get('[data-testid="manager-bar"]').classes()).toEqual(expect.arrayContaining(['cwa:after:absolute', 'cwa:after:top-full', 'cwa:after:inset-x-0', 'cwa:after:bg-surface']))
    })

    test('on a phone in edit mode the bar fades out and cannot be tapped while the keyboard moves, and fades back once things settle', async () => {
      vi.useFakeTimers()
      onPhone()
      vi.stubGlobal('innerHeight', 800)
      vi.stubGlobal('scrollBy', vi.fn())
      const viewport = stubVisualViewport({ height: 800 })
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', displayName: 'Title', managerTabs: [{ name: 'FieldTab', render: () => h('div') }] }),
      })
      cwaState.cwa = makeCwa({ stackManager, isEditing: true })
      const wrapper = await mountManager(document.body)
      resolverState.allMeta.value = [{ name: 'Publish', fields: [] }]
      await nextTick()
      const title = document.body.appendChild(document.createElement('h1'))
      title.contentEditable = 'true'
      const bar = () => wrapper.get('[data-testid="manager-bar"]')

      title.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      title.focus()
      await nextTick()
      expect(bar().classes()).toEqual(expect.arrayContaining(['cwa:opacity-0', 'cwa:pointer-events-none']))

      viewport.resize({ height: 500 })
      vi.advanceTimersByTime(300)
      await nextTick()
      expect(bar().classes()).not.toContain('cwa:opacity-0')
      expect(bar().classes()).not.toContain('cwa:pointer-events-none')
      wrapper.unmount()
      title.remove()
      vi.useRealTimers()
    })

    test.each([
      [true, undefined],
      [false, 'slide-up-from'],
    ])('on a phone (%s) the bar appears without sliding, so Safari tints the strip behind its toolbar on the same frame as the bar arrives', async (phone, enterFrom) => {
      onPhone(phone)
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', displayName: 'Title', managerTabs: [{ name: 'FieldTab', render: () => h('div') }] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager(undefined, { Transition: { name: 'Transition', props: ['enterFromClass'], template: '<slot />' } })

      expect(wrapper.getComponent({ name: 'Transition' }).props('enterFromClass')).toBe(enterFrom)
    })

    test('wider than a phone the bar has no handle', async () => {
      onPhone(false)
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', displayName: 'Title', managerTabs: [{ name: 'FieldTab', render: () => h('div') }] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      resolverState.allMeta.value = [{ name: 'Publish', fields: [] }]
      await nextTick()

      expect(wrapper.find('[data-testid="manager-grip"]').exists()).toBe(false)
    })

    describe('dragged down by its handle on a phone', () => {
      async function mountBar() {
        onPhone()
        const showManager = ref(true)
        const stackManager = makeStackManager({
          showManager,
          currentStackItem: ref({ iri: '/component/1', displayName: 'Title', managerTabs: [{ name: 'FieldTab', render: () => h('div') }] }),
        })
        cwaState.cwa = makeCwa({ stackManager, isEditing: true })
        const wrapper = await mountManager(document.body)
        resolverState.allMeta.value = [{ name: 'Publish', fields: [] }]
        await nextTick()
        const bar = () => wrapper.get('[data-testid="manager-bar"]').element as HTMLElement
        return { wrapper, bar, grip: () => wrapper.get('[data-testid="manager-grip"]').element as HTMLElement, stackManager, showManager }
      }

      test('the handle is a strip across the whole bar that takes the drag from the browser and is hidden from screen readers', async () => {
        const { grip, bar } = await mountBar()

        expect(grip().parentElement).toBe(bar())
        expect(grip().className).toContain('cwa:inset-x-0')
        expect(grip().className).toContain('cwa:touch-none')
        expect(grip().getAttribute('aria-hidden')).toBe('true')
      })

      test('the handle strip sits on top of the bar, slightly see-through with a small blur of the page behind and a soft line along its bottom, and no line is drawn along the bar\'s top', async () => {
        const { wrapper, grip } = await mountBar()
        const look = grip().className

        expect(look).toContain('cwa:bottom-full')
        expect(look).toContain('cwa:bg-surface/80')
        expect(look).toContain('cwa:backdrop-blur-xs')
        expect(look).toContain('cwa:shadow-[inset_0_-1px_0_color-mix(in_srgb,var(--cwa-color-line)_60%,transparent)]')
        expect(wrapper.get('[data-testid="manager-pin"]').classes().join(' ')).not.toContain('inset_0_1px_0')
        expect(wrapper.html()).not.toContain('inset_0_1px_0')
      })

      test('the page is given room for the handle as well as the bar', async () => {
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
          return this.dataset.testid === 'manager-grip' ? 24 : 100
        })
        const { wrapper } = await mountBar()
        await nextTick()

        expect((wrapper.vm.$refs.spacer as HTMLElement).style.height).toBe('124px')
      })

      test('the bar follows the finger down with no easing, never up', async () => {
        const { grip, bar } = await mountBar()

        drag(grip(), 100, [130, 160], { release: false })
        await nextTick()
        expect(bar().style.translate).toBe('0px 60px')
        expect(bar().className).toContain('cwa:transition-none')
        bar().dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientY: 40 }))
        await nextTick()
        expect(bar().style.translate).toBe('0px 0px')
      })

      test.each([
        ['released past the threshold', [150, 200, 260], 16],
        ['flicked', [115, 140], 10],
      ])('%s, it slides away, closes the bar and clears the selection as a tap where there is no component does, ends typing so the keyboard goes, and comes back in place when the same component is selected again', async (_, moves, step) => {
        const { grip, bar, showManager } = await mountBar()
        const title = document.body.appendChild(document.createElement('h1'))
        title.contentEditable = 'true'
        title.focus()
        const bound = bar()

        drag(grip(), 100, moves, { step })
        await nextTick()
        expect(bound.style.translate).toContain('100%')
        expect(bound.className).not.toContain('cwa:transition-none')
        expect(cwaState.cwa.admin.emptyStack).toHaveBeenCalledOnce()
        expect(showManager.value).toBe(false)
        expect(document.activeElement).not.toBe(title)
        title.remove()

        showManager.value = true
        await nextTick()
        expect(bar().style.translate).toBe('')
      })

      test('a short, slow drag springs back and keeps the selection', async () => {
        const { grip, bar } = await mountBar()

        drag(grip(), 100, [120, 140, 150, 160, 170], { step: 80 })
        await nextTick()

        expect(bar().style.translate).toBe('0px 0px')
        expect(bar().className).not.toContain('cwa:transition-none')
        expect(cwaState.cwa.admin.emptyStack).not.toHaveBeenCalled()
      })
    })

    describe('when the selection empties while page text has the focus, as after Publish pressed while typing', () => {
      async function typing(phone = true, tag = 'h1') {
        vi.useFakeTimers()
        onPhone(phone)
        const item = { iri: '/component/1', displayName: 'Title', managerTabs: [{ name: 'FieldTab', render: () => h('div') }] }
        const currentStackItem = ref<any>(item)
        cwaState.cwa = makeCwa({ stackManager: makeStackManager({ showManager: ref(true), currentStackItem }), isEditing: true })
        const wrapper = await mountManager(document.body)
        const field = document.body.appendChild(document.createElement(tag))
        tag === 'h1' && (field.contentEditable = 'true')
        field.focus()
        return { wrapper, currentStackItem, item, field }
      }

      afterEach(() => {
        vi.useRealTimers()
        document.body.replaceChildren()
      })

      test.each([
        ['on a phone typing ends, so the keyboard goes with the bar and nothing more is typed into a component no longer selected', true, 'h1', false],
        ['on a desktop the caret stays', false, 'h1', true],
        ['an input of the app\'s own, whose tap is what emptied it, keeps the focus', true, 'input', true],
      ])('%s', async (_, phone, tag, keeps) => {
        const { currentStackItem, field } = await typing(phone, tag)
        currentStackItem.value = undefined
        await nextTick()
        vi.advanceTimersByTime(100)
        expect(document.activeElement === field).toBe(keeps)
      })

      test('another component selected straight after, whose editor already has the focus, keeps it', async () => {
        const { currentStackItem, item, field } = await typing()
        currentStackItem.value = undefined
        await nextTick()
        vi.advanceTimersByTime(50)
        currentStackItem.value = { ...item, iri: '/component/2' }
        await nextTick()
        vi.advanceTimersByTime(500)
        expect(document.activeElement).toBe(field)
      })
    })

    test('a selection with no display name names its tablist Settings (#461)', async () => {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [{ name: 'FieldTab', render: () => h('div') }] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      resolverState.allMeta.value = [{ name: 'Publish', fields: [] }]
      await nextTick()

      expect(wrapper.findComponent({ name: 'ManagerTabs' }).props('label')).toBe('Settings')
    })

    test('F6 moves focus from the selected component to its selected tab and back, only while editing (#461)', async () => {
      const component = document.createElement('div')
      component.setAttribute('tabindex', '0')
      document.body.append(component)
      const outside = document.createElement('button')
      document.body.append(outside)
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', domElements: ref([component]), managerTabs: [{ name: 'FieldTab', render: () => h('div') }, { name: 'FieldTab', render: () => h('div') }] }),
      })
      cwaState.cwa = makeCwa({ stackManager, isEditing: true })
      const wrapper = await mountManager(document.body)
      resolverState.allMeta.value = [{ name: 'Publish', fields: [] }, { name: 'Content', fields: [] }]
      await nextTick()
      wrapper.findComponent({ name: 'ManagerTabs' }).vm.$emit('click', 1)
      await nextTick()
      const press = (init: KeyboardEventInit = {}) => {
        const event = new KeyboardEvent('keydown', { key: 'F6', bubbles: true, cancelable: true, ...init })
        document.activeElement!.dispatchEvent(event)
        return event
      }

      component.focus()
      expect(press().defaultPrevented).toBe(true)
      expect(document.activeElement?.textContent).toBe('Content')
      expect(press({ shiftKey: true }).defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(component)

      outside.focus()
      press()
      expect(document.activeElement?.textContent).toBe('Content')

      component.focus()
      expect(press({ key: 'F7' }).defaultPrevented).toBe(false)
      expect(press({ ctrlKey: true }).defaultPrevented).toBe(false)
      expect(document.activeElement).toBe(component)

      cwaState.cwa.admin.isEditing = false
      expect(press().defaultPrevented).toBe(false)
      expect(document.activeElement).toBe(component)

      cwaState.cwa.admin.isEditing = true
      wrapper.unmount()
      expect(press().defaultPrevented).toBe(false)
      component.remove()
      outside.remove()
    })

    test('does not render the holder when allTabsMeta is empty', async () => {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      expect(wrapper.findComponent({ name: 'ManagerTabs' }).exists()).toBe(false)
    })
  })

  describe('a tab whose root is not CwaUiManagerTab (#461)', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
      vi.restoreAllMocks()
    })

    async function show(tabs: object[], names: string[]) {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: tabs }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      resolverState.allMeta.value = names.map(name => ({ name }))
      await flushPromises()
      return wrapper
    }

    test('warns in development, naming the tab and what to wrap its fields in, once per tab', async () => {
      const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
      const TitleTab = { name: 'TitleTab', render: () => h('div', 'Title') }
      const LabelTab = { name: 'LabelTab', render: () => h('div', 'Label') }
      const wrapper = await show([TitleTab, LabelTab], ['Title', 'Label'])

      expect(warn).toHaveBeenCalledOnce()
      expect(warn.mock.calls[0]![0]).toContain('"Title"')
      expect(warn.mock.calls[0]![0]).toContain('CwaUiManagerTab')

      wrapper.findComponent({ name: 'ManagerTabs' }).vm.$emit('click', 1)
      await flushPromises()
      expect(wrapper.text()).toContain('Label')
      expect(warn).toHaveBeenCalledTimes(2)
      expect(warn.mock.calls[1]![0]).toContain('"Label"')

      wrapper.findComponent({ name: 'ManagerTabs' }).vm.$emit('click', 0)
      await flushPromises()
      expect(wrapper.text()).toContain('Title')
      expect(warn).toHaveBeenCalledTimes(2)
    })

    test('says nothing for a tab rendering CwaUiManagerTab at its root', async () => {
      const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
      const KitTab = { name: 'KitTab', render: () => h(CwaUiManagerTab, null, () => h('span', 'Title')) }
      const wrapper = await show([KitTab], ['Title'])

      expect(wrapper.find('[data-testid="manager-tab"]').exists()).toBe(true)
      expect(warn).not.toHaveBeenCalled()
    })

    test('looks inside a tab loaded on demand, as the module and apps load their tabs', async () => {
      const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
      const KitTab = defineAsyncComponent(async () => ({ name: 'KitTab', render: () => h(CwaUiManagerTab, null, () => h('span', 'Title')) }))
      const PlainTab = defineAsyncComponent(async () => ({ name: 'PlainTab', render: () => h('div', 'Label') }))
      const wrapper = await show([KitTab, PlainTab], ['Title', 'Label'])
      await flushPromises()

      expect(wrapper.find('[data-testid="manager-tab"]').exists()).toBe(true)
      expect(warn).not.toHaveBeenCalled()

      wrapper.findComponent({ name: 'ManagerTabs' }).vm.$emit('click', 1)
      await flushPromises()
      await flushPromises()
      expect(wrapper.text()).toContain('Label')
      expect(warn).toHaveBeenCalledOnce()
      expect(warn.mock.calls[0]![0]).toContain('"Label"')
    })

    test('says nothing for a kit root beside a template-root comment, as a development build renders it (#476 review 5)', async () => {
      const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
      const CommentedTab = { name: 'CommentedTab', render: () => [createCommentVNode(' the title tab '), h(CwaUiManagerTab, null, () => h('span', 'Title'))] }
      const wrapper = await show([CommentedTab], ['Title'])

      expect(wrapper.find('[data-testid="manager-tab"]').exists()).toBe(true)
      expect(warn).not.toHaveBeenCalled()
    })

    test('says nothing for a kit root behind a v-if that first renders as a comment (#476 review 5)', async () => {
      const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
      const ready = ref(false)
      const LaterTab = { name: 'LaterTab', render: () => ready.value ? h(CwaUiManagerTab, null, () => h('span', 'Title')) : createCommentVNode('v-if', true) }
      const wrapper = await show([LaterTab], ['Title'])
      ready.value = true
      await flushPromises()

      expect(wrapper.find('[data-testid="manager-tab"]').exists()).toBe(true)
      expect(warn).not.toHaveBeenCalled()
    })

    test('says nothing for a tab whose root is a component that renders CwaUiManagerTab (#476 review 5)', async () => {
      const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
      const Wrapper = { name: 'AppTabShell', setup: (_: unknown, { slots }: { slots: Record<string, () => unknown> }) => () => h(CwaUiManagerTab, null, slots) }
      const WrappedTab = { name: 'WrappedTab', render: () => h(Wrapper, null, () => h('span', 'Title')) }
      const wrapper = await show([WrappedTab], ['Title'])

      expect(wrapper.find('[data-testid="manager-tab"]').exists()).toBe(true)
      expect(warn).not.toHaveBeenCalled()
    })

    test('says nothing for a tab whose root is a component loaded on demand that renders CwaUiManagerTab (#476 review 5)', async () => {
      const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
      const Shell = defineAsyncComponent(async () => ({ name: 'AppAsyncShell', setup: (_: unknown, { slots }: { slots: Record<string, () => unknown> }) => () => h(CwaUiManagerTab, null, slots) }))
      const ShellTab = { name: 'ShellTab', render: () => h(Shell, null, () => h('span', 'Title')) }
      const wrapper = await show([ShellTab], ['Title'])
      await flushPromises()

      expect(wrapper.find('[data-testid="manager-tab"]').exists()).toBe(true)
      expect(warn).not.toHaveBeenCalled()
    })

    test('warns for a tab whose root is a component rendering its fields in a plain element (#476 review 5)', async () => {
      const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
      const Shell = { name: 'AppPlainShell', setup: (_: unknown, { slots }: { slots: Record<string, () => unknown> }) => () => h('div', slots.default?.()) }
      const ShellTab = { name: 'ShellTab', render: () => h(Shell, null, () => h('span', 'Title')) }
      await show([ShellTab], ['Title'])

      expect(warn).toHaveBeenCalledOnce()
      expect(warn.mock.calls[0]![0]).toContain('"Title"')
    })

    test('says nothing on switching to the module\'s Group tab from another tab, then warns on switching to a tab without CwaUiManagerTab', async () => {
      const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
      const InfoTab = { name: 'InfoTab', render: () => h(CwaUiManagerTab, null, () => h('span', 'Info')) }
      const PlainTab = { name: 'PlainTab', render: () => h('div', 'Label') }
      const wrapper = await show([InfoTab, Group, PlainTab], ['Info', 'Group', 'Label'])
      const tabs = wrapper.findComponent({ name: 'ManagerTabs' })

      tabs.vm.$emit('click', 1)
      await flushPromises()
      expect(wrapper.find('[data-testid="group-add-start"]').exists()).toBe(true)
      expect(warn).not.toHaveBeenCalled()

      tabs.vm.$emit('click', 2)
      await flushPromises()
      expect(wrapper.text()).toContain('Label')
      expect(warn).toHaveBeenCalledOnce()
      expect(warn.mock.calls[0]![0]).toContain('"Label"')
    })

    test('says nothing in production', async () => {
      vi.stubEnv('DEV', false)
      const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
      await show([{ name: 'PlainTab', render: () => h('div', 'Title') }], ['Title'])

      expect(warn).not.toHaveBeenCalled()
    })
  })

  describe('admin context menu visibility', () => {
    test('renders the context menu for a content admin (bundle #611)', async () => {
      cwaState.cwa = makeCwa({ hasRole: true })
      const wrapper = await mountManager()
      expect(wrapper.findComponent({ name: 'ResourceManagerContextMenu' }).exists()).toBe(true)
    })

    test('renders the context menu for a content editor, who edits drafts (#634)', async () => {
      cwaState.cwa = makeCwa({ canEdit: true })
      const wrapper = await mountManager()
      expect(wrapper.findComponent({ name: 'ResourceManagerContextMenu' }).exists()).toBe(true)
    })

    test('hides the context menu from a user who is not a content admin', async () => {
      cwaState.cwa = makeCwa({ hasRole: false })
      const wrapper = await mountManager()
      expect(wrapper.findComponent({ name: 'ResourceManagerContextMenu' }).exists()).toBe(false)
    })
  })

  describe('selectTab', () => {
    test('clicking ManagerTabs updates the selected tab index', async () => {
      const tabA = { name: 'TabA', render: () => null }
      const tabB = { name: 'TabB', render: () => null }
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [tabA, tabB] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      resolverState.allMeta.value = [{ component: 'a' }, { component: 'b' }]
      await nextTick()

      expect((wrapper.vm as any).selectedTab.name).toBe('TabA')
      await wrapper.findComponent({ name: 'ManagerTabs' }).vm.$emit('click', 1)
      await nextTick()
      expect((wrapper.vm as any).selectedTab.name).toBe('TabB')
    })
  })

  describe('tabs still loading', () => {
    test('no tab is mounted until every tab of the selection has loaded, so a later tab never runs first and fetches what its field shows (a link tab looking up its route)', async () => {
      const tabA = { name: 'TabA', render: () => null }
      const tabB = { name: 'TabB', render: () => null }
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [tabA, tabB] }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()
      const loading = new Array(2)
      loading[1] = { name: 'B' }
      resolverState.allMeta.value = loading
      await nextTick()
      await wrapper.findComponent({ name: 'ManagerTabs' }).vm.$emit('click', 1)
      await nextTick()

      expect((wrapper.vm as any).selectedTab).toBeUndefined()
      expect(wrapper.findComponent({ name: 'TabB' }).exists()).toBe(false)

      resolverState.allMeta.value = [{ name: 'A' }, { name: 'B' }]
      await wrapper.findComponent({ name: 'ManagerTabs' }).vm.$emit('click', 0)
      await nextTick()

      expect(wrapper.findComponent({ name: 'TabA' }).exists()).toBe(true)
    })
  })

  describe('reselecting the same resource', () => {
    test('a click that selects the component already selected gives the tab resolver the same props, so its tabs are not read again and the shown tab is not remounted under the click', async () => {
      const tabA = { name: 'TabA', render: () => null }
      const currentStackItem = ref<any>({ iri: '/component/1', managerTabs: [tabA] })
      cwaState.cwa = makeCwa({ stackManager: makeStackManager({ showManager: ref(true), currentStackItem }) })
      await mountManager()
      const before = resolverState.ops.props.value

      currentStackItem.value = { iri: '/component/1', managerTabs: [tabA] }
      await nextTick()

      expect(resolverState.ops.props.value).toBe(before)

      currentStackItem.value = { iri: '/component/2', managerTabs: [tabA] }
      await nextTick()

      expect(resolverState.ops.props.value).toEqual({ iri: '/component/2' })
    })
  })

  describe('clickHandler', () => {
    test('completes the stack and selects index 0 when target matches mousedown target', async () => {
      const stackManager = makeStackManager({ isPopulating: ref(false) })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()

      const el = document.createElement('div')
      const mousedownEvt = new MouseEvent('mousedown')
      Object.defineProperty(mousedownEvt, 'target', { value: el })
      window.dispatchEvent(mousedownEvt)

      const evt = { target: el } as unknown as MouseEvent
      ;(wrapper.vm as any).clickHandler(evt, 'page')

      expect(stackManager.completeStack).toHaveBeenCalledWith({ clickTarget: el }, false, 'page')
      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
    })

    test('bails out when target differs from mousedown target and not populating', async () => {
      const stackManager = makeStackManager({ isPopulating: ref(false) })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()

      const evt = { target: document.createElement('span') } as unknown as MouseEvent
      ;(wrapper.vm as any).clickHandler(evt, 'page')

      expect(stackManager.completeStack).not.toHaveBeenCalled()
      expect(stackManager.selectStackIndex).not.toHaveBeenCalled()
    })

    test('proceeds when populating even if targets differ', async () => {
      const stackManager = makeStackManager({ isPopulating: ref(true) })
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()

      const evt = { target: document.createElement('span') } as unknown as MouseEvent
      ;(wrapper.vm as any).clickHandler(evt, 'layout')

      expect(stackManager.completeStack).toHaveBeenCalledWith({ clickTarget: evt.target }, false, 'layout')
      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
    })

    const clonedStack = [{ iri: '/component/target' }, { iri: '/_/component_positions/p1' }, { iri: '/_/component_groups/g1' }]

    async function clickInCloneMode(opts: { stack?: { iri: string }[], target?: Element, navigationDisabled?: boolean } = {}) {
      const stackManager = makeStackManager({ isPopulating: ref(opts.stack?.length !== 0), resourceStack: ref(opts.stack ?? clonedStack) })
      cwaState.cwa = makeCwa({ isEditing: true, navigationDisabled: opts.navigationDisabled, stackManager })
      useCloneMode(cwaState.cwa as Cwa).start('/component/source', 'Source')
      const wrapper = await mountManager()
      const preventDefault = vi.fn()
      const target = opts.target ?? document.createElement('span')
      pressOn(target)
      ;(wrapper.vm as any).clickHandler({ target, clientX: 310, clientY: 420, detail: 1, preventDefault } as unknown as MouseEvent, 'layout')
      await flushPromises()
      return { wrapper, stackManager, preventDefault }
    }

    function linkWith() {
      const link = document.createElement('a')
      link.setAttribute('href', '/blog/post')
      const inner = document.createElement('span')
      link.append(inner)
      return { link, inner }
    }

    test('in clone mode a click opens the placement menu at the click point instead of selecting, keeping the selection and the scope, so the menu decides whether to ask about switching scope (#426)', async () => {
      const { wrapper, stackManager } = await clickInCloneMode()

      expect(stackManager.completeStack).toHaveBeenCalledWith({ clickTarget: expect.any(HTMLElement) }, false, 'layout')
      expect(stackManager.selectStackIndex).not.toHaveBeenCalled()
      expect(stackManager.restorePreviousStack).toHaveBeenCalled()
      expect(confirmState.reveal).not.toHaveBeenCalled()
      expect(stackManager.isEditingLayout.value).toBe(false)
      const menu = wrapper.findComponent({ name: 'ClonePlacementMenu' })
      expect(menu.exists()).toBe(true)
      expect(menu.props()).toEqual({ stack: clonedStack, type: 'layout', point: { x: 310, y: 420 }, link: undefined })
    })

    test('in clone mode a click on a link opens the placement menu with that link for its Visit row, and the link does not navigate (#157)', async () => {
      const { link, inner } = linkWith()
      const { wrapper, stackManager, preventDefault } = await clickInCloneMode({ target: inner })

      expect(preventDefault).toHaveBeenCalled()
      expect(stackManager.selectStackIndex).not.toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'LinkMenu' }).exists()).toBe(false)
      expect(wrapper.findComponent({ name: 'ClonePlacementMenu' }).props()).toEqual({ stack: clonedStack, type: 'layout', point: { x: 310, y: 420 }, link })
    })

    test('in clone mode a link outside every component still opens the placement menu, for its Visit row', async () => {
      const { link, inner } = linkWith()
      const { wrapper } = await clickInCloneMode({ stack: [], target: inner })

      expect(wrapper.findComponent({ name: 'ClonePlacementMenu' }).props()).toEqual({ stack: [], type: 'layout', point: { x: 310, y: 420 }, link })
    })

    test('in clone mode a link on an admin page, where links work as usual, opens no placement menu (#526)', async () => {
      const { inner } = linkWith()
      const { wrapper, preventDefault } = await clickInCloneMode({ stack: [], target: inner, navigationDisabled: false })

      expect(preventDefault).not.toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'ClonePlacementMenu' }).exists()).toBe(false)
    })

    test('in clone mode a click on nothing opens no menu and selects nothing', async () => {
      const { wrapper, stackManager } = await clickInCloneMode({ stack: [] })

      expect(stackManager.selectStackIndex).not.toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'ClonePlacementMenu' }).exists()).toBe(false)
    })

    test('a click on another target while the menu is open opens a fresh menu at the new point (#426)', async () => {
      const { wrapper } = await clickInCloneMode()
      const first = wrapper.findComponent({ name: 'ClonePlacementMenu' }).vm

      ;(wrapper.vm as any).clickHandler({ target: document.createElement('span'), clientX: 40, clientY: 50, detail: 1, preventDefault: vi.fn() } as unknown as MouseEvent, 'page')
      await flushPromises()

      const menu = wrapper.findComponent({ name: 'ClonePlacementMenu' })
      expect(menu.vm).not.toBe(first)
      expect(menu.props()).toEqual({ stack: clonedStack, type: 'page', point: { x: 40, y: 50 }, link: undefined })
    })

    test('a keyboard click on a component, which has no pointer, opens the placement menu at the component\'s lower left corner, kept on screen (#656)', async () => {
      const stackManager = makeStackManager({ isPopulating: ref(true), resourceStack: ref(clonedStack) })
      cwaState.cwa = makeCwa({ isEditing: true, stackManager })
      useCloneMode(cwaState.cwa as Cwa).start('/component/source', 'Source')
      const wrapper = await mountManager()
      const component = document.createElement('div')
      component.getBoundingClientRect = () => ({ left: 24, bottom: window.innerHeight + 400, top: 120, right: 600, width: 576, height: 400 }) as DOMRect
      ;(wrapper.vm as any).clickHandler({ target: component, clientX: 0, clientY: 0, detail: 0, preventDefault: vi.fn() } as unknown as MouseEvent, 'page')
      await flushPromises()

      expect(wrapper.findComponent({ name: 'ClonePlacementMenu' }).props('point')).toEqual({ x: 24, y: window.innerHeight })
    })

    test('closing the placement menu removes it', async () => {
      const { wrapper } = await clickInCloneMode()

      wrapper.findComponent({ name: 'ClonePlacementMenu' }).vm.$emit('close')
      await flushPromises()

      expect(wrapper.findComponent({ name: 'ClonePlacementMenu' }).exists()).toBe(false)
    })
  })

  describe('the link menu in edit mode', () => {
    const linkStack = [{ iri: '/component/link', displayName: 'Call to action' }, { iri: '/_/component_positions/p1' }]

    function linkWith() {
      const link = document.createElement('a')
      link.setAttribute('href', '/blog/post')
      const inner = document.createElement('span')
      link.append(inner)
      return { link, inner }
    }

    function withRole(tag: string, role: string) {
      const element = document.createElement(tag)
      element.setAttribute('role', role)
      return element
    }

    async function click(target: Element, opts: { isEditing?: boolean, navigationDisabled?: boolean, isModuleSelect?: boolean, isPopulating?: boolean, stack?: { iri: string }[], event?: Record<string, unknown> } = {}) {
      const stackManager = makeStackManager({ isPopulating: ref(opts.isPopulating ?? true), resourceStack: ref(opts.stack ?? linkStack), isModuleSelect: !!opts.isModuleSelect })
      cwaState.cwa = makeCwa({ isEditing: opts.isEditing ?? true, navigationDisabled: opts.navigationDisabled, stackManager })
      const wrapper = await mountManager()
      const preventDefault = vi.fn()
      pressOn(target)
      ;(wrapper.vm as any).clickHandler({ target, clientX: 120, clientY: 80, detail: 1, preventDefault, ...opts.event } as unknown as MouseEvent, 'layout')
      await flushPromises()
      return { wrapper, stackManager, preventDefault }
    }

    test('a click on a link opens the link menu at the click point instead of selecting, keeping the selection, once its scope is the one being edited, and the link does not navigate (#157)', async () => {
      const { link, inner } = linkWith()
      const { wrapper, stackManager, preventDefault } = await click(inner)

      expect(preventDefault).toHaveBeenCalled()
      expect(stackManager.completeStack).toHaveBeenCalledWith({ clickTarget: inner }, false, 'layout')
      expect(stackManager.switchScope).toHaveBeenCalledWith('layout')
      expect(stackManager.selectStackIndex).not.toHaveBeenCalled()
      expect(stackManager.restorePreviousStack).toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'LinkMenu' }).props()).toEqual({ stack: linkStack, type: 'layout', point: { x: 120, y: 80 }, link })
    })

    test.each(['true', 'plaintext-only'])('a click on a link inside text being edited (contenteditable="%s") puts the cursor in it as a click on any of its text does, and opens no link menu', async (editable) => {
      const { link, inner } = linkWith()
      const editor = document.createElement('div')
      editor.setAttribute('contenteditable', editable)
      editor.append(link)
      const { wrapper, stackManager } = await click(inner)

      expect(wrapper.findComponent({ name: 'LinkMenu' }).exists()).toBe(false)
      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
      expect(stackManager.restorePreviousStack).not.toHaveBeenCalled()
    })

    test('a click on a link in text whose editor is read-only still opens the link menu', async () => {
      const { link, inner } = linkWith()
      const editor = document.createElement('div')
      editor.setAttribute('contenteditable', 'false')
      editor.append(link)
      const { wrapper } = await click(inner)

      expect(wrapper.findComponent({ name: 'LinkMenu' }).props('link')).toBe(link)
    })

    test('a click in the editable label of a link edits the label, and opens no link menu', async () => {
      const { link, inner } = linkWith()
      inner.setAttribute('contenteditable', 'plaintext-only')
      const { wrapper, stackManager } = await click(inner)

      expect(link.contains(inner)).toBe(true)
      expect(wrapper.findComponent({ name: 'LinkMenu' }).exists()).toBe(false)
      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
    })

    test('a link in the other scope opens no menu while the scope confirm is open, and opens it once the switch is confirmed', async () => {
      const { inner } = linkWith()
      let answer!: (value: boolean) => void
      const stackManager = makeStackManager({ isPopulating: ref(true), resourceStack: ref(linkStack), switchScope: vi.fn(() => new Promise<boolean>((resolve) => {
        answer = resolve
      })) })
      cwaState.cwa = makeCwa({ isEditing: true, stackManager })
      const wrapper = await mountManager()
      ;(wrapper.vm as any).clickHandler({ target: inner, clientX: 120, clientY: 80, detail: 1, preventDefault: vi.fn() } as unknown as MouseEvent, 'layout')
      await flushPromises()

      expect(stackManager.switchScope).toHaveBeenCalledWith('layout')
      expect(wrapper.findComponent({ name: 'LinkMenu' }).exists()).toBe(false)

      answer(true)
      await flushPromises()
      expect(wrapper.findComponent({ name: 'LinkMenu' }).props('type')).toBe('layout')
    })

    test('Cancel on the scope confirm opens nothing', async () => {
      const { inner } = linkWith()
      const stackManager = makeStackManager({ isPopulating: ref(true), resourceStack: ref(linkStack), switchScope: vi.fn(async () => false) })
      cwaState.cwa = makeCwa({ isEditing: true, stackManager })
      const wrapper = await mountManager()
      ;(wrapper.vm as any).clickHandler({ target: inner, clientX: 120, clientY: 80, detail: 1, preventDefault: vi.fn() } as unknown as MouseEvent, 'layout')
      await flushPromises()

      expect(stackManager.switchScope).toHaveBeenCalledWith('layout')
      expect(stackManager.selectStackIndex).not.toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'LinkMenu' }).exists()).toBe(false)
    })

    test('a link outside every component opens the menu too, for Visit alone, asking about no scope and keeping the selection, and the browser does not follow it', async () => {
      const { link, inner } = linkWith()
      const { wrapper, stackManager, preventDefault } = await click(inner, { stack: [], isPopulating: false })

      expect(preventDefault).toHaveBeenCalled()
      expect(stackManager.switchScope).not.toHaveBeenCalled()
      expect(stackManager.selectStackIndex).not.toHaveBeenCalled()
      expect(stackManager.restorePreviousStack).toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'LinkMenu' }).props()).toEqual({ stack: [], type: 'layout', point: { x: 120, y: 80 }, link })
    })

    test('a link on an admin page, where links work as usual, opens no menu with edit mode still on (#526)', async () => {
      const { inner } = linkWith()
      const { wrapper, preventDefault } = await click(inner, { stack: [], isPopulating: false, navigationDisabled: false })

      expect(preventDefault).not.toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'LinkMenu' }).exists()).toBe(false)
    })

    test('a link in a component that cannot be edited here, as a template\'s on a data page, opens the menu for Visit alone, asking about no scope', async () => {
      const { link, inner } = linkWith()
      const { wrapper, stackManager } = await click(inner, { stack: [] })

      expect(stackManager.switchScope).not.toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'LinkMenu' }).props()).toEqual({ stack: [], type: 'layout', point: { x: 120, y: 80 }, link })
    })

    test.each([
      ['a button', () => document.createElement('button')],
      ['a button inside a link', () => linkWith().link.appendChild(document.createElement('button'))],
      ['text being edited inside a link', () => {
        const text = linkWith().link.appendChild(document.createElement('span'))
        text.setAttribute('contenteditable', 'plaintext-only')
        return text
      }],
      ['a tab', () => withRole('div', 'tab')],
      ['an anchor with no href', () => document.createElement('a')],
    ])('%s keeps running its own click and selects as before', async (_name, target) => {
      const { wrapper, stackManager, preventDefault } = await click(target())

      expect(preventDefault).not.toHaveBeenCalled()
      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
      expect(wrapper.findComponent({ name: 'LinkMenu' }).exists()).toBe(false)
    })

    test('outside edit mode a link is left to navigate', async () => {
      const { inner } = linkWith()
      const { wrapper, preventDefault } = await click(inner, { isEditing: false })

      expect(preventDefault).not.toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'LinkMenu' }).exists()).toBe(false)
    })

    test('a click the module dispatches to select a component, as after adding one, selects even when the component is a link', async () => {
      const { link } = linkWith()
      const { wrapper, stackManager } = await click(link, { isModuleSelect: true })

      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
      expect(wrapper.findComponent({ name: 'LinkMenu' }).exists()).toBe(false)
    })

    test.each([
      ['Chrome and Safari', { detail: 0 }],
      ['Firefox, which counts it as one click', { detail: 1, pointerType: '' }],
    ])('Enter on a focused link, a click with no pointer (%s), opens the menu at the link\'s lower left corner even when no component is under it', async (_, event) => {
      const { link } = linkWith()
      link.getBoundingClientRect = () => ({ left: 30, bottom: 64, top: 40, right: 90, width: 60, height: 24 }) as DOMRect
      const stackManager = makeStackManager({ isPopulating: ref(false), resourceStack: ref([]) })
      cwaState.cwa = makeCwa({ isEditing: true, stackManager })
      const wrapper = await mountManager()
      ;(wrapper.vm as any).clickHandler({ target: link, clientX: 0, clientY: 0, ...event, preventDefault: vi.fn() } as unknown as MouseEvent, 'page')
      await flushPromises()

      expect(wrapper.findComponent({ name: 'LinkMenu' }).props('point')).toEqual({ x: 30, y: 64 })
    })

    test('a second link click opens a fresh menu, and closing it removes it', async () => {
      const { inner } = linkWith()
      const { wrapper } = await click(inner)
      const first = wrapper.findComponent({ name: 'LinkMenu' }).vm

      ;(wrapper.vm as any).clickHandler({ target: inner, clientX: 5, clientY: 6, detail: 1, preventDefault: vi.fn() } as unknown as MouseEvent, 'page')
      await flushPromises()
      const menu = wrapper.findComponent({ name: 'LinkMenu' })
      expect(menu.vm).not.toBe(first)
      expect(menu.props('point')).toEqual({ x: 5, y: 6 })

      menu.vm.$emit('close')
      await flushPromises()
      expect(wrapper.findComponent({ name: 'LinkMenu' }).exists()).toBe(false)
    })
  })

  describe('the empty group\'s + (#663)', () => {
    const groupIri = '/_/component_groups/g'
    const groupStack = [{ iri: groupIri, displayName: 'ComponentGroup' }, { iri: '/_/pages/home' }]

    function emptyGroup(opts: { disabled?: boolean } = {}) {
      const placeholder = document.body.appendChild(document.createElement('div'))
      const plus = placeholder.appendChild(document.createElement('button'))
      plus.setAttribute('data-cwa-add-to-group', groupIri)
      opts.disabled && plus.setAttribute('aria-disabled', 'true')
      const glyph = plus.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
      return { placeholder, plus, glyph }
    }

    async function setUp(opts: { selected?: boolean, currentIri?: string, group?: Record<string, any>, cloning?: boolean } = {}) {
      const stackManager = makeStackManager({
        isPopulating: ref(true),
        resourceStack: ref(groupStack),
        currentIri: ref(opts.currentIri ?? groupIri),
        selectStackIndex: vi.fn(async () => opts.selected ?? true),
      })
      cwaState.cwa = makeCwa({ isEditing: true, navigationDisabled: true, stackManager })
      const initAddResource = vi.fn(async () => {})
      cwaState.cwa.resourcesManager = { initAddResource }
      cwaState.cwa.resources.getResource = vi.fn((iri: string) => ({ value: iri === groupIri ? { data: { '@id': groupIri, 'componentPositions': [], ...opts.group } } : undefined }))
      opts.cloning && useCloneMode(cwaState.cwa as Cwa).start('/component/source', 'Source')
      const wrapper = await mountManager()
      const toRoot = (event: MouseEvent) => (wrapper.vm as any).clickHandler(event, 'page')
      document.body.addEventListener('click', toRoot)
      return { wrapper, stackManager, initAddResource, stop: () => document.body.removeEventListener('click', toRoot) }
    }

    function click(target: Element, detail = 1) {
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, detail }))
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }))
    }

    afterEach(() => {
      document.body.innerHTML = ''
    })

    test('a click on the + selects its group as any click does, then opens Add for that group with the selection\'s stack', async () => {
      const { glyph } = emptyGroup()
      const { stackManager, initAddResource, stop } = await setUp()

      click(glyph)
      await flushPromises()
      stop()

      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
      expect(initAddResource).toHaveBeenCalledOnce()
      expect(initAddResource).toHaveBeenCalledWith(groupIri, true, groupStack)
      expect(stackManager.selectStackIndex.mock.invocationCallOrder[0]).toBeLessThan(initAddResource.mock.invocationCallOrder[0]!)
    })

    test('Enter on the focused +, a click with no pointer, opens Add too', async () => {
      const { plus } = emptyGroup()
      const { initAddResource, stop } = await setUp()

      click(plus, 0)
      await flushPromises()
      stop()

      expect(initAddResource).toHaveBeenCalledWith(groupIri, true, groupStack)
    })

    test('a disabled + only selects, as a click on the placeholder around it does, and opens nothing', async () => {
      const { plus } = emptyGroup({ disabled: true })
      const { stackManager, initAddResource, stop } = await setUp()

      click(plus)
      await flushPromises()
      stop()

      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
      expect(initAddResource).not.toHaveBeenCalled()
    })

    test('when the selection is refused, as by cancelling "Edit the shared layout?", Add does not open', async () => {
      const { plus } = emptyGroup()
      const { initAddResource, stop } = await setUp({ selected: false })

      click(plus)
      await flushPromises()
      stop()

      expect(initAddResource).not.toHaveBeenCalled()
    })

    test('when the selection lands on something other than the group, Add does not open', async () => {
      const { plus } = emptyGroup()
      const { initAddResource, stop } = await setUp({ currentIri: '/component/outer' })

      click(plus)
      await flushPromises()
      stop()

      expect(initAddResource).not.toHaveBeenCalled()
    })

    test('a full group offers no add, as the bar\'s Add to start and Add to end do not', async () => {
      const { plus } = emptyGroup()
      const { initAddResource, stop } = await setUp({ group: { componentPositions: ['/_/component_positions/p'], maxComponents: 1 } })

      click(plus)
      await flushPromises()
      stop()

      expect(initAddResource).not.toHaveBeenCalled()
    })

    test('a click elsewhere in the page opens no Add', async () => {
      emptyGroup()
      const elsewhere = document.body.appendChild(document.createElement('p'))
      const { stackManager, initAddResource, stop } = await setUp()

      click(elsewhere)
      await flushPromises()
      stop()

      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
      expect(initAddResource).not.toHaveBeenCalled()
    })

    test('in clone mode the + is a place to clone to like any other, never Add', async () => {
      const { plus } = emptyGroup()
      const { wrapper, initAddResource, stop } = await setUp({ cloning: true })

      click(plus)
      await flushPromises()
      stop()

      expect(initAddResource).not.toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'ClonePlacementMenu' }).exists()).toBe(true)
    })
  })

  describe('one click into on-page text (#648)', () => {
    const textStack = [{ iri: '/component/text', displayName: 'Body text' }, { iri: '/_/component_positions/p1' }]

    function page() {
      const component = document.body.appendChild(document.createElement('article'))
      const text = component.appendChild(document.createElement('p'))
      text.setAttribute('data-cwa-edit-on-click', '')
      text.append('Read about ')
      const link = text.appendChild(document.createElement('a'))
      link.setAttribute('href', '/kitchens')
      link.textContent = 'kitchens'
      text.append(' here')
      const plain = component.appendChild(document.createElement('span'))
      plain.textContent = 'Not opted in'
      return { component, text, link, plain }
    }

    async function setUp(opts: { selected?: boolean, isReplay?: boolean, isEditing?: boolean, isModuleSelect?: boolean, cloning?: boolean } = {}) {
      const stackManager = makeStackManager({
        isPopulating: ref(true),
        resourceStack: ref(textStack),
        selectStackIndex: vi.fn(async () => opts.selected ?? true),
        isReplay: !!opts.isReplay,
        isModuleSelect: !!opts.isModuleSelect,
      })
      cwaState.cwa = makeCwa({ isEditing: opts.isEditing ?? true, navigationDisabled: true, stackManager })
      opts.cloning && useCloneMode(cwaState.cwa as Cwa).start('/component/source', 'Source')
      const wrapper = await mountManager()
      const { replayEditClick } = await import('#cwa/admin/editing/edit-on-click')
      const toRoot = (event: MouseEvent) => (wrapper.vm as any).clickHandler(event, 'page')
      document.body.addEventListener('click', toRoot)
      return { wrapper, stackManager, replayEditClick: vi.mocked(replayEditClick), stop: () => document.body.removeEventListener('click', toRoot) }
    }

    function press(target: Element, x: number, y: number) {
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: x, clientY: y, detail: 1 }))
    }

    function release(target: Element, x: number, y: number) {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y, detail: 1 })
      target.dispatchEvent(event)
      return event
    }

    afterEach(() => {
      document.body.innerHTML = ''
      window.getSelection()?.removeAllRanges()
    })

    test('one click on opted-in text selects the component and then replays the click at its point', async () => {
      const { text } = page()
      const { stackManager, replayEditClick, stop } = await setUp()

      press(text, 64, 18)
      release(text, 64, 18)
      await flushPromises()
      stop()

      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
      expect(replayEditClick).toHaveBeenCalledWith(stackManager, { start: { x: 64, y: 18 }, anchors: expect.any(Array) }, undefined, undefined)
    })

    describe('on a touch screen', () => {
      const held = () => document.querySelector('[data-cwa-keyboard-hold]')

      beforeEach(() => {
        const media = window.matchMedia
        vi.stubGlobal('matchMedia', (query: string) => query === '(pointer: coarse)' ? { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } : media.call(window, query))
      })

      afterEach(() => {
        vi.unstubAllGlobals()
      })

      test('a tap on opted-in text opens the keyboard during the tap itself, and the replay is given it', async () => {
        const { text } = page()
        const { replayEditClick, stop } = await setUp()

        press(text, 64, 18)
        release(text, 64, 18)
        expect(held()).toBe(document.activeElement)
        await flushPromises()
        stop()

        expect(replayEditClick).toHaveBeenCalledWith(expect.anything(), expect.anything(), undefined, { moveTo: expect.any(Function), handTo: expect.any(Function), typeInto: expect.any(Function), release: expect.any(Function) })
      })

      test('an editor that opened and took the focus during the tap, as a title does, keeps it, or it closes and the page scrolls twice', async () => {
        const { text, component } = page()
        const { replayEditClick, stop } = await setUp()
        const editor = document.createElement('span')
        editor.setAttribute('contenteditable', 'true')
        editor.tabIndex = 0
        text.addEventListener('click', () => {
          component.append(editor)
          editor.focus()
        })

        press(text, 64, 18)
        release(text, 64, 18)
        expect(held()).toBeNull()
        expect(document.activeElement).toBe(editor)
        await flushPromises()
        stop()
        expect(replayEditClick).toHaveBeenCalledWith(expect.anything(), expect.anything(), undefined, undefined)
      })

      test('an editor still open in another component does not count: the tapped text gets the keyboard', async () => {
        const { text } = page()
        const { stop } = await setUp()
        const other = document.body.appendChild(document.createElement('div')).appendChild(document.createElement('div'))
        other.setAttribute('contenteditable', 'true')
        other.tabIndex = 0
        other.focus()

        press(text, 64, 18)
        release(text, 64, 18)
        expect(held()).toBe(document.activeElement)
        await flushPromises()
        stop()
      })

      test('a selection that is refused lets the keyboard go', async () => {
        const { text } = page()
        const { stop } = await setUp({ selected: false })

        press(text, 64, 18)
        release(text, 64, 18)
        await flushPromises()
        stop()

        expect(held()).toBeNull()
      })

      test('text that will ask to switch between the page and the layout, and anything but opted-in text, opens no keyboard', async () => {
        const { text, plain } = page()
        const { stackManager, stop } = await setUp()

        press(plain, 64, 40)
        release(plain, 64, 40)
        expect(held()).toBeNull()

        stackManager.isEditingLayout.value = true
        press(text, 64, 18)
        release(text, 64, 18)
        expect(held()).toBeNull()
        await flushPromises()
        stop()
      })
    })

    test('a click outside opted-in text only selects', async () => {
      const { plain } = page()
      const { stackManager, replayEditClick, stop } = await setUp()

      press(plain, 64, 40)
      release(plain, 64, 40)
      await flushPromises()
      stop()

      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
      expect(replayEditClick).not.toHaveBeenCalled()
    })

    test('Cancel on the scope confirm replays nothing', async () => {
      const { text } = page()
      const { stackManager, replayEditClick, stop } = await setUp({ selected: false })

      press(text, 64, 18)
      release(text, 64, 18)
      await flushPromises()
      stop()

      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
      expect(replayEditClick).not.toHaveBeenCalled()
    })

    test('a drag over opted-in text lets the component select, as no text selection is left when its own click listener runs, and replays the range', async () => {
      const { component, text } = page()
      const { stackManager, replayEditClick, stop } = await setUp()
      const selectionWhenSelecting: boolean[] = []
      component.addEventListener('click', () => selectionWhenSelecting.push(window.getSelection()!.isCollapsed))

      press(text, 20, 18)
      window.getSelection()!.setBaseAndExtent(text.firstChild!, 1, text.lastChild!, 3)
      release(text, 140, 18)
      await flushPromises()
      stop()

      expect(selectionWhenSelecting).toEqual([true])
      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
      expect(replayEditClick).toHaveBeenCalledWith(stackManager, { start: { x: 20, y: 18 }, end: { x: 140, y: 18 }, anchors: expect.any(Array) }, undefined, undefined)
    })

    test('a link click in opted-in text opens the link menu, which is given the click point for its Edit', async () => {
      const { link } = page()
      const { wrapper, stackManager, replayEditClick, stop } = await setUp()

      press(link, 90, 18)
      const event = release(link, 90, 18)
      await flushPromises()
      stop()

      expect(event.defaultPrevented).toBe(true)
      expect(stackManager.selectStackIndex).not.toHaveBeenCalled()
      expect(replayEditClick).not.toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'LinkMenu' }).props()).toEqual({ stack: textStack, type: 'page', point: { x: 90, y: 18 }, link, edit: { start: { x: 90, y: 18 }, anchors: expect.any(Array) } })
    })

    test('a drag across a link opens no link menu, and selects and replays the range, with the link not followed', async () => {
      const { text, link } = page()
      const { wrapper, stackManager, replayEditClick, stop } = await setUp()

      press(link, 90, 18)
      window.getSelection()!.setBaseAndExtent(link.firstChild!, 2, text.lastChild!, 3)
      const event = release(link, 140, 18)
      await flushPromises()
      stop()

      expect(event.defaultPrevented).toBe(true)
      expect(wrapper.findComponent({ name: 'LinkMenu' }).exists()).toBe(false)
      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
      expect(replayEditClick).toHaveBeenCalledWith(stackManager, { start: { x: 90, y: 18 }, end: { x: 140, y: 18 }, anchors: expect.any(Array) }, undefined, undefined)
    })

    test.each([
      ['outside edit mode', { isEditing: false }],
      ['in clone mode', { cloning: true }],
    ])('%s a drag over opted-in text keeps its text selection and replays nothing', async (_name, opts) => {
      const { text } = page()
      const { replayEditClick, stop } = await setUp(opts)

      press(text, 20, 18)
      window.getSelection()!.setBaseAndExtent(text.firstChild!, 1, text.lastChild!, 3)
      release(text, 140, 18)
      await flushPromises()
      stop()

      expect(window.getSelection()!.isCollapsed).toBe(false)
      expect(replayEditClick).not.toHaveBeenCalled()
    })

    test('a click the module dispatches to select, as after adding a component, replays nothing', async () => {
      const { text } = page()
      const { stackManager, replayEditClick, stop } = await setUp({ isModuleSelect: true })

      release(text, 0, 0)
      await flushPromises()
      stop()

      expect(stackManager.selectStackIndex).toHaveBeenCalledWith(0, false)
      expect(replayEditClick).not.toHaveBeenCalled()
    })

    test.each([
      ['Chrome and Safari', { detail: 0 }],
      ['Firefox, which counts it as one click', { detail: 1, pointerType: '' }],
    ])('Enter on a focused link in opted-in text, a click with no pointer (%s), opens the link menu with no point for Edit to replay', async (_, event) => {
      const { link } = page()
      link.getBoundingClientRect = () => ({ left: 30, bottom: 64, top: 40, right: 90, width: 60, height: 24 }) as DOMRect
      const { wrapper, stop } = await setUp()

      link.dispatchEvent(new PointerEvent('click', { bubbles: true, cancelable: true, ...event }))
      await flushPromises()
      stop()

      expect(wrapper.findComponent({ name: 'LinkMenu' }).props('edit')).toBeUndefined()
    })

    test('the replayed click itself selects nothing and opens no link menu', async () => {
      const { link } = page()
      const { wrapper, stackManager, replayEditClick, stop } = await setUp({ isReplay: true })

      press(link, 90, 18)
      release(link, 90, 18)
      await flushPromises()
      stop()

      expect(stackManager.completeStack).not.toHaveBeenCalled()
      expect(stackManager.selectStackIndex).not.toHaveBeenCalled()
      expect(replayEditClick).not.toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'LinkMenu' }).exists()).toBe(false)
    })
  })

  describe('contextMenuHandler', () => {
    test('does nothing (closes) when not editing', async () => {
      const stackManager = makeStackManager({ isContextPopulating: ref(true) })
      cwaState.cwa = makeCwa({ isEditing: false, stackManager })
      const wrapper = await mountManager()

      const preventDefault = vi.fn()
      const evt = { clientX: 5, clientY: 5, preventDefault, target: document.createElement('div') } as unknown as MouseEvent
      ;(wrapper.vm as any).contextMenuHandler(evt, 'page')

      expect(preventDefault).not.toHaveBeenCalled()
      expect(stackManager.completeStack).not.toHaveBeenCalled()
    })

    test('does nothing when context is not populating', async () => {
      const stackManager = makeStackManager({ isContextPopulating: ref(false) })
      cwaState.cwa = makeCwa({ isEditing: true, stackManager })
      const wrapper = await mountManager()

      const preventDefault = vi.fn()
      const evt = { clientX: 5, clientY: 5, preventDefault, target: document.createElement('div') } as unknown as MouseEvent
      ;(wrapper.vm as any).contextMenuHandler(evt, 'page')

      expect(preventDefault).not.toHaveBeenCalled()
      expect(stackManager.completeStack).not.toHaveBeenCalled()
    })

    test('opens the context menu when editing and context populating', async () => {
      const stackManager = makeStackManager({ isContextPopulating: ref(true) })
      cwaState.cwa = makeCwa({ isEditing: true, hasRole: true, stackManager })
      const wrapper = await mountManager()

      const preventDefault = vi.fn()
      const evt = { clientX: 20, clientY: 30, preventDefault, target: document.createElement('div') } as unknown as MouseEvent
      ;(wrapper.vm as any).contextMenuHandler(evt, 'page')

      await nextTick()
      expect(preventDefault).toHaveBeenCalled()
      expect(stackManager.completeStack).toHaveBeenCalledWith({ clickTarget: evt.target }, true, 'page')
      expect(wrapper.findComponent({ name: 'ResourceManagerContextMenu' }).props('modelValue')).toBe(true)
      expect(wrapper.findComponent({ name: 'ResourceManagerContextMenu' }).props('point')).toEqual({ x: 20, y: 30, key: expect.any(Number) })
    })

    test('a right-click elsewhere while open reopens the menu at the new point, as a new menu (#461)', async () => {
      const stackManager = makeStackManager({ isContextPopulating: ref(true) })
      cwaState.cwa = makeCwa({ isEditing: true, hasRole: true, stackManager })
      const wrapper = await mountManager()
      const menu = () => wrapper.findComponent({ name: 'ResourceManagerContextMenu' })

      ;(wrapper.vm as any).contextMenuHandler({ clientX: 20, clientY: 30, preventDefault: vi.fn(), target: document.createElement('div') }, 'page')
      await nextTick()
      const first = menu().props('point')
      ;(wrapper.vm as any).contextMenuHandler({ clientX: 200, clientY: 300, preventDefault: vi.fn(), target: document.createElement('div') }, 'page')
      await nextTick()

      expect(menu().props('modelValue')).toBe(true)
      expect(menu().props('point')).toEqual({ x: 200, y: 300, key: expect.any(Number) })
      expect(menu().props('point').key).not.toBe(first.key)
    })

    test.each(['page', 'layout'] as const)('a right-click on empty %s space, with no component, position or group under it, leaves the browser\'s menu and opens nothing (#461)', async (type) => {
      const contextStack = ref<{ iri: string }[]>([])
      const stackManager = makeStackManager({ isContextPopulating: ref(true), contextStack })
      stackManager.completeStack.mockImplementation(() => {
        contextStack.value = contextStack.value.length ? [{ iri: type === 'page' ? '/_/pages/home' : '/_/layouts/main' }] : [{ iri: '/component/1' }]
      })
      cwaState.cwa = makeCwa({ isEditing: true, hasRole: true, stackManager })
      const wrapper = await mountManager()
      const menu = () => wrapper.findComponent({ name: 'ResourceManagerContextMenu' })
      ;(wrapper.vm as any).contextMenuHandler({ clientX: 20, clientY: 30, preventDefault: vi.fn(), target: document.createElement('div') }, type)
      await nextTick()
      expect(menu().props('modelValue')).toBe(true)

      const preventDefault = vi.fn()
      ;(wrapper.vm as any).contextMenuHandler({ clientX: 400, clientY: 300, preventDefault, target: document.createElement('div') }, type)
      await nextTick()

      expect(stackManager.completeStack).toHaveBeenLastCalledWith({ clickTarget: expect.any(HTMLElement) }, true, type)
      expect(preventDefault).not.toHaveBeenCalled()
      expect(menu().props('modelValue')).toBe(false)
    })

    test('closes when the same position is clicked again while open (showDefaultContext)', async () => {
      const stackManager = makeStackManager({ isContextPopulating: ref(true) })
      cwaState.cwa = makeCwa({ isEditing: true, hasRole: true, stackManager })
      const wrapper = await mountManager()

      const evt = { clientX: 20, clientY: 30, preventDefault: vi.fn(), target: document.createElement('div') } as unknown as MouseEvent
      ;(wrapper.vm as any).contextMenuHandler(evt, 'page')
      await nextTick()
      expect(wrapper.findComponent({ name: 'ResourceManagerContextMenu' }).props('modelValue')).toBe(true)

      const evt2 = { clientX: 22, clientY: 31, preventDefault: vi.fn(), target: document.createElement('div') } as unknown as MouseEvent
      ;(wrapper.vm as any).contextMenuHandler(evt2, 'page')
      await nextTick()
      expect(wrapper.findComponent({ name: 'ResourceManagerContextMenu' }).props('modelValue')).toBe(false)
    })
  })

  describe('contextMenuHandler in clone mode', () => {
    test('a right-click never selects or opens the CWA menu, and leaves the browser menu', async () => {
      const stackManager = makeStackManager({ isContextPopulating: ref(true) })
      cwaState.cwa = makeCwa({ isEditing: true, hasRole: true, stackManager })
      useCloneMode(cwaState.cwa as Cwa).start('/component/source', 'Source')
      const wrapper = await mountManager()

      const preventDefault = vi.fn()
      const evt = { clientX: 20, clientY: 30, preventDefault, target: document.createElement('div') } as unknown as MouseEvent
      ;(wrapper.vm as any).contextMenuHandler(evt, 'layout')
      await nextTick()

      expect(preventDefault).not.toHaveBeenCalled()
      expect(stackManager.completeStack).not.toHaveBeenCalled()
      expect(stackManager.resetStack).toHaveBeenCalledWith(true)
      expect(stackManager.selectStackIndex).not.toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'ResourceManagerContextMenu' }).props('modelValue')).toBe(false)
    })
  })

  describe('closeContextMenu', () => {
    test('sets isOpen false and completes stack with undefined type as context', async () => {
      const stackManager = makeStackManager()
      cwaState.cwa = makeCwa({ stackManager })
      const wrapper = await mountManager()

      const evt = { target: document.createElement('div') } as unknown as MouseEvent
      ;(wrapper.vm as any).closeContextMenu(evt)

      expect(stackManager.completeStack).toHaveBeenCalledWith({ clickTarget: evt.target }, true, undefined)
    })
  })

  describe('currentStackItem watcher', () => {
    test('resets tabs and updates currentManagerTabs when the stack item changes to a non-equivalent iri', async () => {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [{ name: 'X', render: () => null }] }),
      })
      const cwa = makeCwa({ stackManager })
      cwa.resources.isIriPublishableEquivalent = vi.fn(() => false)
      cwaState.cwa = cwa
      await mountManager()

      resolverState.allMeta.value = [{ component: 'x' }]
      stackManager.currentStackItem.value = { iri: '/component/2', managerTabs: [{ name: 'Y', render: () => null }] }
      await nextTick()

      expect(resolverState.allMeta.value).toEqual([])
      expect(resolverState.ops.components.value).toEqual([{ name: 'Y', render: expect.any(Function) }])
    })

    test('does not reset when old and new iri are publishable-equivalent', async () => {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1', managerTabs: [{ name: 'X', render: () => null }] }),
      })
      const cwa = makeCwa({ stackManager })
      cwa.resources.isIriPublishableEquivalent = vi.fn(() => true)
      cwaState.cwa = cwa
      await mountManager()

      resolverState.allMeta.value = [{ component: 'x' }]
      stackManager.currentStackItem.value = { iri: '/component/1-draft', managerTabs: [{ name: 'Y', render: () => null }] }
      await nextTick()

      expect(resolverState.allMeta.value).toEqual([{ component: 'x' }])
    })
  })

  describe('useDataResolver wiring', () => {
    test('propsValidator returns true only when iri is present', async () => {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1' }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      await mountManager()

      const { propsValidator } = resolverState.ops
      expect(propsValidator({ iri: '/component/1' })).toBe(true)
      expect(propsValidator({ iri: undefined })).toBe(false)
    })

    test('resolver props track the current stack item iri', async () => {
      const stackManager = makeStackManager({
        showManager: ref(true),
        currentStackItem: ref({ iri: '/component/1' }),
      })
      cwaState.cwa = makeCwa({ stackManager })
      await mountManager()

      expect(resolverState.ops.props.value).toEqual({ iri: '/component/1' })
      stackManager.currentStackItem.value = { iri: '/component/9' }
      await nextTick()
      expect(resolverState.ops.props.value).toEqual({ iri: '/component/9' })
    })
  })

  describe('lifecycle listeners', () => {
    test('registers and removes the resize listener', async () => {
      const addSpy = vi.spyOn(window, 'addEventListener')
      const removeSpy = vi.spyOn(window, 'removeEventListener')
      const cwa = makeCwa()
      cwaState.cwa = cwa
      const wrapper = await mountManager()

      expect(addSpy).toHaveBeenCalledWith('resize', cwa.admin.emitRedraw, false)
      expect(addSpy).toHaveBeenCalledWith('mousedown', expect.any(Function))

      wrapper.unmount()
      expect(removeSpy).toHaveBeenCalledWith('resize', cwa.admin.emitRedraw)
    })

    test('returning to the window redraws the outlines, while mounted', async () => {
      const cwa = makeCwa()
      cwaState.cwa = cwa
      const wrapper = await mountManager()
      vi.mocked(cwa.admin.emitRedraw).mockClear()

      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
      expect(cwa.admin.emitRedraw).toHaveBeenCalledTimes(2)

      wrapper.unmount()
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
      expect(cwa.admin.emitRedraw).toHaveBeenCalledTimes(2)
    })
  })

  test('<html> carries data-cwa-editing only in edit mode and while the manager is mounted, so an app\'s CSS can hide a chat widget while editing (#541)', async () => {
    const cwa = makeCwa({ hasRole: true })
    const editing = ref(false)
    Object.defineProperty(cwa.admin, 'isEditing', { get: () => editing.value })
    cwaState.cwa = cwa
    const marked = () => document.documentElement.hasAttribute('data-cwa-editing')
    const wrapper = await mountManager()
    expect(marked()).toBe(false)

    editing.value = true
    await nextTick()
    expect(marked()).toBe(true)
    editing.value = false
    await nextTick()
    expect(marked()).toBe(false)

    editing.value = true
    await nextTick()
    wrapper.unmount()
    expect(marked()).toBe(false)
  })

  describe('long press (#461)', () => {
    test('a long touch press on the page is a right-click while the manager is mounted, and not after', async () => {
      cwaState.cwa = makeCwa({ hasRole: true, isEditing: true })
      const wrapper = await mountManager()
      const target = document.createElement('p')
      document.body.append(target)
      const contextMenus = vi.fn()
      target.addEventListener('contextmenu', contextMenus)
      vi.useFakeTimers()
      try {
        const press = () => {
          const down = new MouseEvent('pointerdown', { clientX: 30, clientY: 40, bubbles: true })
          Object.defineProperties(down, { pointerType: { value: 'touch' }, pointerId: { value: 1 } })
          target.dispatchEvent(down)
          vi.advanceTimersByTime(500)
          target.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
          vi.advanceTimersByTime(1000)
        }
        press()
        expect(contextMenus).toHaveBeenCalledTimes(1)
        expect(contextMenus.mock.calls[0]![0]).toMatchObject({ clientX: 30, clientY: 40 })

        wrapper.unmount()
        press()
        expect(contextMenus).toHaveBeenCalledTimes(1)
      }
      finally {
        vi.useRealTimers()
        target.remove()
      }
    })

    test('a long press is a right-click only while editing, so outside edit mode the browser keeps its own touch menu', async () => {
      const cwa = makeCwa({ hasRole: true })
      const editing = ref(false)
      Object.defineProperty(cwa.admin, 'isEditing', { get: () => editing.value })
      cwaState.cwa = cwa
      const wrapper = await mountManager()
      const target = document.createElement('p')
      document.body.append(target)
      const contextMenus = vi.fn()
      target.addEventListener('contextmenu', contextMenus)
      vi.useFakeTimers()
      try {
        const press = () => {
          const down = new MouseEvent('pointerdown', { clientX: 30, clientY: 40, bubbles: true })
          Object.defineProperties(down, { pointerType: { value: 'touch' }, pointerId: { value: 1 } })
          target.dispatchEvent(down)
          vi.advanceTimersByTime(500)
          target.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
          vi.advanceTimersByTime(1000)
        }
        press()
        expect(contextMenus).not.toHaveBeenCalled()

        editing.value = true
        await nextTick()
        press()
        expect(contextMenus).toHaveBeenCalledTimes(1)

        editing.value = false
        await nextTick()
        press()
        expect(contextMenus).toHaveBeenCalledTimes(1)
        wrapper.unmount()
      }
      finally {
        vi.useRealTimers()
        target.remove()
      }
    })
  })
})

describe('ResourceManager on a short screen (#659)', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function screen(short: boolean) {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: short && query === SHORT_SCREEN_QUERY, media: query, addEventListener() {}, removeEventListener() {} })))
  }

  async function openBar(short: boolean) {
    screen(short)
    const component = document.createElement('div')
    component.setAttribute('tabindex', '0')
    document.body.append(component)
    const stackManager = makeStackManager({
      showManager: ref(true),
      currentStackItem: ref({ iri: '/component/1', domElements: ref([component]), managerTabs: [{ name: 'FieldTab', render: () => h('div') }] }),
    })
    cwaState.cwa = makeCwa({ stackManager, isEditing: true })
    const wrapper = await mountManager(document.body)
    resolverState.allMeta.value = [{ name: 'Content', fields: [] }]
    await nextTick()
    await nextTick()
    return { wrapper, stackManager, component, bars: useOneBar(cwaState.cwa) }
  }

  const tab = (wrapper: Awaited<ReturnType<typeof mountManager>>) => wrapper.find('[data-testid="manager-tab-button"]')
  const holder = (wrapper: Awaited<ReturnType<typeof mountManager>>) => wrapper.get(`[id="${tab(wrapper).attributes('aria-controls')}"]`)
  const spacerHeight = (wrapper: Awaited<ReturnType<typeof mountManager>>) => (wrapper.get('#cwa-manager-spacer').element as HTMLElement).style.height

  test('the open bar has a tab that tucks it down to make room for the header, and the header\'s tab brings the bar back', async () => {
    const { wrapper, bars, component } = await openBar(true)

    expect(tab(wrapper).element.tagName).toBe('BUTTON')
    expect(tab(wrapper).attributes('aria-label')).toBe('Settings bar')
    expect(tab(wrapper).attributes('aria-expanded')).toBe('true')
    expect(holder(wrapper).attributes('inert')).toBeUndefined()
    expect(spacerHeight(wrapper)).toBe('100px')
    expect(bars.headerTucked.value).toBe(true)

    await tab(wrapper).trigger('click')
    await nextTick()
    expect(tab(wrapper).attributes('aria-expanded')).toBe('false')
    expect(holder(wrapper).attributes('inert')).toBeDefined()
    expect(wrapper.get('[data-testid="manager-bar"]').classes()).toContain('cwa:translate-y-full')
    expect(spacerHeight(wrapper)).toBe('0px')
    expect(bars.headerTucked.value).toBe(false)
    expect(cwaState.cwa.admin.emitRedraw).toHaveBeenCalled()
    expect(await axe(wrapper.get('[data-testid="manager-bar"]').element as HTMLElement)).toHaveNoViolations()

    bars.show('manager')
    await nextTick()
    expect(tab(wrapper).attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('[data-testid="manager-bar"]').classes()).not.toContain('cwa:translate-y-full')
    expect(spacerHeight(wrapper)).toBe('100px')
    component.remove()
  })

  test('selecting something else while the header shows brings the bar back; a draft swap of the same resource does not', async () => {
    const { stackManager, bars, component } = await openBar(true)
    bars.show('header')

    cwaState.cwa.resources.isIriPublishableEquivalent.mockReturnValueOnce(true)
    stackManager.currentStackItem.value = { iri: '/component/1?draft', managerTabs: [] }
    await nextTick()
    expect(bars.managerTucked.value).toBe(true)

    stackManager.currentStackItem.value = { iri: '/component/2', managerTabs: [] }
    await nextTick()
    expect(bars.managerTucked.value).toBe(false)
    component.remove()
  })

  test('F6 from the page brings a tucked bar back and focuses its selected tab', async () => {
    const { wrapper, bars, component } = await openBar(true)
    bars.show('header')
    await nextTick()

    component.focus()
    const event = new KeyboardEvent('keydown', { key: 'F6', bubbles: true, cancelable: true })
    component.dispatchEvent(event)
    await nextTick()
    await nextTick()

    expect(event.defaultPrevented).toBe(true)
    expect(bars.managerTucked.value).toBe(false)
    expect(document.activeElement?.textContent).toBe('Content')
    wrapper.unmount()
    component.remove()
  })

  test('nothing changes at a normal height', async () => {
    const { wrapper, component } = await openBar(false)

    expect(tab(wrapper).exists()).toBe(false)
    expect(wrapper.find('[inert]').exists()).toBe(false)
    expect(spacerHeight(wrapper)).toBe('100px')
    component.remove()
  })
})

describe('ResourceManager keeps focus clear of the bar (#657)', () => {
  const html = () => document.documentElement.style

  beforeEach(() => {
    html().removeProperty('scroll-padding-bottom')
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.dataset.testid === 'manager-tab-button' ? 24 : 100
    })
  })

  afterEach(() => {
    html().removeProperty('scroll-padding-bottom')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  async function openBar(short: boolean) {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: short && query === SHORT_SCREEN_QUERY, media: query, addEventListener() {}, removeEventListener() {} })))
    const stackManager = makeStackManager({
      showManager: ref(true),
      currentStackItem: ref({ iri: '/component/1', managerTabs: [{ name: 'FieldTab', render: () => h('div') }] }),
    })
    cwaState.cwa = makeCwa({ stackManager, isEditing: true })
    const wrapper = await mountManager()
    resolverState.allMeta.value = [{ name: 'Content', fields: [] }]
    await nextTick()
    await nextTick()
    return { wrapper, stackManager, bars: useOneBar(cwaState.cwa) }
  }

  test('while the bar shows, the browser scrolls a focused element clear of it, by the height the bar\'s spacer takes', async () => {
    const { wrapper } = await openBar(false)

    expect((wrapper.get('#cwa-manager-spacer').element as HTMLElement).style.height).toBe('100px')
    expect(html().scrollPaddingBottom).toBe('100px')
  })

  test('while the bar is tucked on a short screen, only its tab is kept clear', async () => {
    const { bars } = await openBar(true)

    bars.show('header')
    await nextTick()
    expect(html().scrollPaddingBottom).toBe('24px')

    bars.show('manager')
    await nextTick()
    expect(html().scrollPaddingBottom).toBe('100px')
  })

  test('closing the bar or unmounting the manager (sign-out) gives back the app\'s own padding', async () => {
    html().setProperty('scroll-padding-bottom', '2rem')
    const { wrapper, stackManager } = await openBar(false)
    expect(html().scrollPaddingBottom).toBe('100px')

    stackManager.showManager.value = false
    await nextTick()
    expect(html().scrollPaddingBottom).toBe('2rem')

    stackManager.showManager.value = true
    await nextTick()
    await nextTick()
    expect(html().scrollPaddingBottom).toBe('100px')

    wrapper.unmount()
    expect(html().scrollPaddingBottom).toBe('2rem')
  })
})
