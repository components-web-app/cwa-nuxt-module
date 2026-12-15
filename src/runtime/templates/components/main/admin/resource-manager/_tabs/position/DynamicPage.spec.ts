// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi, beforeEach } from 'vitest'
import { nextTick } from 'vue'
import { enableAutoUnmount, mount, flushPromises } from '@vue/test-utils'
import { axe } from '../../../../../../../../../test/utils/axe'
import DynamicPage from './DynamicPage.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'

const mockCurrentIriObj = vi.hoisted(() => ({ value: '/_/component_positions/pos-1' as string | undefined }))
const mockResourceStore = vi.hoisted(() => ({ value: {} as Record<string, any> }))

const mockGetResource = vi.hoisted(() => vi.fn((iri: string) => ({ value: mockResourceStore.value[iri] })))
const mockUpdateResource = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockInitAddResource = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockResourceStackRef = vi.hoisted(() => ({ value: ['stack-item'] }))
const mockCanPublish = vi.hoisted(() => ({ value: true }))

const mockGetTypeOptions = vi.hoisted(() => vi.fn())
const mockGetPropertyOptions = vi.hoisted(() => vi.fn())

vi.mock('#cwa/composables/public/cwa', () => ({
  useCwa: () => ({
    admin: {
      resourceStackManager: {
        currentIri: mockCurrentIriObj,
        resourceStack: mockResourceStackRef,
        getState: vi.fn(),
        setState: vi.fn(),
      },
    },
    resources: { getResource: mockGetResource },
    resourcesManager: { updateResource: mockUpdateResource, initAddResource: mockInitAddResource },
    auth: { canPublish: { get value() {
      return mockCanPublish.value
    } } },
  }),
}))

vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/dynamic-position-select-options', () => ({
  useDynamicPositionSelectOptions: () => ({
    getTypeOptions: mockGetTypeOptions,
    getPropertyOptions: mockGetPropertyOptions,
  }),
}))

const TYPE_OPTIONS = [
  { label: 'Event Data', value: 'App\\Entity\\EventData' },
  { label: 'Blog', value: 'App\\Entity\\Blog' },
]
const PROPERTY_OPTIONS = [
  { label: 'Hero Image', value: 'heroImage' },
  { label: 'Ticket Link', value: 'ticketLink' },
]

function setPositionResource(data: Record<string, any> = {}) {
  mockResourceStore.value[mockCurrentIriObj.value as string] = { data }
}

function mountComponent() {
  return mount(DynamicPage, { attachTo: document.body })
}

enableAutoUnmount(afterEach)

