// @vitest-environment happy-dom
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { ref, reactive } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { axe } from '../../../../../../../../../test/utils/axe'
import DataPage from './DataPage.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import * as cwaComposable from '#cwa/composables/cwa'
import { fakeAdmin } from '../../../../../../../../../test/utils/fake-admin'

const cwaConfig = vi.hoisted(() => ({
  resourcesConfig: {} as Record<string, any>,
  uiConfig: {} as Record<string, any>,
  layoutsConfig: {} as Record<string, any>,
  pagesConfig: {} as Record<string, any>,
}))
vi.mock('#build/cwa-config', () => cwaConfig)

interface SetupOpts {
  resourceData?: Record<string, any> | null
  iri?: string | null
  pageData?: any
  resourcesConfig?: Record<string, any>
  getComponentMetadata?: (...args: any[]) => any
  initAddResource?: ReturnType<typeof vi.fn>
  setAddResourceEventResource?: ReturnType<typeof vi.fn>
  canPublish?: boolean
}

function setup(opts: SetupOpts = {}, errorHandler?: (...args: any[]) => void) {
  const iriRef = ref<string | null>(opts.iri === undefined ? '/_/component_positions/pos-1' : opts.iri)

  const resourcesStore = reactive<Record<string, any>>({})
  if (iriRef.value) {
    resourcesStore[iriRef.value] = opts.resourceData === undefined
      ? { data: { component: null, _metadata: { staticComponent: null }, pageDataProperty: null } }
      : opts.resourceData
  }

  if (opts.pageData) {
    resourcesStore['/page_data/at-position-depth'] = opts.pageData
  }
  const getResource = vi.fn((iri: string) => ({
    value: resourcesStore[iri] ?? null,
  }))
  const pageDataIriOf = vi.fn(() => ref(opts.pageData ? '/page_data/at-position-depth' : undefined))

  const initAddResource = opts.initAddResource ?? vi.fn().mockResolvedValue(undefined)
  const setAddResourceEventResource = opts.setAddResourceEventResource ?? vi.fn().mockResolvedValue(undefined)
  const { admin } = fakeAdmin()

  const resourceStack = ref([{ iri: iriRef.value }])

  const $cwa: any = {
    admin: {
      ...admin,
      resourceStackManager: {
        currentIri: iriRef,
        resourceStack,
        getState: vi.fn(),
        setState: vi.fn(),
      },
    },
    resources: {
      getResource,
      pageData: ref({ data: { _metadata: { pageDataMetadata: { properties: [{ property: 'heroImage', componentShortName: 'Image' }] } } } }),
      pageDataIriOf,
    },
    resourcesManager: {
      initAddResource,
      setAddResourceEventResource,
    },
    getComponentMetadata: opts.getComponentMetadata ?? vi.fn().mockResolvedValue({}),
    auth: { canPublish: ref(opts.canPublish ?? true) },
  }

  cwaConfig.resourcesConfig = opts.resourcesConfig ?? {}
  vi.spyOn(cwaComposable, 'useCwa').mockReturnValue($cwa)

  const wrapper = mount(DataPage, {
    global: {
      config: errorHandler ? { errorHandler } : {},
    },
  })

  return { wrapper, $cwa, getResource, initAddResource, setAddResourceEventResource, admin, iriRef, resourcesStore, pageDataIriOf }
}

function findButton(wrapper: any) {
  return wrapper.findComponent(CwaUiButton)
}

