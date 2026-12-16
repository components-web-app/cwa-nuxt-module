// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, reactive, ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import PageResourceAdminModal from './PageResourceAdminModal.vue'
import CwaUiDatePicker from '#cwa/templates/components/ui/DatePicker.vue'
import CwaUiDialog from '#cwa/templates/components/ui/Dialog.vue'
import CwaUiInput from '#cwa/templates/components/ui/Input.vue'
import CwaUiMultiSelect from '#cwa/templates/components/ui/MultiSelect.vue'
import CwaUiNumber from '#cwa/templates/components/ui/Number.vue'
import CwaUiSegmented from '#cwa/templates/components/ui/Segmented.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaUiTextarea from '#cwa/templates/components/ui/Textarea.vue'
import CwaUiToggle from '#cwa/templates/components/ui/Toggle.vue'
import type { CwaPageDataMeta } from '#cwa/types'
import * as cwaComposable from '#cwa/composables/public/cwa'
import { axe } from '../../../../../../test/utils/axe'

const mocks = vi.hoisted(() => ({
  route: undefined as unknown as { name: string, params: Record<string, string>, query: Record<string, string>, hash: string },
  pageDataConfig: {} as Record<string, unknown>,
}))

vi.mock('vue-router', async (importOriginal) => {
  const { reactive } = await import('vue')
  mocks.route = reactive({ name: '_cwa-data-type-iri', params: { iri: 'add' }, query: {}, hash: '' })
  return { ...await importOriginal<typeof import('vue-router')>(), useRoute: () => mocks.route, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }
})
vi.mock('#cwa/resources/realtime-view', () => ({ realtimeView: () => ({ load: async () => ({ peers: () => [] }) }) }))
vi.mock('#build/cwa-page-data', () => ({ pageDataConfig: mocks.pageDataConfig }))
vi.mock('#build/cwa-extension-page-data', () => ({
  extensionPageDataTabs: [{ key: 'formats', label: 'Formats', role: 'ROLE_ADMIN', property: 'variants', component: { template: '<p />' } }],
  extensionPageDataLists: {},
}))

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.restoreAllMocks()
})

const WINE = '/page_data/wine_datas/one'

const wineConfig: CwaPageDataMeta = {
  tabs: [
    { key: 'wine', label: 'Wine', fields: [
      { field: 'style', kind: 'segmented', label: 'Style', requiredOnCreate: true, options: [{ label: 'Red', value: 'red', icon: '<svg data-red></svg>' }, { label: 'White', value: 'white' }] },
      { field: 'vintage', kind: 'number', label: 'Vintage', min: 1900, max: 2100 },
    ] },
    { key: 'shop', label: 'Shop', fields: [
      { field: 'badges', kind: 'multiSelect', label: 'Badges', requiredOnCreate: true, options: [{ label: 'Organic', value: 'organic' }, { label: 'New', value: 'new' }] },
      { field: 'isHidden', kind: 'select', label: 'Show in collections?', options: [{ label: 'Yes', value: false }, { label: 'No', value: true }, { label: 'Text', value: 'true' }] },
      { field: 'seller.name', kind: 'input', label: 'Seller', info: 'Shown on the label.' },
      { field: 'notes', kind: 'textarea', label: 'Notes' },
      { field: 'featured', kind: 'toggle', label: 'Featured' },
      { field: 'bottledAt', kind: 'date', label: 'Bottled' },
    ] },
  ],
}

