<!-- An extension's admin area: its heading, its groups as a side menu, and a tab for each page the user can open. -->
<template>
  <div
    v-if="area"
    data-testid="extension-area"
    class="cwa:mx-auto cwa:w-full"
    :class="{ 'cwa:max-w-[85.25rem] cwa:lg:grid cwa:lg:grid-cols-[13.25rem_minmax(0,1fr)]': hasMenu }"
  >
    <div
      class="cwa:w-full cwa:px-4 cwa:pt-10 cwa:pb-6 cwa:sm:px-8"
      :class="hasMenu ? 'cwa:lg:col-span-2' : 'cwa:mx-auto cwa:max-w-6xl'"
    >
      <h1 class="cwa:m-0 cwa:text-[1.75rem] cwa:leading-tight cwa:font-semibold cwa:text-fg">
        {{ area.label }}
      </h1>
    </div>
    <SideNav
      v-if="hasMenu"
      :label="area.label"
      :items="menu"
      class="cwa:px-4 cwa:sm:px-8 cwa:lg:pe-0"
      :class="{ 'cwa:max-lg:pb-2': hasTabs }"
    />
    <div class="cwa:min-w-0">
      <div
        v-if="hasTabs"
        class="cwa:mx-auto cwa:w-full cwa:max-w-6xl cwa:px-4 cwa:sm:px-8"
      >
        <div
          role="tablist"
          :aria-label="section?.label ?? area.label"
          class="cwa:relative cwa:flex cwa:h-hit cwa:items-stretch cwa:overflow-x-auto cwa:border-b cwa:border-line cwa:[scrollbar-width:none]"
        >
          <NuxtLink
            v-for="(tab, index) in tabs"
            :id="`${tabsId}-${tab.path}`"
            :key="tab.path"
            :to="{ name: tab.name }"
            role="tab"
            :aria-selected="tab.selected ? 'true' : 'false'"
            :aria-controls="panelId"
            :tabindex="tab.selected ? 0 : -1"
            data-testid="extension-area-tab"
            class="cwa:relative cwa:inline-flex cwa:shrink-0 cwa:items-center cwa:gap-2 cwa:whitespace-nowrap cwa:px-4 cwa:text-label cwa:transition-colors cwa:duration-(--cwa-duration-fast)"
            :class="[focusRingInset, tab.selected ? 'cwa:text-fg' : 'cwa:text-fg-muted cwa:hover:text-fg']"
            @keydown="onTabKey($event, index)"
          >
            {{ tab.label }}
            <CwaUiBadge
              v-if="tab.count"
              tone="accent"
            >
              {{ tab.count }}
            </CwaUiBadge>
          </NuxtLink>
          <TabIndicator />
        </div>
      </div>
      <div
        :id="panelId"
        :role="hasTabs ? 'tabpanel' : undefined"
        :class="{ 'cwa:pt-6': hasTabs || hasMenu, 'cwa:lg:pt-0': !hasTabs }"
        :aria-labelledby="hasTabs && selectedTab ? `${tabsId}-${selectedTab.path}` : undefined"
      >
        <NuxtPage />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { tabKeyTarget } from '#cwa/templates/components/core/ui/tab-keys'
import { focusRingInset } from '#cwa/templates/components/core/ui/focus-ring'
import { computed, nextTick, provide, useId } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAreaCounts } from '#cwa/admin/extensions/area-counts'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import SideNav from '#cwa/templates/components/core/ui/SideNav.vue'
import TabIndicator from '#cwa/templates/components/core/ui/TabIndicator.vue'
import { areaHeadingKey } from '#cwa/templates/components/core/ui/field-keys'
import { useCwa } from '#cwa/composables/cwa'
import { areaSections, extensionRouteName, openablePages } from '#cwa/build-shared/extension-areas'
import type { CwaExtensionArea, CwaExtensionAreaPage, CwaExtensionCountsModule } from '#cwa/build-shared/extension-areas'
// @ts-ignore
import { extensionAreas, extensionCounts } from '#build/cwa-extension-areas'

const $cwa = useCwa()
const route = useRoute()
const router = useRouter()
const tabsId = useId()
const panelId = `${tabsId}-panel`
provide(areaHeadingKey, true)

const area = computed(() => (extensionAreas as CwaExtensionArea[]).find(candidate => route.matched.some(record => record.name === extensionRouteName(candidate.segment))))

const pages = computed(() => area.value ? openablePages(area.value, role => $cwa.auth.hasRole(role)) : [])
const sections = computed(() => areaSections(pages.value))
const section = computed(() => sections.value.find(candidate => candidate.pages.some(isOpen)))
const countOf = useAreaCounts(area.value && (extensionCounts as Record<string, () => Promise<CwaExtensionCountsModule>>)[area.value.segment])

function nameOf(page: CwaExtensionAreaPage) {
  return extensionRouteName(area.value!.segment, page.path)
}

function isOpen(page: CwaExtensionAreaPage) {
  return route.matched.some(record => record.name === nameOf(page))
}

const hasMenu = computed(() => sections.value.length > 1)
const menu = computed(() => sections.value.map(entry => ({
  key: entry.pages[0]!.path,
  label: entry.label,
  to: { name: nameOf(entry.pages[0]!) },
  current: entry === section.value,
  count: countOf(entry.pages.map(page => page.path)),
})))

const tabs = computed(() => (sections.value.length ? section.value?.pages ?? [] : pages.value).map(page => ({
  path: page.path,
  label: page.label,
  name: nameOf(page),
  selected: isOpen(page),
  count: countOf([page.path]),
})))
const hasTabs = computed(() => !sections.value.length || tabs.value.length > 1)

const selectedTab = computed(() => tabs.value.find(tab => tab.selected))

function onTabKey(event: KeyboardEvent, index: number) {
  const target = tabKeyTarget(event, index, tabs.value.length)
  if (target === undefined) {
    return
  }
  const next = tabs.value[target]!
  router.push({ name: next.name })
  nextTick(() => document.getElementById(`${tabsId}-${next.path}`)?.focus())
}
</script>