describe('DataPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('is one manager bar row (#461)', async () => {
    const { wrapper } = setup({
      resourceData: { data: { component: '/component/foo/1', _metadata: { staticComponent: null } } },
    })

    expect(wrapper.get('[data-testid="manager-tab"]').element).toBe(wrapper.element)
    expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
  })

  describe('hasDynamicComponent -> "Select Component" button', () => {
    test('shows Select Component when a dynamic component is set (no static component)', () => {
      const { wrapper } = setup({
        resourceData: { data: { component: '/component/foo/1', _metadata: { staticComponent: null } } },
      })
      const btn = findButton(wrapper)
      expect(btn.exists()).toBe(true)
      expect(btn.text()).toBe('Select component')
    })

    test('shows Select Component when component differs from staticComponent', () => {
      const { wrapper } = setup({
        resourceData: { data: { component: '/component/foo/1', _metadata: { staticComponent: '/component/foo/static' } } },
      })
      expect(findButton(wrapper).text()).toBe('Select component')
    })

    test('does NOT show Select Component when component equals staticComponent', () => {
      const { wrapper } = setup({
        resourceData: { data: { component: '/component/foo/static', _metadata: { staticComponent: '/component/foo/static' }, pageDataProperty: null } },
      })
      expect(findButton(wrapper).exists()).toBe(false)
    })

    test('does NOT show Select Component when there is no component', () => {
      const { wrapper } = setup({
        resourceData: { data: { component: null, _metadata: { staticComponent: null }, pageDataProperty: null } },
      })
      expect(findButton(wrapper).exists()).toBe(false)
    })

    test('clicking Select Component selects the component IRI', async () => {
      const { wrapper, admin } = setup({
        resourceData: { data: { component: '/component/foo/1', _metadata: { staticComponent: null } } },
      })
      await findButton(wrapper).trigger('click')
      expect(admin.selectResource).toHaveBeenCalledWith('/component/foo/1')
    })
  })

  describe('selectComponent guard', () => {
    test('selects nothing when there is no component IRI (button hidden, method guarded)', () => {
      const { wrapper, admin } = setup({
        resourceData: { data: { component: null, _metadata: { staticComponent: null }, pageDataProperty: null } },
      })
      expect(findButton(wrapper).exists()).toBe(false)
      expect(admin.selectResource).not.toHaveBeenCalled()
    })
  })

  describe('dynamicComponentName -> "Add ..." button', () => {
    function pageDataWithProps(props: { property: string, componentShortName: string }[]) {
      return {
        data: {
          _metadata: {
            pageDataMetadata: { properties: props },
          },
        },
      }
    }

    test('shows "Add {resourceConfig.name}" when config name present', () => {
      const { wrapper } = setup({
        resourceData: { data: { component: null, _metadata: { staticComponent: null }, pageDataProperty: 'heroImage' } },
        pageData: pageDataWithProps([{ property: 'heroImage', componentShortName: 'Image' }]),
        resourcesConfig: { Image: { name: 'Hero Image', instantAdd: false } },
      })
      const btn = findButton(wrapper)
      expect(btn.exists()).toBe(true)
      expect(btn.text()).toBe('Add Hero Image')
    })

    test('for someone who cannot publish it is disabled, saying who can do it, as filling a slot changes the page data (#634)', () => {
      const { wrapper } = setup({
        resourceData: { data: { component: null, _metadata: { staticComponent: null }, pageDataProperty: 'heroImage' } },
        pageData: pageDataWithProps([{ property: 'heroImage', componentShortName: 'Image' }]),
        canPublish: false,
      })
      expect(findButton(wrapper).props()).toMatchObject({ disabled: true, disabledReason: 'Someone who can publish needs to do this.' })
    })

    test('falls back to componentName when config has no name', () => {
      const { wrapper } = setup({
        resourceData: { data: { component: null, _metadata: { staticComponent: null }, pageDataProperty: 'heroImage' } },
        pageData: pageDataWithProps([{ property: 'heroImage', componentShortName: 'Image' }]),
        resourcesConfig: {},
      })
      expect(findButton(wrapper).text()).toBe('Add Image')
    })

    test('no button when pageDataProperty has no matching property in metadata', () => {
      const { wrapper } = setup({
        resourceData: { data: { component: null, _metadata: { staticComponent: null }, pageDataProperty: 'unknown' } },
        pageData: pageDataWithProps([{ property: 'heroImage', componentShortName: 'Image' }]),
      })
      expect(findButton(wrapper).exists()).toBe(false)
    })

    test('no button when the position\'s depth has no page data, even though the routed page\'s page data has the property', () => {
      const { wrapper } = setup({
        resourceData: { data: { component: null, _metadata: { staticComponent: null }, pageDataProperty: 'heroImage' } },
        pageData: null,
      })
      expect(findButton(wrapper).exists()).toBe(false)
    })

    test('no button when there is no pageDataProperty', () => {
      const { wrapper } = setup({
        resourceData: { data: { component: null, _metadata: { staticComponent: null }, pageDataProperty: null } },
        pageData: pageDataWithProps([{ property: 'heroImage', componentShortName: 'Image' }]),
      })
      expect(findButton(wrapper).exists()).toBe(false)
    })
  })

  describe('addDynamicComponent flow', () => {
    const baseResource = (pageDataProperty: string | null = 'heroImage') => ({
      data: { component: null, _metadata: { staticComponent: null }, pageDataProperty },
    })
    const pageData = {
      data: { _metadata: { pageDataMetadata: { properties: [{ property: 'heroImage', componentShortName: 'Image' }] } } },
    }

    test('calls initAddResource and setAddResourceEventResource with API metadata', async () => {
      const getComponentMetadata = vi.fn().mockResolvedValue({
        Image: { endpoint: '/_/images', isPublishable: true },
      })
      const { wrapper, initAddResource, setAddResourceEventResource } = setup({
        resourceData: baseResource('heroImage'),
        pageData,
        resourcesConfig: { Image: { name: 'Hero Image', instantAdd: true } },
        getComponentMetadata,
      })
      await findButton(wrapper).trigger('click')
      await flushPromises()

      expect(getComponentMetadata).toHaveBeenCalledWith(false, false)
      expect(initAddResource).toHaveBeenCalledWith(
        '/_/component_positions/pos-1',
        null,
        expect.anything(),
        'heroImage',
      )
      expect(setAddResourceEventResource).toHaveBeenCalledWith('Image', '/_/images', true, true)
    })

    test('passes instantAdd=false when config does not set it', async () => {
      const getComponentMetadata = vi.fn().mockResolvedValue({
        Image: { endpoint: '/_/images', isPublishable: false },
      })
      const { wrapper, setAddResourceEventResource } = setup({
        resourceData: baseResource('heroImage'),
        pageData,
        resourcesConfig: {},
        getComponentMetadata,
      })
      await findButton(wrapper).trigger('click')
      await flushPromises()
      expect(setAddResourceEventResource).toHaveBeenCalledWith('Image', '/_/images', false, false)
    })

    test('disables the button while loading then re-enables it', async () => {
      let resolveMeta: (v: any) => void = () => {}
      const getComponentMetadata = vi.fn().mockImplementation(() => new Promise((res) => {
        resolveMeta = res
      }))
      const { wrapper } = setup({
        resourceData: baseResource('heroImage'),
        pageData,
        resourcesConfig: { Image: { name: 'Hero Image' } },
        getComponentMetadata,
      })
      const btn = findButton(wrapper)
      await btn.trigger('click')
      await flushPromises()
      expect(btn.attributes('aria-disabled')).toBe('true')
      expect(btn.attributes('aria-busy')).toBe('true')
      resolveMeta({ Image: { endpoint: '/_/images', isPublishable: false } })
      await flushPromises()
      expect(findButton(wrapper).attributes('aria-disabled')).toBeUndefined()
    })

    test('throws and re-enables when getComponentMetadata returns nothing', async () => {
      const getComponentMetadata = vi.fn().mockResolvedValue(undefined)
      const errorHandler = vi.fn()
      const { wrapper, initAddResource } = setup({
        resourceData: baseResource('heroImage'),
        pageData,
        resourcesConfig: { Image: { name: 'Hero Image' } },
        getComponentMetadata,
      }, errorHandler)
      const btn = findButton(wrapper)
      await btn.trigger('click')
      await flushPromises()
      expect(errorHandler).toHaveBeenCalled()
      expect(initAddResource).not.toHaveBeenCalled()
      expect(findButton(wrapper).attributes('aria-disabled')).toBeUndefined()
    })

    test('returns early (no init/event) when apiMetadata for the component is missing', async () => {
      const getComponentMetadata = vi.fn().mockResolvedValue({ SomethingElse: {} })
      const { wrapper, initAddResource, setAddResourceEventResource } = setup({
        resourceData: baseResource('heroImage'),
        pageData,
        resourcesConfig: { Image: { name: 'Hero Image' } },
        getComponentMetadata,
      })
      await findButton(wrapper).trigger('click')
      await flushPromises()
      expect(initAddResource).not.toHaveBeenCalled()
      expect(setAddResourceEventResource).not.toHaveBeenCalled()
    })
  })

  describe('exposeMeta', () => {
    test('exposes the tab name "Page data"', () => {
      const { wrapper } = setup({
        resourceData: { data: { component: null, _metadata: { staticComponent: null }, pageDataProperty: null } },
      })
      expect((wrapper.vm as any).name).toBe('Page data')
    })
  })
})