async function setup({ iri = WINE, type = 'WineData', data = {}, hash = '', config = wineConfig, templates = [{ '@id': '/_/pages/template', 'reference': 'Wine', 'isTemplate': true }], failure }: {
  iri?: string
  type?: string
  data?: Record<string, unknown>
  hash?: string
  config?: CwaPageDataMeta
  templates?: Record<string, unknown>[]
  failure?: { statusCode: number, data: unknown }
} = {}) {
  const resource = { '@id': iri, '@type': type, 'title': 'Malbec', 'page': '/_/pages/template', ...data }
  const store = reactive<Record<string, any>>({})
  const send = (stored?: Record<string, unknown>) => vi.fn(async (event: { data: Record<string, unknown>, onRequest: (iri: string, done: Promise<unknown>) => void }) => {
    const saved = failure ? undefined : { ...stored, ...event.data }
    event.onRequest(iri, Promise.resolve(failure ? { error: failure } : { resource: saved }))
    return saved
  })
  const resourcesManager = { errors: reactive([]), removeError: vi.fn(), addError: vi.fn(), createResource: send({ '@id': WINE }), updateResource: send(resource) }
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    resources: { displayPageIri: ref(undefined), getResource: (path: string) => computed(() => store[path]) },
    resourcesManager,
    auth: { hasRole: () => true },
    fetch: vi.fn(({ path }: { path: string }) => ({ response: Promise.resolve({ _data: { member: path.includes('isTemplate') ? templates : [] } }) })),
    fetchResource: vi.fn(async ({ path }: { path: string }) => {
      if (path === iri) {
        store[path] = { data: resource, apiState: { status: 'SUCCESS' } }
        return resource
      }
    }),
    getApiDocumentation: vi.fn(async () => ({
      entrypoint: { wineData: '/page_data/wine_datas' },
      docs: { supportedClass: [{ title: 'WineData', supportedProperty: [{ title: 'variants' }] }] },
      pageDataMetadata: { member: [] },
    })),
    admin: { toggleEdit: vi.fn() },
  }) as unknown as ReturnType<typeof cwaComposable.useCwa>)
  mocks.pageDataConfig.WineData = config
  Object.assign(mocks.route, { params: { iri }, hash })
  const wrapper = mount(PageResourceAdminModal, { props: { resourceType: iri === 'add' ? type : undefined }, attachTo: document.body })
  await flushPromises()
  const dialog = wrapper.findComponent(CwaUiDialog)
  const open = async (key: string) => {
    dialog.vm.$emit('update:tab', key)
    await flushPromises()
  }
  const save = async () => {
    dialog.vm.$emit('save')
    await flushPromises()
  }
  const control = (component: any, label: string) => wrapper.findAllComponents(component).find(found => (found as any).props('label') === label) as any
  const choices = (component: any, label: string) => (control(component, label).props('options') as { label: string, value: string }[])
  const choose = (component: any, label: string, ...labels: string[]) => {
    const keys = labels.map(name => choices(component, label).find(option => option.label === name)!.value)
    control(component, label).props('model').model.value = component === CwaUiMultiSelect ? keys : keys[0]
  }
  return { wrapper, dialog, open, save, control, choices, choose, resourcesManager }
}

function tabNames() {
  return [...document.querySelectorAll('[role="tab"]')].map(found => found.firstChild?.textContent?.trim() || found.textContent?.trim())
}

const selectedTab = () => document.querySelector('[role="tab"][aria-selected="true"]')!.textContent!.trim()

