<!-- The admin header: menu, quick links, edit toggle, path selector, status and notices. -->
<template>
  <div class="cwa:admin-font">
    <a
      :href="pageIsAdmin ? '#cwa-admin-main' : '#'"
      :class="[focusRingInset, 'cwa:sr-only cwa:focus-visible:not-sr-only cwa:focus-visible:fixed cwa:focus-visible:start-2 cwa:focus-visible:top-2 cwa:focus-visible:z-notifications cwa:focus-visible:rounded cwa:focus-visible:bg-surface-menu cwa:focus-visible:px-3 cwa:focus-visible:py-2 cwa:focus-visible:text-control cwa:focus-visible:text-fg']"
      @click.prevent.stop="skipToContent"
    >Skip to content</a>
    <div
      ref="spacer"
      :style="{ height: `${headerTucked ? 0 : headerHeight}px` }"
    />
    <div
      ref="header"
      data-cwa-sticky
      data-testid="header-bar"
      :role="adminChrome ? undefined : 'region'"
      :aria-label="adminChrome ? undefined : 'Site editor'"
      class="cwa:section cwa:border-0 cwa:border-b-2 cwa:border-b-light/30 cwa:fixed cwa:z-manager cwa:flex cwa:items-center cwa:w-full cwa:h-18 cwa:top-0 cwa:dark-blur cwa:transition-[translate] cwa:duration-(--cwa-duration-base) cwa:ease-out cwa:motion-reduce:transition-none"
      :class="[highlightClass, { 'cwa:-translate-y-full': headerTucked, 'cwa:max-sm:h-14 cwa:max-sm:pt-[3px] cwa:max-sm:pb-0 cwa:max-sm:pr-0 cwa:max-sm:pl-0': !adminChrome }]"
      @click.stop
    >
      <div
        :id="headerContentId"
        :inert="headerTucked || undefined"
        class="cwa:relative cwa:z-10 cwa:flex cwa:min-w-0 cwa:flex-1 cwa:justify-between cwa:items-center cwa:max-sm:gap-x-2"
        :class="adminChrome ? 'cwa:sm:grid cwa:sm:grid-cols-[minmax(max-content,1fr)_minmax(0,4fr)_minmax(max-content,1fr)] cwa:sm:gap-x-4' : 'cwa:max-sm:self-stretch'"
      >
        <div
          data-testid="header-start"
          class="cwa:flex cwa:shrink-0 cwa:items-center cwa:justify-start cwa:gap-x-4"
          :class="{ 'cwa:max-sm:contents': !adminChrome }"
        >
          <template v-if="adminChrome">
            <CwaUiButton
              label="View site"
              :icon="EyeIcon"
              @click="viewSite"
            />
          </template>
          <template v-else-if="$cwa.auth.canEdit.value">
            <CwaUiButton
              variant="solid"
              class="cwa:min-w-24 cwa:max-sm:order-5 cwa:max-sm:self-stretch cwa:max-sm:h-auto! cwa:max-sm:min-w-14"
              :label="$cwa.admin.isEditing ? 'Done' : 'Edit'"
              :loading="!$cwa.admin.isEditing && $cwa.resources.isLoading.value"
              @click="toggleEditing"
            />
            <CwaUiMenu
              v-if="unpublished.length"
              :items="unpublishedItems"
              label="Unpublished on this page"
              side="bottom"
              align="end"
            >
              <button
                type="button"
                data-testid="unpublished-count"
                :aria-label="`${unpublished.length} unpublished on this page`"
                :class="[focusRingInset, 'cwa:max-sm:order-4 cwa:max-sm:self-stretch cwa:flex cwa:items-center cwa:justify-center cwa:min-w-11 cwa:pointer-coarse:min-h-hit cwa:cursor-pointer']"
              >
                <span class="cwa:flex cwa:min-w-5 cwa:h-5 cwa:px-1 cwa:items-center cwa:justify-center cwa:rounded-full cwa:bg-warning cwa:text-helper cwa:font-semibold cwa:text-surface">{{ unpublished.length }}</span>
              </button>
            </CwaUiMenu>
            <button
              v-if="strandedGroups.length"
              type="button"
              data-testid="stranded-groups-warning"
              :class="[focusRingInset, 'cwa:max-sm:order-3 cwa:flex cwa:min-h-hit cwa:items-center cwa:gap-x-1 cwa:px-2 cwa:text-label cwa:text-warning cwa:cursor-pointer cwa:transition-colors cwa:duration-(--cwa-duration-fast) cwa:hover:bg-button']"
              title="Component groups attached to this page are not shown on it"
              :aria-label="`${strandedGroups.length} component groups attached to this page are not shown on it`"
              @click="showStrandedModal = true"
            >
              <WarningIcon
                class="cwa:size-5"
                aria-hidden="true"
              />
              <span aria-hidden="true">{{ strandedGroups.length }}</span>
            </button>
          </template>
          <div
            data-testid="header-presence"
            class="cwa:flex cwa:items-center cwa:empty:hidden cwa:max-sm:order-3"
          >
            <PresenceIndicator />
          </div>
          <CloneModeBar class="cwa:max-sm:order-3" />
        </div>
        <div
          data-testid="header-centre"
          class="cwa:text-center cwa:text-gray-300 cwa:z-manager"
          :class="centreClass"
        >
          <template v-if="!adminChrome">
            <CwaUiButton
              v-if="!$cwa.admin.isEditing && $cwa.resources?.page?.value?.data && $cwa.auth.isAdmin.value"
              :label="editPageLabel"
              :aria-label="`Page settings: ${editPageLabel}`"
              :icon="CogIcon"
              truncate
              data-testid="page-settings"
              @click="showEditPage"
            />
            <path-selector
              v-else-if="$cwa.admin.resourceStackManager.showManager.value"
              :avoid="status"
            />
            <span
              v-else-if="$cwa.navigationDisabled && !cloneSource"
              data-testid="select-prompt"
              class="cwa:block cwa:min-w-0 cwa:truncate cwa:text-label cwa:text-fg-muted cwa:max-sm:pl-4"
            >Select a component to edit</span>
          </template>
          <nav
            v-else
            aria-label="Admin"
            class="cwa:w-full cwa:min-w-0"
          >
            <ul
              ref="list"
              class="cwa:flex cwa:w-full cwa:items-center cwa:justify-center cwa:gap-x-8 cwa:pointer-coarse:gap-x-2 cwa:text-stone-400"
            >
              <li data-top-bar-home>
                <NuxtLink
                  to="/_cwa"
                  :class="linkClass"
                  :aria-current="onDashboard ? 'page' : undefined"
                >
                  <AreaIcon
                    id="dashboard"
                    class="cwa:size-7"
                    data-testid="top-bar-home-icon"
                  />
                  <span class="cwa:sr-only">Dashboard</span>
                </NuxtLink>
              </li>
              <li
                v-for="item in topBar"
                :key="item.id"
                :data-top-bar-id="item.id"
                :hidden="overflowIds.includes(item.id)"
              >
                <NuxtLink
                  :to="item.to"
                  :class="linkClass"
                  :aria-current="item.id === activeId ? 'page' : undefined"
                >
                  <AreaIcon
                    :id="item.id"
                    :svg="item.icon"
                    class="cwa:size-7"
                  />
                  <span class="cwa:sr-only">{{ item.label }}</span>
                </NuxtLink>
              </li>
              <li
                v-if="moreItems.length"
                data-top-bar-more
              >
                <CwaUiMenu
                  :items="moreItems"
                  label="More quick links"
                  side="bottom"
                  align="end"
                >
                  <button
                    type="button"
                    aria-label="More quick links"
                    :class="[linkClass, 'cwa:h-6 cwa:cursor-pointer cwa:aria-expanded:text-accent-fg']"
                  >
                    <svg
                      viewBox="0 0 16 16"
                      aria-hidden="true"
                      fill="currentColor"
                      class="cwa:size-6"
                    ><circle
                      cx="3"
                      cy="8"
                      r="1.6"
                    /><circle
                      cx="8"
                      cy="8"
                      r="1.6"
                    /><circle
                      cx="13"
                      cy="8"
                      r="1.6"
                    /></svg>
                  </button>
                </CwaUiMenu>
              </li>
            </ul>
          </nav>
        </div>
        <div
          data-testid="header-end"
          class="cwa:flex cwa:items-center cwa:justify-self-end cwa:gap-x-4"
          :class="{ 'cwa:max-sm:contents': !adminChrome }"
        >
          <div
            v-if="$cwa.admin.isEditing && (!adminChrome || isLoading || $cwa.resources.newResource.value)"
            ref="status"
            class="cwa:flex cwa:items-center cwa:max-sm:order-3"
          >
            <SpinnerTick
              :is-loading="isLoading"
              :is-pending="!!$cwa.resources.newResource.value"
            />
          </div>
          <div
            v-if="!$cwa.admin.isEditing || adminChrome"
            data-testid="header-menu"
            class="cwa:flex cwa:min-h-9 cwa:items-center cwa:max-sm:order-1 cwa:max-sm:self-stretch"
            :class="{ 'cwa:max-sm:hidden': pageIsAdmin }"
          >
            <Menu />
          </div>
        </div>
      </div>
      <OutdatedContentNotice class="cwa:absolute cwa:top-full cwa:mt-1.5 cwa:left-1/2 cwa:-translate-x-1/2 cwa:z-notifications" />
      <CloneHighlight v-if="cloneSource || clonePlaced" />
      <ResourceLoadingIndicator class="cwa:absolute cwa:top-full cwa:left-0 cwa:z-notifications" />
      <BarTab
        v-if="oneBar"
        ref="headerTab"
        label="Admin header"
        side="top"
        :expanded="!headerTucked"
        :controls="headerContentId"
        data-testid="header-tab"
        @click="show(headerTucked ? 'header' : 'manager')"
      />
    </div>
    <RequestErrors />
    <FailedSaveToasts />
    <PageResourceAdminModal
      v-if="showEditModal && $cwa.resources.displayPageIri.value"
      :iri="$cwa.resources.displayPageIri.value"
      :resource-type="editPageResourceType"
      :hide-view-link="true"
      @close="closeModal"
      @reload="goToAdminPagesView"
    />
    <StrandedComponentGroupsModal
      v-if="showStrandedModal"
      :groups="strandedGroups"
      :targets="shownGroups"
      @close="showStrandedModal = false"
    />
  </div>
