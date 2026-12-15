// Loads and builds the page dialog's options: layouts, templates, parents, page data types and UIs.
import { computed, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { consola } from 'consola'
import { pagesConfig } from '#build/cwa-config'
import { componentNames } from '#components'
import { useCwa } from '#cwa/composables/public/cwa'
import { selectedStyleKeys } from '#cwa/composables/cwa-styles'
import { pageDataNames } from '#cwa/admin/pages/page-data-names'
import { capitalise } from '#cwa/utils/text'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type { CwaStyles } from '#cwa/types'
import type { MenuEntry } from '#cwa/templates/components/core/ui/menu-entries'
import type { DialogForm } from '#cwa/templates/components/core/ui/dialog-form'
import type { CwaApiDocumentationDataInterface } from '#cwa/storage/stores/api-documentation/state'
import type { TempCwaResource } from '#cwa-layer/_composables/useItemPage'
import { useParentPageLoader } from '#cwa-layer/_composables/useParentPageLoader'
import { useParentPageDataLoader } from '#cwa-layer/_composables/useParentPageDataLoader'
import { useDynamicPageLoader } from '#cwa-layer/_composables/useDynamicPageLoader'
import { fetchAllMembers } from '#cwa/api/fetcher/fetch-all-members'

export interface PageDetailsOptionsOptions {
  rootIri: Ref<string | undefined>
  localResourceData: Ref<TempCwaResource | CwaResource | undefined>
  form: DialogForm
  apiDocs: Ref<CwaApiDocumentationDataInterface | undefined>
}

export type ParentType = 'none' | 'page' | 'data'

export const pageTypeOptions: MenuEntry[] = [
  { label: 'Static', value: 'static', dot: 'cwa:bg-type-static' },
  { label: 'Dynamic', value: 'template', dot: 'cwa:bg-type-dynamic' },
]

export const parentTypeOptions = [
  { label: 'Nothing', value: 'none' },
  { label: 'A page', value: 'page' },
  { label: 'A data page', value: 'data' },
]

function cleanUiName(componentName: string) {
  return componentName.replace(/^CwaPage/, '')
}

function fullPageUiName(uiComponent: string | null | undefined) {
  return uiComponent ? 'CwaPage' + cleanUiName(uiComponent) : uiComponent
}

export function logLoadFailure(what: string) {
  return (error: unknown) => {
    consola.error(`[CWA] Could not load the ${what}`, error)
  }
}

export function usePageDetailsOptions({ rootIri, localResourceData, form, apiDocs }: PageDetailsOptionsOptions) {
  const $cwa = useCwa()
  const { parentPages, loadParentPageOptions } = useParentPageLoader()
  const { dataTypes, dataInstances, loadDataTypes, loadDataInstances, fqcnToEntrypointKey } = useParentPageDataLoader()
  const { dynamicPages, loadDynamicPageOptions } = useDynamicPageLoader()
  const layouts = ref<CwaResource[]>()

  async function loadLayoutOptions() {
    layouts.value = await fetchAllMembers($cwa, '/_/layouts')
  }

  function load() {
    return Promise.all([
      loadLayoutOptions().catch(logLoadFailure('layouts')),
      loadDynamicPageOptions().catch(logLoadFailure('template pages')),
      loadParentPageOptions().catch(logLoadFailure('parent pages')),
      loadDataTypes().catch(logLoadFailure('page data types')),
    ])
  }

  const pageTypeModel = {
    ...form.model<boolean>('isTemplate'),
    model: computed({
      get: () => localResourceData.value?.isTemplate ? 'template' : 'static',
      set: (type: string | null | undefined) => {
        localResourceData.value && (localResourceData.value.isTemplate = type === 'template')
      },
    }),
  } as ReturnType<typeof form.model<string>>

  const layoutOptions = computed<MenuEntry[]>(() => (layouts.value ?? []).map(layout => ({
    label: layout.reference,
    value: layout['@id'],
  })))

  const pageComponentNames = computed(() => componentNames.filter(n => n.startsWith('CwaPage')))

  const pageComponentOptions = computed<MenuEntry[]>(() => pageComponentNames.value.map((componentName) => {
    const cleanName = cleanUiName(componentName)
    return {
      label: pagesConfig[cleanName]?.name || cleanName,
      value: componentName,
    }
  }))

  const pageUiModel = {
    ...form.model<string>('uiComponent'),
    model: computed({
      get: () => fullPageUiName(localResourceData.value?.uiComponent),
      set: (value: string | null | undefined) => {
        localResourceData.value && (localResourceData.value.uiComponent = value)
      },
    }),
  } as ReturnType<typeof form.model<string>>

  const pageStyles = computed<CwaStyles | undefined>(() => {
    const uiComponent = localResourceData.value?.uiComponent
    return uiComponent ? pagesConfig[cleanUiName(uiComponent)]?.styles : undefined
  })

  const pageStyleOptions = computed<MenuEntry[]>(() => Object.entries(pageStyles.value ?? {}).map(([key, style]) => ({ label: style.label, value: key })))

  const pageStyleModel = {
    ...form.model<string[] | null>('uiClassNames'),
    model: computed({
      get: () => selectedStyleKeys(localResourceData.value?.uiClassNames, pageStyles.value)[0] ?? null,
      set: (key: string | null | undefined) => {
        if (!localResourceData.value) {
          return
        }
        localResourceData.value.uiClassNames = key ? [`style:${key}`] : null
      },
    }),
  } as unknown as ReturnType<typeof form.model<string>>

  const pageOptions = computed<MenuEntry[]>(() => (dynamicPages.value ?? []).map(page => ({
    label: page.reference,
    value: page['@id'],
  })))

  const parentType = ref<Exclude<ParentType, 'none'> | null>(null)
  const selectedParentDataType = ref<string | null>(null)

  const parentTypeModel = computed({
    get: (): ParentType => parentType.value ?? 'none',
    set: (type: string | null | undefined) => {
      parentType.value = type === 'page' || type === 'data' ? type : null
      if (!localResourceData.value) {
        return
      }
      if (parentType.value !== 'page' && localResourceData.value.parentPage) {
        localResourceData.value.parentPage = null
      }
      if (parentType.value !== 'data' && localResourceData.value.parentPageData) {
        localResourceData.value.parentPageData = null
      }
    },
  })

  function isDescendantOfRoot(candidateIri: string): boolean {
    const byId = Object.fromEntries((parentPages.value ?? []).map(p => [p['@id'], p]))
    const visited = new Set<string>()
    let current: string | null | undefined = byId[candidateIri]?.parentPage
    while (current) {
      if (visited.has(current)) break
      visited.add(current)
      if (current === rootIri.value) return true
      current = byId[current]?.parentPage
    }
    return false
  }

  const parentPageOptions = computed<MenuEntry[]>(() => (parentPages.value ?? [])
    .filter(page => page['@id'] !== rootIri.value && !isDescendantOfRoot(page['@id']))
    .map(page => ({ label: page.reference, value: page['@id'] })))

  const dataTypeOptions = computed<MenuEntry[]>(() => {
    const options: MenuEntry[] = []
    for (const type of dataTypes.value ?? []) {
      const key = fqcnToEntrypointKey(type.resourceClass)
      if (key) {
        options.push({ label: capitalise(pageDataNames(type.resourceClass, apiDocs.value).singular), value: key })
      }
    }
    return options
  })

  const dataInstanceOptions = computed<MenuEntry[]>(() => (dataInstances.value ?? []).map(instance => ({ label: instance.title || instance['@id'], value: instance['@id'] })))

  watch(selectedParentDataType, (key, oldKey) => {
    if (oldKey && localResourceData.value) localResourceData.value.parentPageData = null
    if (key) loadDataInstances(key)
  })

  watch(localResourceData, (data, oldData) => {
    if (data?.parentPage) parentType.value = 'page'
    else if (data?.parentPageData) parentType.value = 'data'
    else parentType.value = null

    if (data && !oldData && data.parentPageData) {
      const type = $cwa.resources.getResource(data.parentPageData).value?.data?.['@type']
      const key = type ? fqcnToEntrypointKey(type) : undefined
      if (key) selectedParentDataType.value = key
    }
  }, { immediate: true })

  return {
    load,
    layouts,
    dynamicPages,
    parentPages,
    dataTypes,
    fqcnToEntrypointKey,
    pageComponentNames,
    pageTypeModel,
    layoutOptions,
    pageComponentOptions,
    pageUiModel,
    pageStyleOptions,
    pageStyleModel,
    pageOptions,
    parentTypeModel,
    selectedParentDataType,
    parentPageOptions,
    dataTypeOptions,
    dataInstanceOptions,
  }
}
