<template>
  <CwaUiDialog
    v-if="localResourceData || isLoading || loadFailed"
    ref="dialog"
    v-model:tab="tab"
    placement="right"
    :title="dialogTitle"
    :tabs="tabs"
    :form="form"
    :loading="isLoading"
    :load-failed="loadFailed"
    :kind="kind"
    :noun="createNoun"
    :create-noun="isAdding ? createNoun : undefined"
    :open-field="fieldToOpen"
    :open-field-tab="openFieldTab"
    data-testid="page-dialog"
    @close="onClose"
    @retry="loadResource()"
    @save="saveResource()"
  >
    <template #header-actions>
      <CwaUiSelect
        v-if="isDisplayingPage && localResourceData"
        class="cwa:me-2"
        :model="pageTypeModel"
        label="Page type"
        label-hidden
        width="sm"
        :options="pageTypeOptions"
        data-testid="page-type"
      />
      <CwaUiButton
        v-if="!hideViewLink && !isAdding"
        variant="ghost"
        icon-only
        large-icon
        :icon="EyeGlyph"
        label="View page on site"
        data-testid="page-view-on-site"
        @click="viewOnSite"
      />
    </template>
    <template
      v-if="depthChain.length > 1"
      #subheader
    >
      <div
        class="cwa:shrink-0 cwa:overflow-x-auto cwa:px-6 cwa:pt-3 cwa:max-sm:px-4"
        data-testid="page-depths"
      >
        <CwaUiSegmented
          v-model="displayIriModel"
          label="Editing"
          label-hidden
          :options="depthOptions"
        />
      </div>
    </template>
    <template #details>
      <CwaUiAlert
        v-if="missing"
        :title="missing.title"
        data-testid="page-missing-prerequisite"
      >
        {{ missing.text }}
        <template #actions>
          <CwaUiButton
            :label="missing.action"
            data-testid="page-missing-prerequisite-link"
            @click="leaveTo(missing.to)"
          />
        </template>
      </CwaUiAlert>
      <template v-else>
        <CwaUiFormSection>
          <CwaUiInput
            v-if="isDisplayingPage"
            field="reference"
            label="Reference"
            info="Only admins see this. It names the page in lists."
          />
          <CwaUiInput
            v-else
            field="title"
            label="Title"
          />
        </CwaUiFormSection>
        <CwaUiFormSection
          v-if="isDisplayingPage"
          title="Appearance"
          :columns="2"
        >
          <CwaUiSelect
            field="layout"
            label="Layout"
            :options="layoutOptions"
          />
          <CwaUiSelect
            :model="pageUiModel"
            label="Page UI"
            :options="pageComponentOptions"
          />
          <CwaUiSelect
            v-if="pageStyleOptions.length"
            :model="pageStyleModel"
            label="Style"
            :options="pageStyleOptions"
            nullable
            none-label="Default"
          />
        </CwaUiFormSection>
        <CwaUiFormSection
          title="Search engines"
          description="What people see in search results."
        >
          <CwaUiInput
            v-if="isDisplayingPage"
            field="title"
            label="SEO page title"
            optional
          />
          <CwaUiTextarea
            field="metaDescription"
            label="SEO meta description"
            optional
            counter
          />
        </CwaUiFormSection>
        <CwaUiFormSection
          v-if="!isDisplayingPage"
          title="Template"
        >
          <CwaUiSelect
            field="page"
            label="Dynamic page"
            :options="pageOptions"
          />
          <div v-if="localResourceData?.page">
            <CwaUiButton
              label="Go to dynamic template"
              :icon="EyeGlyph"
              data-testid="go-to-template"
              @click="goToTemplate"
            />
          </div>
          <p
            v-else
            class="cwa:m-0 cwa:text-helper cwa:text-fg-muted"
            data-testid="no-template"
          >
            No template selected
          </p>
        </CwaUiFormSection>
        <CwaUiFormSection title="Nesting">
          <CwaUiSegmented
            v-model="parentTypeModel"
            label="Nested under"
            :options="parentTypeOptions"
          />
          <CwaReveal :when="parentType === 'page'">
            <CwaUiSelect
              field="parentPage"
              label="Parent page"
              :options="parentPageOptions"
              nullable
            />
          </CwaReveal>
          <CwaReveal :when="parentType === 'data'">
            <CwaUiSelect
              v-model="selectedParentDataType"
              label="Parent data type"
              :options="dataTypeOptions"
            />
            <CwaReveal :when="!!selectedParentDataType">
              <CwaUiSelect
                field="parentPageData"
                label="Parent data"
                :options="dataInstanceOptions"
                nullable
              />
            </CwaReveal>
          </CwaReveal>
        </CwaUiFormSection>
      </template>
    </template>
    <template
      v-for="declaredTab in declaredTabs"
      :key="declaredTab.key"
      #[declaredTab.key]
    >
      <CwaUiFormSection :key="resource?.['@type']">
        <DeclaredField
          v-for="declaredField in declaredTab.fields"
          :key="declaredField.field"
          :field="declaredField"
          :form="form"
        />
      </CwaUiFormSection>
    </template>
    <template
      v-for="extensionTab in extensionTabs"
      :key="extensionTab.key"
      #[extensionTab.key]
    >
      <ExtensionTabSurface>
        <component
          :is="extensionTab.component"
          :iri="resource?.['@id']"
          :data="resource"
        />
      </ExtensionTabSurface>
    </template>
    <template #routes>
      <RoutesTabManage
        v-if="isAdding && !missing"
        v-model="newRoutePath"
        v-model:live-at="newRouteLiveAt"
        v-model:live-until="newRouteLiveUntil"
        v-model:awaiting-date="newRouteAwaitingDate"
        current-path=""
        :locked-prefix="newRouteDefaults.lockedPrefix.value"
        :recommended-path="newRouteDefaults.recommendedPath.value"
        :recommended-from="localResourceData?.title || undefined"
        :path-error="form.fieldErrors['route.path'] ?? form.fieldErrors.route"
        :live-until-error="form.fieldErrors['route.liveUntil']"
        :noun="createNoun"
        optional
      />
      <RoutesTab
        v-else-if="resource && resource.hasOwnProperty('@id')"
        :page-resource="resource as CwaResource"
        :draft="localResourceData"
        @reload="loadResource"
        @open-page="openPage"
        @go-to="goToPath"
      />
    </template>
    <template #info>
      <CwaUiFormSection>
        <ResourceIdDetail
          :iri="localResourceData?.['@id']"
          data-testid="page-id"
        />
      </CwaUiFormSection>
      <CwaUiFormSection
        title="History"
        :columns="2"
      >
        <dl
          v-for="entry in history"
          :key="entry.label"
          class="cwa:m-0"
        >
          <dt class="cwa:text-label cwa:text-fg">
            {{ entry.label }}
          </dt>
          <dd class="cwa:m-0 cwa:mt-1.5 cwa:text-control cwa:text-fg-secondary">
            {{ entry.value }}
          </dd>
        </dl>
      </CwaUiFormSection>
      <CwaUiFormSection
        v-if="isDisplayedPage"
        title="Cache"
        description="Visitors may see a cached copy for a while after a change."
      >
        <PagePurgeCache />
      </CwaUiFormSection>
      <CwaUiFormSection
        title="Delete this page"
        :description="deleteSentence"
        data-testid="page-delete-section"
      >
        <div>
          <CwaUiButton
            tone="danger"
            :label="checkingDelete ? 'Checking' : 'Delete page'"
            :loading="checkingDelete || isUpdating"
            data-testid="page-delete"
            @click="handleDeleteClick"
          />
        </div>
      </CwaUiFormSection>
    </template>
  </CwaUiDialog>