</template>

<script setup lang="ts">
import { focusRing, focusRingInset } from '#cwa/templates/components/core/ui/focus-ring'
import AreaIcon from '#cwa/templates/components/core/admin/AreaIcon.vue'
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, useId, useTemplateRef, watch } from 'vue'
import ResourceLoadingIndicator from '../_common/ResourceLoadingIndicator.vue'
import SpinnerTick from '../../../core/ui/SpinnerTick.vue'
import PathSelector from './_parts/PathSelector.vue'
import RequestErrors from './_parts/RequestErrors.vue'
import Menu from './_parts/Menu.vue'
import CloneModeBar from './_parts/CloneModeBar.vue'
import { measureTopBar } from './_parts/top-bar-measure'
import { useCwa, useError, useRoute, useRouter } from '#imports'
import OutdatedContentNotice from '#cwa/templates/components/main/admin/header/_parts/OutdatedContentNotice.vue'
import CogIcon from '#cwa/templates/components/ui/icon/CogIcon.vue'
import WarningIcon from '#cwa/templates/components/ui/icon/WarningIcon.vue'
import PageResourceAdminModal from '#cwa/templates/components/core/admin/PageResourceAdminModal.vue'
import EyeIcon from '#cwa/templates/components/ui/icon/EyeIcon.vue'
import { irisWithin, unpublishedIris } from '#cwa/admin/editing/unpublished-count'
import { resourcesConfig } from '#build/cwa-config'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { isNewResource } from '#cwa/storage/stores/resources/state'
import CwaUiMenu from '#cwa/templates/components/ui/Menu.vue'
import type { MenuItem } from '#cwa/templates/components/core/ui/menu-entries'
import { currentArea, fitTopBar, rememberSitePath, sitePath } from '#cwa/admin/header/top-bar'
import { topBarItems } from '#cwa/build-shared/admin-areas'
import { sitePageLoaded } from '#cwa/admin/header/site-page-loaded'
import { hasPageDataTypes } from '#cwa/admin/pages/page-data-presence'
import type { CwaExtensionArea } from '#cwa/build-shared/extension-areas'
// @ts-ignore
import { extensionAreas } from '#build/cwa-extension-areas'
// @ts-ignore
import { startInEditMode as startsInEditMode, topBarDefault } from '#build/cwa-admin-options'
import { startInEditMode } from '#cwa/admin/editing/start-in-edit-mode'
import { warmInlineEditors } from '#cwa/admin/editing/warm-inline-editors'
import { useStrandedComponentGroups } from '#cwa/admin/components/stranded-component-groups'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'
import { useOneBar } from '#cwa/admin/editing/one-bar'
import BarTab from '#cwa/templates/components/core/admin/BarTab.vue'
import { holdScrollPadding } from '#cwa/admin/editing/scroll-padding'
import { moveFocus } from '#cwa/templates/components/core/ui/move-focus'