describe('DynamicPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCurrentIriObj.value = '/_/component_positions/pos-1'
    mockResourceStore.value = {}
    mockResourceStackRef.value = ['stack-item']
    mockCanPublish.value = true
    mockGetTypeOptions.mockResolvedValue(TYPE_OPTIONS)
    mockGetPropertyOptions.mockResolvedValue(PROPERTY_OPTIONS)
  })

  test.each([
    ['unconfigured', {}],
    ['part configured', null],
    ['configured with a component', { component: '/component/images/1', pageDataClass: 'App\\Entity\\EventData', pageDataProperty: 'heroImage' }],
  ])('is one manager bar row when %s (#461)', async (_label, data) => {
    setPositionResource(data ?? {})
    const wrapper = mountComponent()
    await flushPromises()
    if (!data) {
      wrapper.findAllComponents(CwaUiSelect)[0]!.vm.$emit('update:modelValue', 'App\\Entity\\Blog')
      await flushPromises()
      expect(wrapper.get('[data-testid="dynamic-incomplete"]').exists()).toBe(true)
    }

    const row = wrapper.get('[data-testid="manager-tab"]')
    expect(row.element).toBe(wrapper.element)
    expect(wrapper.findAllComponents(CwaUiButton).every(button => row.element.contains(button.element))).toBe(true)
    expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
  })

  describe('onMounted', () => {
    test('loads type options on mount', async () => {
      setPositionResource({})
      const wrapper = mountComponent()
      await flushPromises()
      expect(mockGetTypeOptions).toHaveBeenCalled()
      const typeSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Data type')
      expect(typeSelect).toBeTruthy()
      expect(typeSelect!.props('options')).toEqual(TYPE_OPTIONS)
    })

    test('seeds selected type/property from stored resource data and loads property options', async () => {
      setPositionResource({ pageDataClass: 'App\\Entity\\EventData', pageDataProperty: 'heroImage' })
      const wrapper = mountComponent()
      await flushPromises()
      expect(mockGetPropertyOptions).toHaveBeenCalledWith('App\\Entity\\EventData', null)
      const typeSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Data type')
      expect(typeSelect!.props('modelValue')).toBe('App\\Entity\\EventData')
      const fieldSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Field')
      expect(fieldSelect).toBeTruthy()
      expect(fieldSelect!.props('modelValue')).toBe('heroImage')
    })

    test('does not render Field select when no type stored', async () => {
      setPositionResource({})
      const wrapper = mountComponent()
      await flushPromises()
      const fieldSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Field')
      expect(fieldSelect).toBeFalsy()
    })
  })

  test('the Field select says it is loading, and cannot be opened, until its options arrive (#461)', async () => {
    let resolveOptions: (options: typeof PROPERTY_OPTIONS) => void = () => {}
    mockGetPropertyOptions.mockImplementation(() => new Promise((resolve) => {
      resolveOptions = resolve
    }))
    setPositionResource({ pageDataClass: 'App\\Entity\\EventData' })
    const wrapper = mountComponent()
    await flushPromises()

    const field = () => wrapper.findAllComponents(CwaUiSelect).find(select => select.props('label') === 'Field')!
    expect(field().get('[data-testid="select-trigger"]').text()).toBe('Loading…')
    expect(field().props('disabled')).toBe(true)
    expect(field().props('options')).toEqual([])
    expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()

    resolveOptions(PROPERTY_OPTIONS)
    await flushPromises()
    expect(field().props('disabled')).toBe(false)
    expect(field().props('options')).toEqual(PROPERTY_OPTIONS)
  })

  describe('allowedComponents', () => {
    test('passes allowedComponents from component group to getPropertyOptions', async () => {
      mockResourceStore.value['/_/component_groups/cg-1'] = {
        data: { allowedComponents: ['/_api/component/images'] },
      }
      setPositionResource({
        pageDataClass: 'App\\Entity\\EventData',
        pageDataProperty: 'heroImage',
        componentGroup: '/_/component_groups/cg-1',
      })
      mountComponent()
      await flushPromises()
      expect(mockGetResource).toHaveBeenCalledWith('/_/component_groups/cg-1')
      expect(mockGetPropertyOptions).toHaveBeenCalledWith('App\\Entity\\EventData', ['/_api/component/images'])
    })

    test('passes null allowedComponents when component group has none', async () => {
      mockResourceStore.value['/_/component_groups/cg-1'] = { data: {} }
      setPositionResource({
        pageDataClass: 'App\\Entity\\EventData',
        componentGroup: '/_/component_groups/cg-1',
      })
      mountComponent()
      await flushPromises()
      expect(mockGetPropertyOptions).toHaveBeenCalledWith('App\\Entity\\EventData', null)
    })
  })

  describe('onTypeChange', () => {
    test('changing the type resets property, loads new options, and reveals Field select', async () => {
      setPositionResource({})
      const wrapper = mountComponent()
      await flushPromises()
      mockGetPropertyOptions.mockClear()

      const typeSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Data type')
      await typeSelect!.vm.$emit('update:modelValue', 'App\\Entity\\Blog')
      await flushPromises()

      expect(mockGetPropertyOptions).toHaveBeenCalledWith('App\\Entity\\Blog', null)
      const fieldSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Field')
      expect(fieldSelect).toBeTruthy()
      expect(fieldSelect!.props('modelValue')).toBeNull()
    })

    test('only the latest data type\'s fields are offered when an earlier type\'s fields arrive after it (#476 review 7)', async () => {
      setPositionResource({})
      const wrapper = mountComponent()
      await flushPromises()
      const answers: ((options: { label: string, value: string }[]) => void)[] = []
      mockGetPropertyOptions.mockImplementation(() => new Promise(resolve => answers.push(resolve)))
      const typeSelect = () => wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Data type')!
      const fieldSelect = () => wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Field')!

      typeSelect().vm.$emit('update:modelValue', 'App\\Entity\\EventData')
      await flushPromises()
      typeSelect().vm.$emit('update:modelValue', 'App\\Entity\\Blog')
      await flushPromises()
      answers[1]!([{ label: 'Author', value: 'author' }])
      await flushPromises()
      answers[0]!(PROPERTY_OPTIONS)
      await flushPromises()

      expect(fieldSelect().props('options')).toEqual([{ label: 'Author', value: 'author' }])
      expect(fieldSelect().props('disabled')).toBe(false)

      typeSelect().vm.$emit('update:modelValue', 'App\\Entity\\EventData')
      await flushPromises()
      typeSelect().vm.$emit('update:modelValue', 'App\\Entity\\Blog')
      await flushPromises()
      answers[2]!(PROPERTY_OPTIONS)
      await flushPromises()

      expect(fieldSelect().props('disabled')).toBe(true)
      expect(fieldSelect().props('options')).toEqual([])
    })

    test('clearing the type (null) empties property options and hides Field select', async () => {
      setPositionResource({ pageDataClass: 'App\\Entity\\EventData', pageDataProperty: 'heroImage' })
      const wrapper = mountComponent()
      await flushPromises()

      const typeSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Data type')
      await typeSelect!.vm.$emit('update:modelValue', null)
      await flushPromises()

      const fieldSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Field')
      expect(fieldSelect).toBeFalsy()
    })
  })

  describe('onPropertyChange / save', () => {
    test('selecting a property saves with type and property', async () => {
      setPositionResource({ pageDataClass: 'App\\Entity\\EventData' })
      const wrapper = mountComponent()
      await flushPromises()

      const fieldSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Field')
      await fieldSelect!.vm.$emit('update:modelValue', 'ticketLink')
      await flushPromises()

      expect(mockUpdateResource).toHaveBeenCalledWith({
        endpoint: '/_/component_positions/pos-1',
        data: { pageDataProperty: 'ticketLink', pageDataClass: 'App\\Entity\\EventData' },
      })
    })

    test('clearing the property (null) does not save', async () => {
      setPositionResource({ pageDataClass: 'App\\Entity\\EventData', pageDataProperty: 'heroImage' })
      const wrapper = mountComponent()
      await flushPromises()

      const fieldSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Field')
      await fieldSelect!.vm.$emit('update:modelValue', null)
      await flushPromises()

      expect(mockUpdateResource).not.toHaveBeenCalled()
    })
  })

  describe('isDirtyIncomplete', () => {
    test('shows the cancel prompt when a type is selected but no property', async () => {
      setPositionResource({})
      const wrapper = mountComponent()
      await flushPromises()

      const typeSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Data type')
      await typeSelect!.vm.$emit('update:modelValue', 'App\\Entity\\Blog')
      await flushPromises()

      expect(wrapper.text()).toContain('Select a field to complete the configuration.')
      expect(wrapper.findAllComponents(CwaUiButton).some(b => b.text().trim() === 'Cancel')).toBe(true)
    })

    test('cancel restores stored values and hides the prompt', async () => {
      setPositionResource({ pageDataClass: 'App\\Entity\\EventData', pageDataProperty: 'heroImage' })
      const wrapper = mountComponent()
      await flushPromises()

      const fieldSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Field')
      await fieldSelect!.vm.$emit('update:modelValue', null)
      await flushPromises()
      expect(wrapper.text()).toContain('Select a field to complete the configuration.')

      const cancelBtn = wrapper.findAllComponents(CwaUiButton).find(b => b.text().trim() === 'Cancel')
      await cancelBtn!.trigger('click')
      await flushPromises()

      expect(wrapper.text()).not.toContain('Select a field to complete the configuration.')
      const fieldSelectAfter = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Field')
      expect(fieldSelectAfter!.props('modelValue')).toBe('heroImage')
    })
  })

  test('for someone who cannot publish, every control that changes the template\'s position is disabled, saying who can do it (#634)', async () => {
    mockCanPublish.value = false
    setPositionResource({
      pageDataClass: 'App\\Entity\\EventData',
      pageDataProperty: 'heroImage',
    })
    const wrapper = mountComponent()
    await flushPromises()

    const reason = 'Someone who can publish needs to do this.'
    for (const select of wrapper.findAllComponents(CwaUiSelect)) {
      expect(select.props()).toMatchObject({ disabled: true, disabledReason: reason })
    }
    const buttons = wrapper.findAllComponents(CwaUiButton).filter(button => ['Make static', 'Add fallback component'].includes(button.props('label')))
    expect(buttons).toHaveLength(1)
    for (const button of buttons) {
      expect(button.props()).toMatchObject({ disabled: true, disabledReason: reason })
    }
  })

  describe('makeStatic', () => {
    test('shows "Make static" when component and pageDataProperty exist', async () => {
      setPositionResource({
        component: '/component/images/1',
        pageDataClass: 'App\\Entity\\EventData',
        pageDataProperty: 'heroImage',
      })
      const wrapper = mountComponent()
      await flushPromises()
      expect(wrapper.findAllComponents(CwaUiButton).some(b => b.text().trim() === 'Make static')).toBe(true)
    })

    test('makeStatic clears the config via updateResource and local state', async () => {
      setPositionResource({
        component: '/component/images/1',
        pageDataClass: 'App\\Entity\\EventData',
        pageDataProperty: 'heroImage',
      })
      const wrapper = mountComponent()
      await flushPromises()

      const makeStaticBtn = wrapper.findAllComponents(CwaUiButton).find(b => b.text().trim() === 'Make static')
      await makeStaticBtn!.trigger('click')
      await flushPromises()

      expect(mockUpdateResource).toHaveBeenCalledWith({
        endpoint: '/_/component_positions/pos-1',
        data: { pageDataProperty: null, pageDataClass: null },
      })
      await nextTick()
      const fieldSelect = wrapper.findAllComponents(CwaUiSelect).find(s => s.props('label') === 'Field')
      expect(fieldSelect).toBeFalsy()
    })

    test('does not show "Make static" without a component', async () => {
      setPositionResource({ pageDataClass: 'App\\Entity\\EventData', pageDataProperty: 'heroImage' })
      const wrapper = mountComponent()
      await flushPromises()
      expect(wrapper.findAllComponents(CwaUiButton).some(b => b.text().trim() === 'Make static')).toBe(false)
    })
  })

  describe('addFallbackComponent', () => {
    test('shows "Add fallback component" when no component set', async () => {
      setPositionResource({})
      const wrapper = mountComponent()
      await flushPromises()
      expect(wrapper.findAllComponents(CwaUiButton).some(b => b.text().trim() === 'Add fallback component')).toBe(true)
    })

    test('clicking it calls initAddResource with iri, null and the resource stack', async () => {
      setPositionResource({})
      const wrapper = mountComponent()
      await flushPromises()

      const addBtn = wrapper.findAllComponents(CwaUiButton).find(b => b.text().trim() === 'Add fallback component')
      await addBtn!.trigger('click')
      await flushPromises()

      expect(mockInitAddResource).toHaveBeenCalledWith('/_/component_positions/pos-1', null, ['stack-item'])
    })

    test('hides "Add fallback component" when a component is set', async () => {
      setPositionResource({ component: '/component/images/1' })
      const wrapper = mountComponent()
      await flushPromises()
      expect(wrapper.findAllComponents(CwaUiButton).some(b => b.text().trim() === 'Add fallback component')).toBe(false)
    })
  })

  describe('guards when iri is missing', () => {
    test('save/makeStatic/addFallbackComponent no-op without an iri', async () => {
      mockCurrentIriObj.value = undefined
      const wrapper = mountComponent()
      await flushPromises()

      const addBtn = wrapper.findAllComponents(CwaUiButton).find(b => b.text().trim() === 'Add fallback component')
      if (addBtn) {
        await addBtn.trigger('click')
        await flushPromises()
      }
      expect(mockInitAddResource).not.toHaveBeenCalled()
      expect(mockUpdateResource).not.toHaveBeenCalled()
    })
  })

  test('exposeMeta is exposed on the component', async () => {
    setPositionResource({})
    const wrapper = mountComponent()
    await flushPromises()
    expect((wrapper.vm as any).name).toBe('Dynamic Component')
  })
})