</template>

<script setup lang="ts">
import { pagesConfig } from '#build/cwa-config'
import ResourceIdDetail from '#cwa/templates/components/core/admin/ResourceIdDetail.vue'
import { capitalise, pageDataNames } from '#cwa/admin/page-data-names'
import { computed, onMounted, ref, useTemplateRef, watch, watchEffect } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { consola } from 'consola'
import { useRoute, useRouter } from 'vue-router'
import { followMovedRoute } from '#cwa/admin/moved-route'
import { navigateTo, useCwa } from '#imports'
import { componentNames } from '#components'
import CwaUiDialog from '#cwa/templates/components/ui/Dialog.vue'
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import CwaUiInput from '#cwa/templates/components/ui/Input.vue'
import CwaUiTextarea from '#cwa/templates/components/ui/Textarea.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaUiSegmented from '#cwa/templates/components/ui/Segmented.vue'
import CwaReveal from '#cwa/templates/components/core/ui/Reveal.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import EyeGlyph from '#cwa/templates/components/ui/icon/EyeIcon.vue'
import RoutesTab from '#cwa/templates/components/core/admin/RoutesTab.vue'
import RoutesTabManage from '#cwa/templates/components/core/admin/RoutesTabManage.vue'
import { useRouteDefaults } from '#cwa/templates/components/core/admin/route-defaults'
import PagePurgeCache from '#cwa/templates/components/core/admin/PagePurgeCache.vue'
import DeclaredField from '#cwa/templates/components/core/admin/DeclaredField.vue'
import ExtensionTabSurface from '#cwa/templates/components/core/admin/ExtensionTabSurface.vue'
import { warnUnknownPageMark } from '#cwa/admin/page-mark-warning'
import { pageDataTabsFor } from '#cwa/admin/extension-page-data'
import type { ExtensionPageDataTab } from '#cwa/admin/extension-page-data'
import type { CwaApiDocumentationDataInterface } from '#cwa/storage/stores/api-documentation/state'
// @ts-ignore
import { extensionPageDataTabs } from '#build/cwa-extension-page-data'
import type { MenuEntry } from '#cwa/templates/components/core/ui/menu-entries'
import type { DialogTab } from '#cwa/templates/components/core/ui/dialog-form'
import type { SelectOption } from '#cwa/composables/cwa-select'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import { selectedStyleKeys } from '#cwa/composables/cwa-styles'
import type { CwaStyles } from '#cwa/types'
import { fetchTemplateCounts, pageDeleteConfirmLines, pageDeleteLines } from '#cwa/admin/page-delete'
import type { PageDeleteFacts } from '#cwa/admin/page-delete'
import { useItemPage } from '#cwa-layer/_composables/useItemPage'
import { useParentPageLoader } from '#cwa-layer/_composables/useParentPageLoader'
import { useParentPageDataLoader } from '#cwa-layer/_composables/useParentPageDataLoader'
import { useDynamicPageLoader } from '#cwa-layer/_composables/useDynamicPageLoader'
import { useDataType } from '#cwa-layer/_composables/useDataType'
import { fetchAllMembers } from '#cwa-layer/_composables/fetchAllMembers'