const CloneHighlight = defineAsyncComponent(() => import('../resource-manager/_parts/CloneHighlight.vue').then(module => module.default))
const FailedSaveToasts = defineAsyncComponent(() => import('./_parts/FailedSaveToasts.vue').then(module => module.default))
const PresenceIndicator = defineAsyncComponent(() => import('./_parts/PresenceIndicator.vue').then(module => module.default))
const StrandedComponentGroupsModal = defineAsyncComponent(() => import('#cwa/templates/components/core/admin/StrandedComponentGroupsModal.vue').then(module => module.default))

const $cwa = useCwa()
const route = useRoute()
const router = useRouter()

const header = useTemplateRef<undefined | HTMLElement>('header')
const spacer = useTemplateRef<HTMLElement | null>('spacer')
const headerHeight = ref(0)
const headerContentId = useId()
const { oneBar, headerTucked, show } = useOneBar($cwa)
const headerTab = useTemplateRef<InstanceType<typeof BarTab> | null>('headerTab')
const scrollPaddingTop = holdScrollPadding('top')
const status = useTemplateRef<HTMLElement | null>('status')
const list = useTemplateRef<HTMLElement | null>('list')

const error = useError()
const { source: cloneSource, placed: clonePlaced } = useCloneMode($cwa)

const pageIsAdmin = computed(() => route.meta.cwa?.admin)
const isErrorPage = computed(() => !!error.value)
const adminChrome = computed(() => !!pageIsAdmin.value || isErrorPage.value)
const homePath = ref(sitePath($cwa))

