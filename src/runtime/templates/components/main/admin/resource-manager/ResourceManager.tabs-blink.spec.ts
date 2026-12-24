// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, createApp, markRaw, ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'
import type Cwa from '#cwa/cwa'
import ManagerTabsResolver from '#cwa/admin/manager-tabs-resolver'
import { CwaResourceTypes } from '#cwa/resources/resource-utils'
import { CwaServices } from '#cwa/cwa-services'
import { fakeAdmin } from '../../../../../../../test/utils/fake-admin'

enableAutoUnmount(afterEach)

const realApp = createApp({ render: () => null })
const nuxtApp = vi.hoisted(() => ({ app: null as any }))

vi.mock('#cwa/composables/internal/transitions', () => ({
  useTransitions: () => ({ slideUp: {} }),
}))

vi.mock('#app/nuxt', async importOriginal => ({
  ...await importOriginal<typeof import('#app/nuxt')>(),
  useNuxtApp: () => nuxtApp.app,
}))
mockNuxtImport('useNuxtApp', () => () => nuxtApp.app)

const cwaState = vi.hoisted(() => ({ cwa: null as any }))
mockNuxtImport('useCwa', () => () => cwaState.cwa)
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => cwaState.cwa }))

const tabModule = vi.hoisted(() => async (name: string) => {
  const { defineComponent, h, inject, onMounted, ref } = await import('vue')
  const { useCwaResourceManagerTab } = await import('#cwa/composables/cwa-resource-manager-tab')
  const { managerTabMountedKey } = await import('#cwa/templates/components/core/ui/field-keys')
  return {
    __esModule: true,
    default: defineComponent({
      setup(_props, { expose }) {
        const { exposeMeta, iri } = useCwaResourceManagerTab({ name })
        expose(exposeMeta)
        const row = ref<HTMLElement>()
        const register = inject(managerTabMountedKey, undefined)
        onMounted(() => register?.(row.value!))
        return () => h('div', { 'ref': row, 'data-testid': 'tab-content' }, `${name} ${iri.value}`)
      },
    }),
  }
})

vi.mock('#cwa/templates/components/main/admin/resource-manager/_tabs/Info.vue', () => tabModule('Info'))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_tabs/component/Ui.vue', () => tabModule('Ui'))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_tabs/component/Order.vue', () => tabModule('Order'))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_tabs/component/History.vue', () => tabModule('History'))

function stackItem(iri: string) {
  const resource = { data: { '@id': iri, '@type': 'HtmlContent', '_metadata': { persisted: true } } }
  return {
    iri,
    displayName: 'Rich text',
    domElements: ref([]),
    managerTabs: markRaw(new ManagerTabsResolver().resolve({ resourceType: CwaResourceTypes.COMPONENT, resource } as any)),
  }
}

const publishable: Record<string, string> = { '/component/1': '/component/1-draft', '/component/1-draft': '/component/1' }

function makeCwa() {
  const stackManager = {
    currentStackItem: ref<any>(undefined),
    showManager: ref(true),
    isContextPopulating: ref(true),
    isPopulating: ref(false),
    completeStack: vi.fn(),
    selectStackIndex: vi.fn(),
    restorePreviousStack: vi.fn(),
    resetStack: vi.fn(),
    isEditingLayout: ref(false),
    resourceStack: ref([]),
    contextStack: ref([]),
    currentIri: computed(() => stackManager.currentStackItem.value?.iri),
    getState: vi.fn(),
    setState: vi.fn(),
    getClosestStackItemByType: vi.fn(),
  }
  return {
    services: new CwaServices(),
    navigationDisabled: true,
    resourcesManager: { isBusy: () => false },
    admin: { isEditing: true, resourceStackManager: stackManager, ...fakeAdmin().admin },
    auth: { user: { '@id': '/_/users/admin' }, hasRole: vi.fn(() => true), isAdmin: computed(() => true), canEdit: computed(() => true) },
    resources: {
      displayPageIri: { value: undefined },
      isDynamicPage: { value: false },
      pageDataIriOf: () => ({ value: undefined }),
      isIriPublishableEquivalent: vi.fn((a: string, b: string) => publishable[a] === b),
      getResource: vi.fn(() => ({ value: undefined })),
    },
  }
}

