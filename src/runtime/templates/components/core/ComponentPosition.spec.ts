// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount, shallowMount } from '@vue/test-utils'
import { computed, createApp, defineComponent, h, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import * as cwaComposable from '../../../composables/cwa'
import * as cwaResourceComposables from '../../../composables/cwa-resource'
import * as cwaResourceManageableComposable from '../../../composables/internal/cwa-resource-manageable'
import ComponentPosition from './ComponentPosition.vue'
import ResourceLoader from './ResourceLoader.vue'
import { ResourcesManager } from '#cwa/resources/resources-manager'
import { Resources } from '#cwa/resources/resources'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import { ErrorStore } from '#cwa/storage/stores/error/error-store'
import { CwaResourceApiStatuses } from '#cwa/storage/stores/resources/state'

const placeholderModule = vi.hoisted(() => ({ loads: 0 }))

vi.mock('./ComponentPlaceholder.vue', () => {
  placeholderModule.loads++
  return {
    __esModule: true,
    default: defineComponent({
      name: 'ComponentPlaceholder',
      props: ['iri', 'name'],
      setup: () => () => h('div', { class: 'placeholder' }),
    }),
  }
})

const mockComponentIri = 'test'
const draftOnlyIri = '/component/html_contents/draft-only'

function createWrapper({ isAdmin = false, isEditing = false, positionData = { 'component': mockComponentIri, '@id': '/position-iri' } as any, resolvedComponentIri = positionData?.component as string | undefined, mountFn = shallowMount } = {}) {
  // @ts-expect-error
  vi.spyOn(cwaResourceComposables, 'useCwaResource').mockImplementation(() => ({
    getResource: vi.fn(() => ref({ data: positionData })),
  }))
  vi.spyOn(cwaResourceManageableComposable, 'useCwaResourceManageable').mockImplementation(() => ({}))

  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    auth: {
      canEdit: computed(() => isAdmin),
    },
    admin: {
      isEditing,
      resourceStackManager: { currentIri: ref(undefined) },
    },
    resources: {
      positionComponentIri: vi.fn(() => computed(() => resolvedComponentIri)),
      findPublishedComponentIri: vi.fn((iri?: string) => ref(iri === draftOnlyIri ? undefined : iri)),
      findDraftComponentIri: vi.fn((iri?: string) => ref(iri === draftOnlyIri ? draftOnlyIri : undefined)),
      getResource: vi.fn(() => undefined),
    },
    resourcesManager: {
      addResourceEvent: ref(undefined),
    },
  }))

  return mountFn(ComponentPosition, {
    props: {
      iri: '/position-iri',
    },
  })
}