watch(() => [route.fullPath, !pageIsAdmin.value && !isErrorPage.value && sitePageLoaded($cwa, route)] as const, ([path, loaded]) => {
  if (loaded) {
    rememberSitePath($cwa, path)
  }
  homePath.value = sitePath($cwa)
}, { immediate: true })

onMounted(() => {
  warmInlineEditors($cwa)
  if (startsInEditMode) {
    startInEditMode($cwa, () => !adminChrome.value)
  }
})

const hasPageData = ref(false)

watch(adminChrome, (shown) => {
  shown && hasPageDataTypes($cwa).then((answer) => {
    hasPageData.value = answer
  })
}, { immediate: true })

const topBar = computed(() => topBarItems(extensionAreas as CwaExtensionArea[], { own: $cwa.auth.user?.adminPreferences?.topBar, developer: topBarDefault }, { hasRole: role => $cwa.auth.hasRole(role), hasPageData: hasPageData.value }))

const activeId = computed(() => currentArea(topBar.value.map(item => ({ id: item.id, path: router.resolve(item.to).path })), route.path))

const onDashboard = computed(() => route.path === '/_cwa')

const linkClass = `${focusRing} cwa:flex cwa:items-center cwa:justify-center cwa:pointer-coarse:min-h-hit cwa:pointer-coarse:min-w-hit cwa:hover:text-white cwa:aria-[current=page]:text-white cwa:transition-colors cwa:duration-(--cwa-duration-fast) cwa:motion-reduce:transition-none`