describe('the tabs a page data class declares in the page data dialog (#455)', () => {
  test('sit after Details and before an extension\'s, Routes and Info, in declared order', async () => {
    await setup()

    expect(tabNames()).toEqual(['Details', 'Wine', 'Shop', 'Formats', 'Routes', 'Info'])
  })

  test('are there while adding, unlike an extension\'s', async () => {
    await setup({ iri: 'add' })

    expect(tabNames()).toEqual(['Details', 'Wine', 'Shop', 'Routes'])
  })

  test('are disabled while adding with no template page, as Routes is', async () => {
    const { dialog } = await setup({ iri: 'add', templates: [] })

    expect(dialog.props('tabs')!.map(({ key, disabled }) => [key, disabled])).toEqual([['details', undefined], ...['wine', 'shop', 'routes'].map(key => [key, 'Create a template page first.'])])
  })

  test('a class with no config has none', async () => {
    await setup({ iri: '/page_data/beer_datas/one', type: 'BeerData' })

    expect(tabNames()).toEqual(['Details', 'Routes', 'Info'])
  })

  test('open from their hash', async () => {
    await setup({ hash: '#shop' })

    expect(selectedTab()).toBe('Shop')
  })

  test('show each kind as its kit control, holding the stored value', async () => {
    const { open, control } = await setup({ data: { style: 'red', vintage: 2019, badges: ['new'], isHidden: true, seller: { name: 'Ana' }, notes: 'Dry', featured: true, bottledAt: '2024-01-02T09:00:00+00:00' } })
    await open('wine')
    expect(control(CwaUiSegmented, 'Style').get('[data-state="on"]').text()).toBe('Red')
    expect(control(CwaUiSegmented, 'Style').findAll('[data-red]')).toHaveLength(1)
    expect(control(CwaUiNumber, 'Vintage').props()).toMatchObject({ min: 1900, max: 2100, step: 1, optional: true })
    expect(control(CwaUiNumber, 'Vintage').get('input').element.value).toBe('2019')

    await open('shop')
    expect(control(CwaUiMultiSelect, 'Badges').get('[data-testid="multi-chip"]').text()).toBe('New')
    expect(control(CwaUiSelect, 'Show in collections?').get('[data-testid="select-trigger"]').text()).toBe('No')
    expect(control(CwaUiInput, 'Seller').get('input').element.value).toBe('Ana')
    expect(control(CwaUiInput, 'Seller').props('info')).toBe('Shown on the label.')
    expect(control(CwaUiTextarea, 'Notes').get('textarea').element.value).toBe('Dry')
    expect(control(CwaUiToggle, 'Featured').get('[role="switch"]').attributes('aria-checked')).toBe('true')
    expect(control(CwaUiDatePicker, 'Bottled').props('model').model.value).toBe('2024-01-02T09:00:00+00:00')
    expect((await axe(document.querySelector('[role="dialog"]')!)).violations).toEqual([])
  })

  test('save with the dialog\'s one Save, every changed field in one request, with an option\'s own boolean and text', async () => {
    const { dialog, open, save, control, choose, resourcesManager } = await setup({ data: { style: 'red', isHidden: true, badges: ['new'], seller: { name: 'Ana', town: 'Ely' } } })
    await open('wine')
    choose(CwaUiSegmented, 'Style', 'White')
    await open('shop')
    choose(CwaUiSelect, 'Show in collections?', 'Yes')
    choose(CwaUiMultiSelect, 'Badges', 'New', 'Organic')
    await control(CwaUiInput, 'Seller').get('input').setValue('Bob')
    expect(dialog.props('form')!.unsavedFields.toSorted()).toEqual(['badges', 'isHidden', 'seller.name', 'style'])
    expect(resourcesManager.updateResource).not.toHaveBeenCalled()

    await save()

    expect(resourcesManager.updateResource).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ data: { style: 'white', isHidden: false, badges: ['new', 'organic'], seller: { name: 'Bob' } } }))
  })

  test('tell an option\'s true from its text "true"', async () => {
    const { dialog, open, choose, control } = await setup({ data: { isHidden: true } })
    await open('shop')
    choose(CwaUiSelect, 'Show in collections?', 'Text')
    await flushPromises()

    expect(dialog.props('form')!.model('isHidden').model.value).toBe('true')
    expect(control(CwaUiSelect, 'Show in collections?').get('[data-testid="select-trigger"]').text()).toBe('Text')
  })

  test('keep and name a stored value that is no longer one of the options', async () => {
    const { dialog, open, choose, control } = await setup({ data: { badges: ['retired', 'new'], isHidden: 'maybe' } })
    await open('shop')
    expect(control(CwaUiMultiSelect, 'Badges').get('[data-testid="multi-chip"]').text()).toBe('retired')
    expect(control(CwaUiSelect, 'Show in collections?').get('[data-testid="select-trigger"]').text()).toBe('maybe')

    choose(CwaUiMultiSelect, 'Badges', 'retired', 'Organic')

    expect(dialog.props('form')!.model('badges').model.value).toEqual(['retired', 'organic'])
  })

  test('a field marked requiredOnCreate stops Create while it is empty, with its tab and label, and says so on the field', async () => {
    const { dialog, open, save, choose, resourcesManager } = await setup({ iri: 'add', data: {} })
    await save()
    expect(resourcesManager.createResource).not.toHaveBeenCalled()
    expect(dialog.props('form')!.fieldErrors).toEqual({ style: 'This is required.', badges: 'This is required.' })
    expect(document.querySelector('[role="dialog"]')!.textContent).toMatch(/Style.*Badges/)

    await open('wine')
    choose(CwaUiSegmented, 'Style', 'Red')
    await open('shop')
    choose(CwaUiMultiSelect, 'Badges', 'New')
    await flushPromises()
    await save()
    expect(resourcesManager.createResource).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ data: expect.objectContaining({ style: 'red', badges: ['new'] }) }))
  })

  test('requiredOnCreate never stops saving one that exists', async () => {
    const { dialog, save, resourcesManager } = await setup()
    dialog.props('form')!.model('title').model.value = 'Merlot'
    await save()

    expect(resourcesManager.updateResource).toHaveBeenCalledOnce()
  })

  test('a field the API refuses on create gets its message, though its tab was never opened', async () => {
    const { dialog, save } = await setup({ iri: 'add', config: { tabs: [{ key: 'wine', label: 'Wine', fields: [{ field: 'vintage', kind: 'number', label: 'Vintage' }] }] }, failure: { statusCode: 422, data: { violations: [{ propertyPath: 'vintage', message: 'Choose a year.' }] } } })
    await save()

    expect(dialog.props('form')!.fieldErrors).toEqual({ vintage: 'Choose a year.' })
    expect(dialog.props('form')!.formError).toBeUndefined()
  })

  test('someone else\'s change to an option field is shown by its label', async () => {
    const { open, save, choose, control } = await setup({ data: { style: 'red', isHidden: true }, failure: { statusCode: 412, data: { '@id': WINE, 'style': 'white', 'isHidden': false } } })
    await open('wine')
    choose(CwaUiSegmented, 'Style', 'White')
    await open('shop')
    choose(CwaUiSelect, 'Show in collections?', 'Text')
    await save()
    const shown = (component: any, label: string) => control(component, label).findAll('[data-testid="conflict-notice"] dd').map((value: { text: () => string }) => value.text())

    await open('shop')
    expect(shown(CwaUiSelect, 'Show in collections?')).toEqual(['Yes', 'Text'])
    await open('wine')
    expect(shown(CwaUiSegmented, 'Style')).toEqual(['White', 'White'])
  })
})