const emit = defineEmits<{
  close: []
  reload: []
}>()
const props = defineProps<{ iri?: string, hideViewLink?: boolean, resourceType?: string, openTab?: string, openField?: string }>()

const $cwa = useCwa()
const confirm = useCwaConfirm()
const dialog = useTemplateRef<InstanceType<typeof CwaUiDialog>>('dialog')
const { parentPages, loadParentPageOptions } = useParentPageLoader()
const { dataTypes, dataInstances, loadDataTypes, loadDataInstances, fqcnToEntrypointKey } = useParentPageDataLoader()
const { dynamicPages, loadDynamicPageOptions } = useDynamicPageLoader()

const route = useRoute()
const router = useRouter()
const rootIri = computed(() => {
  const param = route.params.iri
  return props.iri ?? ((Array.isArray(param) ? param[0] : param) || undefined)
})
const displayIri = ref(rootIri.value)

watch(rootIri, (iri) => {
  displayIri.value = iri
})

const isDisplayingPage = computed(() => displayIri.value === 'add' ? props.resourceType === 'Page' : getResourceTypeFromIri(displayIri.value ?? '') === CwaResourceTypes.PAGE)

function getResourceData(iri: string) {
  return $cwa.resources.getResource(iri).value
}

const depthChain = computed(() => {
  const chain: SelectOption[] = []
  let iri: string | null | undefined = rootIri.value
  while (iri) {
    const res = getResourceData(iri)
    chain.unshift({
      label: res?.data?.reference || res?.data?.title || iri,
      value: iri,
    })
    iri = res?.data?.parentPage || res?.data?.parentPageData || null
  }
  return chain
})