const toast = useCwaToast()
const unpublished = computed(() => unpublishedIris($cwa.resources.currentResources, !!$cwa.resources.newResource.value))

const layoutIris = computed(() => unpublished.value.length ? irisWithin($cwa.resources.layoutIri.value, iri => $cwa.resources.getChildIris(iri, undefined)) : new Set<string>())

function unpublishedDescription(iri: string, publishedAt?: string) {
  if (isNewResource(iri)) {
    return 'Not added yet'
  }
  const state = publishedAt ? `Scheduled ${formatDateTime(publishedAt)}` : 'Draft'
  return [iri, ...$cwa.resources.findAllPublishableIris(iri)].some(each => layoutIris.value.has(each)) ? `${state} · in the layout` : state
}

const unpublishedItems = computed<MenuItem[]>(() => unpublished.value.map((iri) => {
  const data = isNewResource(iri) ? $cwa.resources.newResource.value?.data : $cwa.resources.currentResources[iri]?.data
  const type = data?.['@type']
  const label = (type && (resourcesConfig as Record<string, { name?: string }>)[type]?.name) || type || 'Component'
  return {
    label,
    description: unpublishedDescription(iri, data?.publishedAt),
    dot: !isNewResource(iri) && data?.publishedAt ? 'cwa:bg-accent-fg' : 'cwa:bg-warning',
    onSelect: async () => {
      const { selectOnPage } = await import('#cwa/admin/editing/manageable-instances')
      selectOnPage($cwa, iri, () => toast.show({
        id: 'unpublished-not-shown',
        tone: 'info',
        title: `${label} isn’t showing on this page`,
        description: 'It may be in a closed tab or section. Open that, then choose it again.',
      }))
    },
  }
}))

const centreClass = computed(() => {
  if (!adminChrome.value) {
    return 'cwa:max-sm:order-2 cwa:max-sm:flex cwa:max-sm:min-w-0 cwa:max-sm:flex-1 cwa:max-sm:justify-start cwa:sm:absolute cwa:sm:left-1/2 cwa:sm:top-1/2 cwa:sm:-translate-x-1/2 cwa:sm:-translate-y-1/2'
  }
  return ['cwa:flex cwa:min-w-0 cwa:flex-1 cwa:justify-center', { 'cwa:max-sm:hidden': pageIsAdmin.value }]
})

const widths = new Map<string, number>()
const overflowIds = ref<string[]>([])

const moreItems = computed<MenuItem[]>(() => topBar.value.filter(item => overflowIds.value.includes(item.id)).map(item => ({
  label: item.label,
  value: item.id,
  onSelect: () => router.push(item.to),
})))

function fit() {
  const element = list.value
  if (!element) {
    return
  }
  const measured = measureTopBar(element)
  for (const [id, width] of Object.entries(measured.widths)) {
    widths.set(id, width)
  }
  const items = topBar.value
  const { overflow } = fitTopBar(items.map(item => widths.get(item.id) ?? 0), measured.available, {
    active: items.findIndex(item => item.id === activeId.value),
    more: measured.more,
  })
  const ids = overflow.map(index => items[index]!.id)
  if (ids.join() !== overflowIds.value.join()) {
    overflowIds.value = ids
  }
}

let resizes: ResizeObserver | undefined

watch([list, () => topBar.value.map(item => item.id).join(), activeId], () => {
  resizes?.disconnect()
  resizes = undefined
  const element = list.value
  if (!element) {
    return
  }
  fit()
  if (typeof ResizeObserver !== 'undefined') {
    resizes = new ResizeObserver(fit)
    resizes.observe(element)
    for (const item of element.children) {
      resizes.observe(item)
    }
  }
}, { flush: 'post', immediate: true })

onBeforeUnmount(() => resizes?.disconnect())

function skipToContent() {
  if (pageIsAdmin.value) {
    document.getElementById('cwa-admin-main')?.focus()
    return
  }
  moveFocus(document.querySelector<HTMLElement>('[data-cwa-page-area]'))
}

