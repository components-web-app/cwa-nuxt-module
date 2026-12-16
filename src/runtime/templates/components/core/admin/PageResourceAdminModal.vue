<!-- The page and page data dialog: Details, Routes, Info and extension tabs, for adding and editing. -->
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
        <PageDetailsFields
          v-if="isDisplayingPage"
          :layout-options="layoutOptions"
          :ui-model="pageUiModel"
          :ui-options="pageComponentOptions"
          :style-model="pageStyleModel"
          :style-options="pageStyleOptions"
        />
        <PageDataDetailsFields
          v-else
          :page-options="pageOptions"
          :has-template="!!localResourceData?.page"
          @go-to-template="goToTemplate"
        />
        <PageNestingFields
          v-model:parent-type="parentTypeModel"
          v-model:data-type="selectedParentDataType"
          :parent-page-options="parentPageOptions"
          :data-type-options="dataTypeOptions"
          :data-instance-options="dataInstanceOptions"
        />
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
      <PageInfoTab
        :iri="localResourceData?.['@id']"
        :history="history"
        :is-displayed-page="isDisplayedPage"
        :delete-sentence="deleteSentence"
        :checking-delete="checkingDelete"
        :deleting="isUpdating"
        @delete="deletePage"
      />
    </template>
  </CwaUiDialog>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef, watch, watchEffect } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { useRoute, useRouter } from 'vue-router'
import { pageDataNames } from '#cwa/admin/pages/page-data-names'
import { capitalise } from '#cwa/utils/text'
import { followMovedRoute } from '#cwa/admin/pages/moved-route'
import { navigateTo, useCwa } from '#imports'
import CwaUiDialog from '#cwa/templates/components/ui/Dialog.vue'
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaUiSegmented from '#cwa/templates/components/ui/Segmented.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import EyeGlyph from '#cwa/templates/components/ui/icon/EyeIcon.vue'
import RoutesTab from '#cwa/templates/components/core/admin/RoutesTab.vue'
import RoutesTabManage from '#cwa/templates/components/core/admin/RoutesTabManage.vue'
import { useRouteDefaults } from '#cwa/templates/components/core/admin/route-defaults'
import DeclaredField from '#cwa/templates/components/core/admin/DeclaredField.vue'
import ExtensionTabSurface from '#cwa/templates/components/core/admin/ExtensionTabSurface.vue'
import PageDetailsFields from '#cwa/templates/components/core/admin/PageDetailsFields.vue'
import PageDataDetailsFields from '#cwa/templates/components/core/admin/PageDataDetailsFields.vue'
import PageNestingFields from '#cwa/templates/components/core/admin/PageNestingFields.vue'
import PageInfoTab from '#cwa/templates/components/core/admin/PageInfoTab.vue'
import { usePageDepths } from '#cwa/templates/components/core/admin/page-depths'
import { logLoadFailure, pageTypeOptions, usePageDetailsOptions } from '#cwa/templates/components/core/admin/page-details-options'
import { usePageDelete } from '#cwa/templates/components/core/admin/page-delete-action'
import { warnUnknownPageMark } from '#cwa/admin/editing/page-mark-warning'
import { pageDataTabsFor } from '#cwa/admin/pages/extension-page-data'
import type { ExtensionPageDataTab } from '#cwa/admin/pages/extension-page-data'
import type { CwaApiDocumentationDataInterface } from '#cwa/storage/stores/api-documentation/state'
// @ts-ignore
import { extensionPageDataTabs } from '#build/cwa-extension-page-data'
import type { DialogTab } from '#cwa/templates/components/core/ui/dialog-form'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import { useItemPage } from '#cwa-layer/_composables/useItemPage'
import { useDataType } from '#cwa-layer/_composables/useDataType'

const emit = defineEmits<{
  close: []
  reload: []
}>()
const props = defineProps<{ iri?: string, hideViewLink?: boolean, resourceType?: string, openTab?: string, openField?: string }>()

const $cwa = useCwa()
const dialog = useTemplateRef<InstanceType<typeof CwaUiDialog>>('dialog')

const route = useRoute()
const router = useRouter()
const rootIri = computed(() => {
  const param = route.params.iri
  return props.iri ?? ((Array.isArray(param) ? param[0] : param) || undefined)
})

const { displayIri, depthChain, depthOptions, displayIriModel, isDepth } = usePageDepths({
  rootIri,
  confirmDiscard: () => dialog.value ? dialog.value.confirmDiscard() : true,
})

const isDisplayingPage = computed(() => displayIri.value === 'add' ? props.resourceType === 'Page' : getResourceTypeFromIri(displayIri.value ?? '') === CwaResourceTypes.PAGE)

const apiDocs = ref<CwaApiDocumentationDataInterface>()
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

const {
  load: loadDetailsOptions,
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
} = usePageDetailsOptions({ rootIri, localResourceData, form, apiDocs })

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

const { checkingDelete, deleteSentence, refreshCounts, deletePage } = usePageDelete({
  resource,
  form,
  isPage: isDisplayingPage,
  isDisplayedPage,
  name: pageName,
  title: dialogTitle,
  parentPages,
  dataTypes,
  fqcnToEntrypointKey,
  deleteResource,
})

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
  if (isDepth(iri)) {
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

watchEffect(async () => {
  if (!props.resourceType || props.resourceType === 'Page') {
    return
  }
  const docs = await $cwa.getApiDocumentation()
  createEndpoint.value = docs?.entrypoint?.[fqcnToEntrypointKey(props.resourceType) || ''] || ''
})

onMounted(async () => {
  await Promise.all([
    loadDetailsOptions(),
    $cwa.getApiDocumentation().then((docs) => {
      apiDocs.value = docs
    }).catch(logLoadFailure('API documentation')).finally(() => {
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