const requestedDepths = new Set<string>()
watch(depthChain, (chain) => {
  chain.forEach(({ value }) => {
    const iri = String(value)
    if (iri === 'add' || iri === displayIri.value || getResourceData(iri) || requestedDepths.has(iri)) {
      return
    }
    requestedDepths.add(iri)
    $cwa.fetchResource({ path: iri, shallowFetch: true }).catch(() => undefined)
  })
}, { immediate: true })

const depthOptions = computed(() => depthChain.value.map(option => ({ label: option.label, value: String(option.value) })))

const displayIriModel = computed({
  get: () => displayIri.value,
  set: async (iri: string | null | undefined) => {
    if (!iri || iri === displayIri.value || (dialog.value && !await dialog.value.confirmDiscard())) {
      return
    }
    displayIri.value = iri
  },
})

const parentTypeOptions = [
  { label: 'Nothing', value: 'none' },
  { label: 'A page', value: 'page' },
  { label: 'A data page', value: 'data' },
]

const selectedParentDataType = ref<string | null>(null)
const parentType = ref<string | null>(null)

const parentTypeModel = computed({
  get: () => parentType.value ?? 'none',
  set: (type: string | null | undefined) => {
    parentType.value = type === 'none' || !type ? null : type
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

function isDescendantOfCurrentPage(candidateIri: string): boolean {
  const allPages = parentPages.value ?? []
  const byId = Object.fromEntries(allPages.map(p => [p['@id'], p]))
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

const parentPageOptions = computed<MenuEntry[]>(() => {
  const options: MenuEntry[] = []
  for (const page of parentPages.value ?? []) {
    if (page['@id'] !== rootIri.value && !isDescendantOfCurrentPage(page['@id'])) {
      options.push({ label: page.reference, value: page['@id'] })
    }
  }
  return options
})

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

const createEndpoint = ref(props.resourceType === 'Page' ? '/_/pages' : '')

const linkDefaults = Object.fromEntries(
  ([['parentPage', 'parentPage'], ['parentPageData', 'parentPageData'], ['template', 'page']] as const)
    .flatMap(([queryKey, field]) => typeof route.query[queryKey] === 'string' ? [[field, route.query[queryKey]]] : []),
)

const newRoutePath = ref('')
const newRouteLiveAt = ref<string | null | undefined>()
const newRouteLiveUntil = ref<string | null | undefined>()
const newRouteAwaitingDate = ref(false)

const { isAdding, isLoading, loadFailed, isUpdating, localResourceData, resource, formatDate, deleteResource, saveResource: _saveResource, loadResource, getInternalResourceLink, form } = useItemPage({
  createEndpoint,
  emit,
  resourceType: props.resourceType,
  defaultResource: () => props.resourceType === 'Page'
    ? { isTemplate: false, uiComponent: pageComponentNames.value[0], layout: layouts.value?.[0]?.['@id'] }
    : { ...linkDefaults, page: linkDefaults.page ?? dynamicPages.value?.[0]?.['@id'] },
  endpoint: displayIri,
  routeHashAfterAdd: computed<`#${string}`>(() => (localResourceData.value?.isTemplate ? '#details' : `#${extensionTabs.value[0]?.key ?? 'routes'}`)),
  excludeFields: ['componentGroups'],
  dismissStoredErrors: true,
  validate: (data): Record<string, string> => ({
    ...(isAdding.value && missingOnCreate()),
    ...(data.route && newRouteAwaitingDate.value && { route: 'Choose when the route goes live.' }),
  }),
  savedTitle: () => `${capitalise(createNoun.value)} saved`,
})

const newRouteDefaults = useRouteDefaults(() => localResourceData.value, () => props.resourceType)

watch(isAdding, (adding) => {
  if (adding) {
    form.model('route.path')
    form.model('route.liveUntil')
  }
}, { immediate: true })

watch([newRoutePath, newRouteLiveAt, newRouteLiveUntil], ([path, liveAt, liveUntil]) => {
  const local = localResourceData.value
  if (!local || !isAdding.value) {
    return
  }
  if (path) {
    local.route = { path, ...(liveAt !== undefined && { liveAt }), ...(liveUntil && { liveUntil }) }
  }
  else {
    delete local.route
  }
})

const createNoun = computed(() => isDisplayingPage.value ? 'page' : pageDataNames(props.resourceType || resource.value?.['@type'], apiDocs.value).singular)

const dialogTitle = computed(() => {
  if (isAdding.value) {
    return `New ${createNoun.value}`
  }
  const stored = resource.value
  if (!localResourceData.value) {
    return isDisplayingPage.value ? 'Page' : 'Page data'
  }
  const name = isDisplayingPage.value ? stored?.reference : stored?.title
  return name || (isDisplayingPage.value ? 'Untitled page' : 'Untitled')
})

const pageName = computed(() => (isDisplayingPage.value ? resource.value?.reference : resource.value?.title) || '')

const pageTypeOptions: MenuEntry[] = [
  { label: 'Static', value: 'static', dot: 'cwa:bg-type-static' },
  { label: 'Dynamic', value: 'template', dot: 'cwa:bg-type-dynamic' },
]

const pageTypeModel = {
  ...form.model<boolean>('isTemplate'),
  model: computed({
    get: () => localResourceData.value?.isTemplate ? 'template' : 'static',
    set: (type: string | null | undefined) => {
      localResourceData.value && (localResourceData.value.isTemplate = type === 'template')
    },
  }),
} as ReturnType<typeof form.model<string>>

const kind = computed(() => {
  if (!localResourceData.value) {
    return undefined
  }
  if (isDisplayingPage.value) {
    return { tone: localResourceData.value?.isTemplate ? 'dynamic' as const : 'static' as const }
  }
  return resource.value?.route || localResourceData.value?.isReachableWithoutRoute
    ? { tone: 'success' as const, label: 'Reachable' }
    : { tone: 'warning' as const, label: 'Not reachable' }
})

async function saveResource(close = false) {
  const moved = !isAdding.value && (['parentPage', 'parentPageData'] as const).some(field => (localResourceData.value?.[field] ?? null) !== (resource.value?.[field] ?? null))
  const saved = await _saveResource(close)
  saved && moved && await followMovedRoute($cwa, router)
  return saved
}

const isDisplayedPage = computed(() => !!rootIri.value && rootIri.value === $cwa.resources.displayPageIri.value)

const adminListingLink = computed(() => {
  if (isDisplayingPage.value) {
    return { name: '_cwa-pages', query: { cwa_force: 'true' } }
  }
  const key = resource.value?.['@type'] ? fqcnToEntrypointKey(resource.value['@type']) : undefined
  return key
    ? { name: '_cwa-data-type', params: { type: key }, query: { cwa_force: 'true' } }
    : { name: '_cwa-data', query: { cwa_force: 'true' } }
})

const counts = ref<Pick<PageDeleteFacts, 'templatePages' | 'addresses'>>({})
const checkingDelete = ref(false)

const deleteFacts = computed<PageDeleteFacts>(() => {
  const route = resource.value?.route as string | undefined
  return {
    template: !!resource.value?.isTemplate,
    ...counts.value,
    hasRoute: !!route,
    routePath: route ? $cwa.resources.getResource(route).value?.data?.path : undefined,
    nested: (parentPages.value ?? []).filter(page => page.parentPage === resource.value?.['@id']).length,
  }
})

const deleteSentence = computed(() => pageDeleteLines(deleteFacts.value).map(line => line.text).join(' ') || undefined)

async function dataEndpoints() {
  const docs = await $cwa.getApiDocumentation()
  return (dataTypes.value ?? [])
    .map(type => fqcnToEntrypointKey(type.resourceClass))
    .map(key => key ? docs?.entrypoint?.[key] : undefined)
    .filter((endpoint): endpoint is string => !!endpoint)
}

async function refreshCounts() {
  const iri = resource.value?.['@id']
  if (!iri || !resource.value?.isTemplate) {
    counts.value = {}
    return
  }
  counts.value = await fetchTemplateCounts($cwa, iri, dataEndpoints())
}

async function handleDeleteClick() {
  if (checkingDelete.value) {
    return
  }
  checkingDelete.value = true
  const iri = resource.value?.['@id']
  const [notice] = await Promise.all([
    iri ? import('#cwa/admin/resource-confirm').then(({ editingNotice }) => editingNotice($cwa, iri)).catch(() => undefined) : undefined,
    refreshCounts(),
  ])
  checkingDelete.value = false
  const confirmed = await confirm({
    title: `Delete “${pageName.value || dialogTitle.value}”?`,
    lines: [...(notice ? [{ text: notice }] : []), ...pageDeleteConfirmLines(deleteFacts.value, form.unsavedFields.length)],
    keep: 'Don\'t delete',
    go: 'Delete page',
    typed: pageName.value.trim() ? { noun: 'page name', value: pageName.value } : undefined,
  })
  if (!confirmed) {
    return
  }
  const destination = adminListingLink.value
  const onDeleted = isDisplayedPage.value
    ? async () => {
      form.discard()
      await navigateTo(destination)
    }
    : () => form.discard()
  return deleteResource(undefined, onDeleted, true)
}

let leaving = false

function onClose() {
  if (!leaving || props.iri) {
    emit('close')
  }
}

async function leaveTo(to: RouteLocationRaw) {
  leaving = true
  const closed = await dialog.value?.requestClose()
  leaving = false
  if (!closed) {
    return false
  }
  await navigateTo(to)
  return true
}

async function viewOnSite() {
  const iri = resource.value?.['@id']
  if (iri) {
    await leaveTo({ ...getInternalResourceLink(iri), query: { cwa_force: 'true' } })
  }
}

async function openPage(iri: string) {
  if (depthChain.value.some(option => option.value === iri)) {
    displayIriModel.value = iri
    return
  }
  await leaveTo({ name: '_cwa-routes-iri', params: { iri }, query: { cwa_force: 'true' } })
}

async function goToPath(path: string) {
  await leaveTo({ path, query: { cwa_force: 'true' } })
}

async function goToTemplate() {
  const page = localResourceData.value?.page
  if (page && await leaveTo({ ...getInternalResourceLink(page), query: { cwa_force: 'true' } })) {
    $cwa.admin.toggleEdit(false)
  }
}

const history = computed(() => [
  { label: 'Created', value: localResourceData.value?.createdAt ? formatDate(localResourceData.value.createdAt) : '—' },
  { label: 'Updated', value: (localResourceData.value?.modifiedAt || localResourceData.value?.updatedAt) ? formatDate(localResourceData.value.modifiedAt || localResourceData.value.updatedAt) : '—' },
])

const layouts = ref<CwaResource[]>()

async function loadLayoutOptions() {
  layouts.value = await fetchAllMembers($cwa, '/_/layouts')
}

const missing = computed<{ title: string, text: string, action: string, to: RouteLocationRaw } | undefined>(() => {
  if (!isAdding.value) {
    return undefined
  }
  if (isDisplayingPage.value) {
    return layouts.value?.length === 0
      ? { title: 'Create a layout first', text: 'A page is shown inside a layout, and there are none yet.', action: 'Create a layout', to: { name: '_cwa-layouts-iri', params: { iri: 'add' }, query: { cwa_force: 'true' } } }
      : undefined
  }
  return dynamicPages.value?.length === 0
    ? { title: 'Create a template page first', text: `A ${createNoun.value} is built from a template page, and there are none yet.`, action: 'Create a template page', to: { name: '_cwa-pages-iri', params: { iri: 'add' }, query: { cwa_force: 'true' } } }
    : undefined
})

const layoutOptions = computed<MenuEntry[]>(() => (layouts.value ?? []).map(layout => ({
  label: layout.reference,
  value: layout['@id'],
})))

const pageComponentNames = computed(() => componentNames.filter(n => n.startsWith('CwaPage')))

function cleanUiName(componentName: string) {
  return componentName.replace(/^CwaPage/, '')
}

function fullPageUiName(uiComponent: string | null | undefined) {
  return uiComponent ? 'CwaPage' + cleanUiName(uiComponent) : uiComponent
}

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

const { pageDataConfig } = useDataType(computed(() => resource.value?.['@type']))

const declaredTabs = computed(() => isDisplayingPage.value ? [] : pageDataConfig.value?.tabs ?? [])
const declaredFields = computed(() => declaredTabs.value.flatMap(declaredTab => declaredTab.fields))

watch(declaredFields, fields => fields.forEach(({ field }) => form.model(field)), { immediate: true })

function isEmpty(value: unknown) {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)
}

function missingOnCreate() {
  return Object.fromEntries(declaredFields.value
    .filter(({ field, requiredOnCreate }) => requiredOnCreate && isEmpty(form.model(field).model.value))
    .map(({ field }) => [field, 'This is required.']))
}

const pageFields: Record<string, string> = { reference: 'Reference', layout: 'Layout', uiComponent: 'Page UI', uiClassNames: 'Style', title: 'SEO page title', metaDescription: 'SEO meta description', parentPage: 'Parent page', parentPageData: 'Parent data' }
const pageDataFields: Record<string, string> = { title: 'Title', metaDescription: 'SEO meta description', page: 'Dynamic page', parentPage: 'Parent page', parentPageData: 'Parent data' }
const detailsFields = computed(() => isDisplayingPage.value ? pageFields : pageDataFields)

const apiDocs = ref<CwaApiDocumentationDataInterface>()

const extensionTabs = computed(() => isDisplayingPage.value
  ? []
  : pageDataTabsFor(extensionPageDataTabs as ExtensionPageDataTab[], {
      docs: apiDocs.value,
      className: props.resourceType || resource.value?.['@type'],
      hasRole: role => $cwa.auth.hasRole(role),
      hidden: pageDataConfig.value?.hideExtensionTabs,
    }))

const declaredDialogTabs = computed<DialogTab[]>(() => declaredTabs.value.map(({ key, label, fields }) => ({
  key,
  label,
  fields: Object.fromEntries(fields.map(declaredField => [declaredField.field, declaredField.label])),
})))

const tabs = computed<DialogTab[]>(() => {
  if (isAdding.value) {
    return [
      { label: 'Details', key: 'details', fields: detailsFields.value },
      ...declaredDialogTabs.value.map(declaredTab => missing.value ? { ...declaredTab, disabled: `${missing.value.title}.` } : declaredTab),
      missing.value ? { label: 'Routes', key: 'routes', disabled: `${missing.value.title}.` } : { label: 'Routes', key: 'routes', fields: { 'route': 'Route path', 'route.path': 'Route path', 'route.liveUntil': 'Ends' } },
    ]
  }
  return [
    { label: 'Details', key: 'details', fields: detailsFields.value },
    ...declaredDialogTabs.value,
    ...extensionTabs.value.map(extensionTab => ({ label: extensionTab.label, key: extensionTab.key })),
    { label: 'Routes', key: 'routes', ...(!isDisplayingPage.value && { fields: { isReachableWithoutRoute: 'Public without a route' } }) },
    { label: 'Info', key: 'info' },
  ]
})

function tabFromHash(hash: string) {
  const key = hash.replace(/^#/, '')
  return tabs.value.some(item => item.key === key && !item.disabled) ? key : 'details'
}

const wantedTab = computed(() => props.openTab ?? route.hash ?? '')
const tab = ref(tabFromHash(wantedTab.value))

watch(wantedTab, (wanted) => {
  tab.value = tabFromHash(wanted)
})

const docsSettled = ref(false)
const tabsSettled = computed(() => docsSettled.value && !!resource.value)
const namedTab = computed(() => props.openTab === 'details' ? undefined : props.openTab)
const openFieldTab = computed(() => tabs.value.find(item => item.key === namedTab.value)?.key)
const fieldToOpen = computed(() => !namedTab.value || openFieldTab.value || tabsSettled.value ? props.openField : undefined)

if (import.meta.env.DEV) {
  watch(tabsSettled, (settled) => {
    settled && namedTab.value && !openFieldTab.value && warnUnknownPageMark('data-cwa-page-tab', namedTab.value)
  })
}

watch(() => tabs.value.map(item => item.key).join(), () => {
  const fromHash = tabFromHash(wantedTab.value)
  if (!tabs.value.some(item => item.key === tab.value) || (tab.value === 'details' && fromHash !== 'details')) {
    tab.value = fromHash
  }
})

watch(tab, key => key === 'info' && refreshCounts())

watch(selectedParentDataType, (key, oldKey) => {
  if (oldKey && localResourceData.value) localResourceData.value.parentPageData = null
  if (key) loadDataInstances(key)
})

watch(localResourceData, (data, oldData) => {
  if (data?.parentPage) parentType.value = 'page'
  else if (data?.parentPageData) parentType.value = 'data'
  else parentType.value = null

  if (data && !oldData && data.parentPageData) {
    const pdResource = $cwa.resources.getResource(data.parentPageData).value
    const pdType = pdResource?.data?.['@type']
    if (pdType) {
      const key = fqcnToEntrypointKey(pdType)
      if (key) selectedParentDataType.value = key
    }
  }
}, { immediate: true })

watchEffect(async () => {
  if (!props.resourceType || props.resourceType === 'Page') {
    return
  }
  const docs = await $cwa.getApiDocumentation()
  createEndpoint.value = docs?.entrypoint?.[fqcnToEntrypointKey(props.resourceType) || ''] || ''
})

function logFailure(what: string) {
  return (error: unknown) => {
    consola.error(`[CWA] Could not load the ${what}`, error)
  }
}

onMounted(async () => {
  await Promise.all([
    loadLayoutOptions().catch(logFailure('layouts')),
    loadDynamicPageOptions().catch(logFailure('template pages')),
    loadParentPageOptions().catch(logFailure('parent pages')),
    loadDataTypes().catch(logFailure('page data types')),
    $cwa.getApiDocumentation().then((docs) => {
      apiDocs.value = docs
    }).catch(logFailure('API documentation')).finally(() => {
      docsSettled.value = true
    }),
  ])
  if (!isAdding.value || !localResourceData.value) {
    return
  }
  if (isDisplayingPage.value) {
    localResourceData.value.layout ||= layouts.value?.[0]?.['@id']
    return
  }
  localResourceData.value.page ||= dynamicPages.value?.[0]?.['@id']
})
</script>