function viewSite() {
  if (!isErrorPage.value) {
    router.push(homePath.value)
    return
  }
  const failedPath = router.currentRoute.value.path
  const lastLoaded = router.resolve(homePath.value)
  const target = lastLoaded.path === failedPath ? router.resolve('/') : lastLoaded
  if (target.path === failedPath) {
    window.location.reload()
    return
  }
  router.push(target.fullPath)
}

const showEditModal = ref(false)
const showStrandedModal = ref(false)
const { stranded: strandedGroups, shown: shownGroups } = useStrandedComponentGroups()
const editPageLabel = computed(() => {
  if ($cwa.resources.isDataPage.value) {
    return $cwa.resources.pageData?.value?.data?.title || 'Data Page'
  }
  return $cwa.resources.page?.value?.data?.reference
})

const isLoading = computed(() => $cwa.resourcesManager.requestCount.value > 0)

async function toggleEditing() {
  if (!$cwa.admin.isEditing) {
    $cwa.admin.toggleEdit(true)
    return
  }
  if (!await $cwa.resourcesManager.confirmDiscardAddingResource()) {
    return
  }
  $cwa.admin.toggleEdit(false)
}

const editPageResourceType = computed(() => {
  if ($cwa.resources.isDataPage.value) {
    return $cwa.resources.pageData?.value?.data?.['@type'] || ''
  }
  return 'Page'
})

const highlightClass = computed(() => {
  const tinted = $cwa.admin.isEditing && !adminChrome.value
  const classes = [
    'cwa:before:content-[""] cwa:before:absolute cwa:before:top-0 cwa:before:left-0 cwa:before:w-full cwa:before:h-[3px] cwa:before:transition-colors',
    'cwa:after:content-[""] cwa:after:absolute cwa:after:inset-0 cwa:after:pointer-events-none cwa:after:transition-opacity cwa:after:duration-700 cwa:after:ease-in-out cwa:motion-reduce:after:transition-none',
    tinted ? 'cwa:after:opacity-15' : 'cwa:after:opacity-0',
  ]
  if ($cwa.resources.isDynamicPage.value) {
    return [...classes, 'cwa:before:bg-type-dynamic cwa:after:bg-type-dynamic']
  }
  if ($cwa.resources.isDataPage.value) {
    return [...classes, $cwa.resources.pageData?.value?.data?.route ? 'cwa:before:bg-success cwa:after:bg-success' : 'cwa:before:bg-warning cwa:after:bg-warning']
  }
  if (pageIsAdmin.value) {
    return [...classes, 'cwa:before:bg-stone-400']
  }
  return [...classes, 'cwa:before:bg-type-static cwa:after:bg-type-static']
})

function showEditPage() {
  showEditModal.value = true
}

function closeModal() {
  showEditModal.value = false
}

function goToAdminPagesView() {
  if (pageIsAdmin.value) {
    return
  }
  router.replace('/_cwa/pages')
}

function padScrolling() {
  scrollPaddingTop.set(headerTucked.value ? (headerTab.value?.$el as HTMLElement | undefined)?.clientHeight ?? 0 : headerHeight.value)
}

watch([headerHeight, headerTucked, headerTab], padScrolling, { flush: 'post' })

let pageTopBefore = 0
let movedWithHeader = 0

function scrollPage(by: number) {
  window.scrollBy(0, by)
}

function pageTop() {
  return spacer.value?.getBoundingClientRect().bottom ?? 0
}

watch(headerTucked, () => {
  pageTopBefore = pageTop()
}, { flush: 'pre' })

watch(headerTucked, (tucked) => {
  const target = tucked ? pageTopBefore : pageTopBefore - movedWithHeader
  scrollPage(pageTop() - target)
  movedWithHeader = tucked ? pageTop() - pageTopBefore : 0
}, { flush: 'post' })

onMounted(() => {
  headerHeight.value = header.value?.clientHeight ?? 0
  padScrolling()
})

onBeforeUnmount(() => scrollPaddingTop.release())
</script>
