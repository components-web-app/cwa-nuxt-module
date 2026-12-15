// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, effectScope, reactive, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { consola } from 'consola'
import { usePageDetailsOptions } from './page-details-options'
import { fakeDialogForm } from '../../../../../../playground/app/kit/fake-dialog-form'
import * as cwaComposable from '#cwa/composables/public/cwa'
import { componentNames } from '#components'

const mocks = vi.hoisted(() => ({
  pagesConfig: {} as Record<string, any>,
  parentPages: undefined as any,
  dataTypes: undefined as any,
  dataInstances: undefined as any,
  dynamicPages: undefined as any,
  loadParentPageOptions: undefined as any,
  loadDataTypes: undefined as any,
  loadDataInstances: undefined as any,
  loadDynamicPageOptions: undefined as any,
}))

vi.mock('#build/cwa-config', () => ({
  get pagesConfig() {
    return mocks.pagesConfig
  },
  resourcesConfig: {},
  uiConfig: {},
  layoutsConfig: {},
}))
vi.mock('#build/cwa-page-data', () => ({ pageDataConfig: { BlogArticleData: { name: 'Blog post' } } }))
vi.mock('#cwa-layer/_composables/useParentPageLoader', () => ({ useParentPageLoader: () => ({ parentPages: mocks.parentPages, loadParentPageOptions: mocks.loadParentPageOptions }) }))
vi.mock('#cwa-layer/_composables/useDynamicPageLoader', () => ({ useDynamicPageLoader: () => ({ dynamicPages: mocks.dynamicPages, loadDynamicPageOptions: mocks.loadDynamicPageOptions }) }))
vi.mock('#cwa-layer/_composables/useParentPageDataLoader', () => ({
  useParentPageDataLoader: () => ({
    dataTypes: mocks.dataTypes,
    dataInstances: mocks.dataInstances,
    loadDataTypes: mocks.loadDataTypes,
    loadDataInstances: mocks.loadDataInstances,
    fqcnToEntrypointKey: (fqcn: string) => fqcn.split('\\').pop()!.replace(/^./, c => c.toLowerCase()),
  }),
}))

function setup(opts: { local?: Record<string, any>, stored?: Record<string, any>, parentPages?: Record<string, any>[], root?: string, layouts?: Record<string, any>[], failLayouts?: boolean } = {}) {
  mocks.parentPages = ref(opts.parentPages ?? [])
  mocks.dataTypes = ref([{ resourceClass: 'App\\Entity\\BlogArticleData' }])
  mocks.dataInstances = ref([{ '@id': '/page_data/a', 'title': 'A' }, { '@id': '/page_data/b' }])
  mocks.dynamicPages = ref([{ '@id': '/_/pages/template', 'reference': 'Template' }])
  mocks.loadParentPageOptions = vi.fn(async () => undefined)
  mocks.loadDataTypes = vi.fn(async () => undefined)
  mocks.loadDataInstances = vi.fn()
  mocks.loadDynamicPageOptions = vi.fn(async () => undefined)
  const store = reactive<Record<string, any>>(opts.stored ?? {})
  const fetch = vi.fn(() => ({ response: opts.failLayouts ? Promise.reject(new Error('down')) : Promise.resolve({ _data: { member: opts.layouts ?? [{ '@id': '/_/layouts/main', 'reference': 'Main' }] } }) }))
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    resources: { getResource: (iri: string) => computed(() => store[iri] ? { data: store[iri] } : undefined) },
    fetch,
  }) as unknown as ReturnType<typeof cwaComposable.useCwa>)
  const form = fakeDialogForm({ '@id': '/_/pages/self', ...opts.local })
  const localResourceData = ref<Record<string, any> | undefined>(form.local)
  const apiDocs = ref<any>({ pageDataMetadata: { member: [] } })
  const scope = effectScope()
  const details = scope.run(() => usePageDetailsOptions({ rootIri: ref(opts.root ?? '/_/pages/self'), localResourceData, form, apiDocs }))!
  return { details, localResourceData, form }
}

afterEach(() => {
  vi.restoreAllMocks()
  mocks.pagesConfig = {}
})