describe('ComponentPosition', () => {
  describe('the placeholder module', () => {
    test('is not loaded by a visitor\'s position, so it stays out of the visitor\'s page chunks (#382)', async () => {
      createWrapper({ isAdmin: false, positionData: { '@id': '/position-iri' } })
      createWrapper({ isAdmin: false })
      await flushPromises()
      expect(placeholderModule.loads).toBe(0)
    })

    test('is loaded and rendered when an admin in edit mode sees a position with no component', async () => {
      const wrapper = createWrapper({ isAdmin: true, isEditing: true, positionData: { '@id': '/position-iri' }, mountFn: mount })
      await vi.dynamicImportSettled()
      await flushPromises()
      expect(placeholderModule.loads).toBe(1)
      expect(wrapper.find('.placeholder').exists()).toBe(true)
    })
  })

  test('should display ResourceLoader component with componentIri', () => {
    const wrapper = createWrapper()
    const child = wrapper.findComponent({ name: 'ResourceLoader' })
    const { iri, componentPrefix } = child.props()

    expect(iri).toEqual(mockComponentIri)
    expect(componentPrefix).toEqual('CwaComponent')
  })

  describe('placeholder when the position has no component', () => {
    const noComponent = { '@id': '/position-iri' }

    test('is NOT rendered for a non-admin', () => {
      const wrapper = createWrapper({ isAdmin: false, positionData: noComponent })
      expect(wrapper.findComponent({ name: 'ComponentPlaceholder' }).exists()).toBe(false)
      expect(wrapper.findComponent({ name: 'ResourceLoader' }).exists()).toBe(false)
    })

    test('is rendered for an admin in edit mode', () => {
      const wrapper = createWrapper({ isAdmin: true, isEditing: true, positionData: noComponent })
      expect(wrapper.findComponent({ name: 'ComponentPlaceholder' }).exists()).toBe(true)
    })

    test('is NOT rendered for an admin outside edit mode, who sees what a visitor sees', () => {
      const wrapper = createWrapper({ isAdmin: true, positionData: noComponent })
      expect(wrapper.findComponent({ name: 'ComponentPlaceholder' }).exists()).toBe(false)
      expect(wrapper.findComponent({ name: 'ResourceLoader' }).exists()).toBe(false)
    })

    test('a position whose component is only a draft shows nothing to an admin outside edit mode, and the draft in edit mode', () => {
      const draftOnly = { 'component': draftOnlyIri, '@id': '/position-iri' }
      const viewing = createWrapper({ isAdmin: true, positionData: draftOnly })
      expect(viewing.findComponent({ name: 'ComponentPlaceholder' }).exists()).toBe(false)
      expect(viewing.findComponent({ name: 'ResourceLoader' }).exists()).toBe(false)

      const editing = createWrapper({ isAdmin: true, isEditing: true, positionData: draftOnly })
      expect(editing.findComponent({ name: 'ComponentPlaceholder' }).exists()).toBe(false)
      expect(editing.findComponent({ name: 'ResourceLoader' }).props('iri')).toBe(draftOnlyIri)
    })

    test('is NOT rendered for a signed-in non-admin, even with edit mode on', () => {
      const wrapper = createWrapper({ isAdmin: false, isEditing: true, positionData: noComponent })
      expect(wrapper.findComponent({ name: 'ComponentPlaceholder' }).exists()).toBe(false)
    })

    test('a draft-only position shows nothing to a visitor', () => {
      const wrapper = createWrapper({ isAdmin: false, positionData: { 'component': draftOnlyIri, '@id': '/position-iri' } })
      expect(wrapper.findComponent({ name: 'ComponentPlaceholder' }).exists()).toBe(false)
      expect(wrapper.findComponent({ name: 'ResourceLoader' }).exists()).toBe(false)
    })

    test('is not rendered for an admin when the component resolves', () => {
      const wrapper = createWrapper({ isAdmin: true })
      expect(wrapper.findComponent({ name: 'ComponentPlaceholder' }).exists()).toBe(false)
      expect(wrapper.findComponent({ name: 'ResourceLoader' }).exists()).toBe(true)
    })
  })

  test('renders the component resolved for the displayed page, not the stored one from another path (#368)', () => {
    const wrapper = createWrapper({
      positionData: { '@id': '/position-iri', 'pageDataProperty': 'htmlContent', 'component': '/component/html_contents/previous-article' },
      resolvedComponentIri: '/component/html_contents/this-article',
    })
    expect(wrapper.findComponent({ name: 'ResourceLoader' }).props('iri')).toBe('/component/html_contents/this-article')
  })

  describe('snapshots', () => {
    test('should match snapshot with ResourceLoader component with componentIri', () => {
      const wrapper = createWrapper()
      expect(wrapper.element).toMatchSnapshot()
    })
  })

  describe('a static position whose component the API leaves out for a visitor (#492)', () => {
    const positionIri = '/_/component_positions/p1'

    afterEach(() => {
      vi.restoreAllMocks()
    })

    async function renderThroughGroupLoader(isAdmin: boolean, isEditing = false) {
      setActivePinia(createPinia())
      const resourcesStoreDef = new ResourcesStore('cwa')
      const resources = new Resources(resourcesStoreDef, new FetcherStore('cwa'))
      const store = resourcesStoreDef.useStore()
      store.saveResource({ resource: { '@id': positionIri, '@type': 'ComponentPosition', '_metadata': { persisted: true } } as never })
      store.setResourceFetchStatus({ iri: positionIri, isComplete: true })
      expect(store.current.byId[positionIri]?.apiState.status).toBe(CwaResourceApiStatuses.SUCCESS)
      // @ts-expect-error
      vi.spyOn(cwaResourceComposables, 'useCwaResource').mockImplementation(() => ({
        getResource: vi.fn(() => computed(() => store.current.byId[positionIri])),
      }))
      vi.spyOn(cwaResourceManageableComposable, 'useCwaResourceManageable').mockImplementation(() => ({}) as never)
      vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
        auth: { isAdmin: computed(() => isAdmin), canEdit: computed(() => isAdmin), user: isAdmin ? { roles: [] } : undefined, signedIn: ref(isAdmin) },
        admin: { isEditing, resourceStackManager: { currentIri: ref(undefined) } },
        resources,
        resourcesManager: { addResourceEvent: ref(undefined) },
        fetchResource: vi.fn(),
        isStaticRender: false,
      }) as never)
      const warn = vi.spyOn(console, 'warn')

      const wrapper = mount(defineComponent({
        setup: () => () => h(ResourceLoader, { 'iri': positionIri, 'uiComponent': ComponentPosition, 'class': 'nested', 'data-sort-value': 1 }),
      }))
      await new Promise(resolve => setTimeout(resolve, 30))
      await vi.dynamicImportSettled()
      await flushPromises()
      return { wrapper, warn }
    }

    test('renders only its comment anchors for a non-admin: no loader, spinner, placeholder or Vue warning', async () => {
      const { wrapper, warn } = await renderThroughGroupLoader(false)

      expect(wrapper.findComponent(ComponentPosition).exists()).toBe(true)
      expect(wrapper.findAllComponents(ResourceLoader)).toHaveLength(1)
      expect(wrapper.find('.placeholder').exists()).toBe(false)
      expect(wrapper.html()).toMatch(/<!--cwa-start-->[\s\S]*<!--cwa-end-->/)
      expect(wrapper.html().replace(/<!--[\s\S]*?-->/g, '').trim()).toBe('')
      expect(warn).not.toHaveBeenCalled()
    })

    test('renders the placeholder for an admin in edit mode', async () => {
      const { wrapper } = await renderThroughGroupLoader(true, true)

      expect(wrapper.findAllComponents(ResourceLoader)).toHaveLength(1)
      expect(wrapper.find('.placeholder').exists()).toBe(true)
    })

    test('renders only its comment anchors for an admin outside edit mode', async () => {
      const { wrapper } = await renderThroughGroupLoader(true)

      expect(wrapper.find('.placeholder').exists()).toBe(false)
      expect(wrapper.html().replace(/<!--[\s\S]*?-->/g, '').trim()).toBe('')
    })
  })

  describe('editing after publishing while the browser clock is ahead of the API (#373)', () => {
    const liveIri = '/component/html_contents/live'
    const draftIri = '/component/html_contents/draft'
    const positionIri = '/_/component_positions/p1'

    afterEach(() => {
      vi.useRealTimers()
      vi.restoreAllMocks()
    })

    async function publishWithSkewedClock() {
      setActivePinia(createPinia())
      const resourcesStoreDef = new ResourcesStore('cwa')
      const resources = new Resources(resourcesStoreDef, new FetcherStore('cwa'))
      const cwaFetch = { fetch: vi.fn() }
      const resourcesManager = new ResourcesManager(
        cwaFetch as never,
        resourcesStoreDef,
        { primaryFetchPath: undefined } as never,
        new ErrorStore('cwa'),
        { fetchBatch: vi.fn().mockResolvedValue(undefined) } as never,
        { emptyStack: vi.fn(), resourceStackManager: { forcePublishedVersion: { value: undefined } } } as never,
        resources,
        createApp({}),
      )
      const store = resourcesStoreDef.useStore()
      store.saveResource({ resource: { '@id': liveIri, '@type': 'HtmlContent', 'draftResource': draftIri, 'componentPositions': [positionIri], '_metadata': { persisted: true, publishable: { published: true } } } as never })
      store.saveResource({ resource: { '@id': draftIri, '@type': 'HtmlContent', 'publishedResource': liveIri, 'publishedAt': null, '_metadata': { persisted: true, publishable: { published: false } } } as never })
      store.saveResource({ resource: { '@id': positionIri, '@type': 'ComponentPosition', 'component': liveIri, '_metadata': { persisted: true } } as never })
      cwaFetch.fetch.mockResolvedValue({
        '@id': draftIri,
        '@type': 'HtmlContent',
        'publishedResource': liveIri,
        'publishedAt': new Date(Date.now() + 500).toISOString(),
        '_metadata': { persisted: true, publishable: { published: false } },
      })
      await resourcesManager.updateResource({ endpoint: draftIri, data: { publishedAt: new Date().toISOString() } })
      expect(cwaFetch.fetch).toHaveBeenCalledTimes(1)
      return { resources, store }
    }

    test('does not render "has not been requested" for the position\'s component', async () => {
      const { resources, store } = await publishWithSkewedClock()
      // @ts-expect-error
      vi.spyOn(cwaResourceComposables, 'useCwaResource').mockImplementation(() => ({
        getResource: vi.fn(() => computed(() => store.current.byId[positionIri])),
      }))
      vi.spyOn(cwaResourceManageableComposable, 'useCwaResourceManageable').mockImplementation(() => ({}) as never)
      vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
        auth: { isAdmin: computed(() => true), canEdit: computed(() => true), user: { roles: [] }, signedIn: ref(true) },
        admin: { isEditing: true, resourceStackManager: { currentIri: ref(undefined) } },
        resources,
        resourcesManager: { addResourceEvent: ref(undefined) },
        fetchResource: vi.fn(),
        isStaticRender: false,
      }) as never)

      const wrapper = mount(ComponentPosition, {
        props: { iri: positionIri },
        global: {
          stubs: {
            ComponentPlaceholder: true,
            CwaUiAlert: { template: '<div class="warning"><slot /></div>' },
          },
          components: {
            CwaComponentHtmlContent: { name: 'CwaComponentHtmlContent', props: ['iri'], template: '<div class="html-content">{{ iri }}</div>' },
          },
        },
      })
      await new Promise(resolve => setTimeout(resolve, 30))
      await flushPromises()

      const loaderIri = wrapper.findComponent({ name: 'ResourceLoader' }).props('iri')
      expect(loaderIri).toBe(draftIri)
      expect(wrapper.text()).not.toContain('has not been requested')
      expect(wrapper.find('.html-content').text()).toBe(draftIri)
    })
  })
})