async function mountManager() {
  const { default: ResourceManager } = await import('./ResourceManager.vue')
  return mount(ResourceManager, {
    global: {
      stubs: {
        ResourceLoadingIndicator: true,
        ResourceManagerContextMenu: true,
        ResourceManagerCtaButton: true,
        BarSummary: true,
        ComponentUsageBadge: true,
        SharedInstancesHighlight: true,
        PeerOutlines: true,
        DraftMarkers: true,
        HoverOutline: true,
        AddComponentDialog: true,
        Transition: false,
      },
    },
  })
}

type Manager = Awaited<ReturnType<typeof mountManager>>

function shown(wrapper: Manager) {
  return {
    tabs: wrapper.findAll('[role="tab"]').map(tab => tab.text()),
    content: wrapper.find('[data-testid="tab-content"]').exists() ? wrapper.get('[data-testid="tab-content"]').text() : undefined,
  }
}

async function nextFrame() {
  vi.advanceTimersByTime(16)
  await flushPromises()
}

async function framesWhile(wrapper: Manager, count: number) {
  const frames = []
  for (let i = 0; i < count; i++) {
    await nextFrame()
    frames.push(shown(wrapper))
  }
  return frames
}

describe('ResourceManager keeps its tabs while the selection is rebuilt (#642)', { timeout: 30000 }, () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    nuxtApp.app = { vueApp: realApp }
    cwaState.cwa = makeCwa()
  })

  afterEach(() => {
    useCloneMode(cwaState.cwa as Cwa).end()
    vi.useRealTimers()
  })

  async function selected(iri: string) {
    const wrapper = await mountManager()
    cwaState.cwa.admin.resourceStackManager.currentStackItem.value = stackItem(iri)
    await vi.waitFor(async () => {
      await nextFrame()
      expect(shown(wrapper)).toEqual({ tabs: ['Info', 'Ui', 'Order', 'History'], content: `Info ${iri}` })
    }, { timeout: 10000 })
    return wrapper
  }

  test('a click that rebuilds the stack for the selected component never hides the tab row or the shown tab', async () => {
    const wrapper = await selected('/component/1')

    cwaState.cwa.admin.resourceStackManager.currentStackItem.value = stackItem('/component/1')

    expect(await framesWhile(wrapper, 4)).toEqual(Array(4).fill({ tabs: ['Info', 'Ui', 'Order', 'History'], content: 'Info /component/1' }))
  })

  test('a click that rebuilds the stack for the selected component keeps the tab the admin chose', async () => {
    const wrapper = await selected('/component/1')
    await wrapper.findAll('[role="tab"]')[2]!.trigger('click')
    await nextFrame()
    expect(shown(wrapper).content).toBe('Order /component/1')

    cwaState.cwa.admin.resourceStackManager.currentStackItem.value = stackItem('/component/1')

    expect((await framesWhile(wrapper, 4)).map(frame => frame.content)).toEqual(Array(4).fill('Order /component/1'))
  })

  test('the selection moving from the live component to its draft never hides the tab row or the shown tab', async () => {
    const wrapper = await selected('/component/1')

    cwaState.cwa.admin.resourceStackManager.currentStackItem.value = stackItem('/component/1-draft')
    const frames = await framesWhile(wrapper, 4)

    expect(frames.every(frame => frame.tabs.join() === 'Info,Ui,Order,History' && frame.content?.startsWith('Info /component/1'))).toBe(true)
    expect(frames.at(-1)).toEqual({ tabs: ['Info', 'Ui', 'Order', 'History'], content: 'Info /component/1-draft' })
  })

  test('selecting another component, as after "Edit the shared layout?", shows its tabs from the first frame', async () => {
    const wrapper = await selected('/component/1')

    cwaState.cwa.admin.resourceStackManager.currentStackItem.value = stackItem('/component/2')

    expect(await framesWhile(wrapper, 4)).toEqual(Array(4).fill({ tabs: ['Info', 'Ui', 'Order', 'History'], content: 'Info /component/2' }))
  })
})