describe('usePageDetailsOptions, the choices on a page\'s Details tab', () => {
  test('load fetches the layouts, template pages, parent pages and page data types, and offers every layout', async () => {
    const { details } = setup({ layouts: [{ '@id': '/_/layouts/main', 'reference': 'Main' }, { '@id': '/_/layouts/alt', 'reference': 'Alt' }] })
    await details.load()
    expect(mocks.loadDynamicPageOptions).toHaveBeenCalled()
    expect(mocks.loadParentPageOptions).toHaveBeenCalled()
    expect(mocks.loadDataTypes).toHaveBeenCalled()
    expect(details.layoutOptions.value).toEqual([{ label: 'Main', value: '/_/layouts/main' }, { label: 'Alt', value: '/_/layouts/alt' }])
    expect(details.pageOptions.value).toEqual([{ label: 'Template', value: '/_/pages/template' }])
  })

  test('a list that fails to load is logged and the others still load', async () => {
    const error = vi.spyOn(consola, 'error').mockImplementation(() => undefined)
    const { details } = setup({ failLayouts: true })
    await details.load()
    expect(error).toHaveBeenCalledWith('[CWA] Could not load the layouts', expect.any(Error))
    expect(mocks.loadDataTypes).toHaveBeenCalled()
  })

  test('the page type reads Dynamic for a template and writes isTemplate', () => {
    const { details, localResourceData } = setup({ local: { isTemplate: true } })
    expect(details.pageTypeModel.model.value).toBe('template')
    details.pageTypeModel.model.value = 'static'
    expect(localResourceData.value!.isTemplate).toBe(false)
  })

  test('the page UI shows a short stored name as its full component name, and its styles come from that page\'s config', () => {
    const pageName = componentNames.find(name => name.startsWith('CwaPage'))!
    const short = pageName.replace(/^CwaPage/, '')
    mocks.pagesConfig = { [short]: { name: 'Nice name', styles: { wide: { label: 'Wide', className: 'w' } } } }
    const { details, localResourceData } = setup({ local: { uiComponent: short, uiClassNames: ['style:wide'] } })
    expect(details.pageUiModel.model.value).toBe(pageName)
    expect(details.pageComponentOptions.value).toContainEqual({ label: 'Nice name', value: pageName })
    expect(details.pageStyleOptions.value).toEqual([{ label: 'Wide', value: 'wide' }])
    expect(details.pageStyleModel.model.value).toBe('wide')
    details.pageStyleModel.model.value = null
    expect(localResourceData.value!.uiClassNames).toBeNull()
    details.pageStyleModel.model.value = 'wide'
    expect(localResourceData.value!.uiClassNames).toEqual(['style:wide'])
  })

  test('a page is never offered as its own parent or under one of its descendants', () => {
    const { details } = setup({
      parentPages: [
        { '@id': '/_/pages/self', 'reference': 'Self' },
        { '@id': '/_/pages/child', 'reference': 'Child', 'parentPage': '/_/pages/self' },
        { '@id': '/_/pages/grandchild', 'reference': 'Grandchild', 'parentPage': '/_/pages/child' },
        { '@id': '/_/pages/other', 'reference': 'Other' },
      ],
    })
    expect(details.parentPageOptions.value).toEqual([{ label: 'Other', value: '/_/pages/other' }])
  })

  test('nesting starts from what the page is nested under, and choosing another kind clears the other parent', () => {
    const { details, localResourceData } = setup({ local: { parentPage: '/_/pages/parent', parentPageData: null } })
    expect(details.parentTypeModel.value).toBe('page')
    details.parentTypeModel.value = 'data'
    expect(localResourceData.value!.parentPage).toBeNull()
    expect(details.parentTypeModel.value).toBe('data')
    details.parentTypeModel.value = 'none'
    expect(details.parentTypeModel.value).toBe('none')
  })

  test('page data types are named by their configured name and instances by title, else IRI', () => {
    const { details } = setup()
    expect(details.dataTypeOptions.value).toEqual([{ label: 'Blog post', value: 'blogArticleData' }])
    expect(details.dataInstanceOptions.value).toEqual([{ label: 'A', value: '/page_data/a' }, { label: '/page_data/b', value: '/page_data/b' }])
  })

  test('a page nested under page data starts on that data\'s type, and changing the type loads its instances and clears the parent', async () => {
    const { details, localResourceData } = setup({
      local: { parentPageData: '/page_data/a' },
      stored: { '/page_data/a': { '@type': 'App\\Entity\\BlogArticleData' } },
    })
    expect(details.parentTypeModel.value).toBe('data')
    expect(details.selectedParentDataType.value).toBe('blogArticleData')
    await flushPromises()
    expect(mocks.loadDataInstances).toHaveBeenCalledWith('blogArticleData')
    expect(localResourceData.value!.parentPageData).toBe('/page_data/a')
    details.selectedParentDataType.value = 'eventData'
    await flushPromises()
    expect(localResourceData.value!.parentPageData).toBeNull()
    expect(mocks.loadDataInstances).toHaveBeenLastCalledWith('eventData')
  })
})
