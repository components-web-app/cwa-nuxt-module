<template>
  <ListHeading title="Dashboard" />
  <div class="cwa:mx-auto cwa:flex cwa:w-full cwa:max-w-4xl cwa:flex-col cwa:gap-section cwa:px-4 cwa:pb-12 cwa:sm:px-8">
    <div
      v-for="group in groups"
      :key="group.id"
    >
      <h2
        :id="`${idPrefix}-${group.id}`"
        class="cwa:m-0 cwa:mb-2 cwa:text-section cwa:text-fg-secondary"
      >
        {{ group.title }}
      </h2>
      <ul
        :aria-labelledby="`${idPrefix}-${group.id}`"
        class="cwa:m-0 cwa:grid cwa:list-none cwa:p-0 cwa:md:grid-cols-2 cwa:md:gap-x-6"
      >
        <DashboardRow
          v-for="row in group.rows"
          :key="row.id"
          :label="row.label"
          :to="row.to"
          :description="row.description"
          @select="signOut"
        >
          <template #icon>
            <component
              :is="row.icon"
              v-if="row.icon"
              class="cwa:size-6"
            />
            <AreaIcon
              v-else
              :id="row.id"
              :svg="row.svg"
              class="cwa:size-full"
            />
          </template>
        </DashboardRow>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, useId } from 'vue'
import type { Component } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import ListHeading from '#cwa/templates/components/core/admin/ListHeading.vue'
import DashboardRow from '#cwa/templates/components/core/admin/DashboardRow.vue'
import AreaIcon from '#cwa/templates/components/core/admin/AreaIcon.vue'
import IconAccount from '#cwa/templates/components/core/assets/IconAccount.vue'
import IconSignOut from '#cwa/templates/components/core/assets/IconSignOut.vue'
import CogIcon from '#cwa/templates/components/ui/icon/CogIcon.vue'
import PenIcon from '#cwa/templates/components/ui/icon/PenIcon.vue'
import { useCwa } from '#cwa/composables/cwa'
import { adminAreas } from '#cwa/admin/top-bar'
import { hasPageDataTypes } from '#cwa/admin/page-data-presence'
import type { CwaExtensionArea } from '#cwa/admin/extension-areas'
import { definePageMeta, useHead } from '#imports'
// @ts-ignore
import { extensionAreas } from '#build/cwa-extension-areas'

interface Row {
  id: string
  label: string
  to?: RouteLocationRaw
  description?: string
  icon?: Component
  svg?: string
}

const $cwa = useCwa()

const idPrefix = useId()
const hasPageData = ref(false)

onMounted(async () => {
  hasPageData.value = await hasPageDataTypes($cwa)
})

const groups = computed(() => {
  const areas = extensionAreas as CwaExtensionArea[]
  const areaRows: Row[] = adminAreas(areas, { hasRole: role => $cwa.auth.hasRole(role), hasPageData: hasPageData.value })
    .map(area => ({ id: area.id, label: area.label, to: area.to, description: area.description, svg: area.icon }))
  const siteRows: Row[] = $cwa.auth.isAdmin.value ? [{ id: 'settings', label: 'Site settings', to: { name: '_cwa-settings' }, description: 'Site name, search engines, maintenance and cache.', icon: CogIcon }] : []
  const accountRows: Row[] = [
    { id: 'account', label: 'My account', to: { name: '_cwa-account' }, icon: IconAccount },
    { id: 'quick-links', label: 'Edit quick links', to: { name: '_cwa-account', hash: '#quick-links' }, icon: PenIcon },
    { id: 'sign-out', label: 'Sign out', icon: IconSignOut },
  ]
  return [
    { id: 'areas', title: 'Areas', rows: areaRows },
    { id: 'site', title: 'Site', rows: siteRows },
    { id: 'account', title: 'Account', rows: accountRows },
  ].filter(group => group.rows.length)
})

async function signOut() {
  if ($cwa.navigationDisabled) {
    return
  }
  await $cwa.auth.signOut()
}

useHead({
  title: 'Dashboard',
})

definePageMeta({
  pageTransition: false,
})
</script>
