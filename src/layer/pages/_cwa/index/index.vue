<!-- The Dashboard: every area the user can open and what needs attention. -->
<template>
  <ListHeading title="Dashboard" />
  <div class="cwa:mx-auto cwa:flex cwa:w-full cwa:max-w-6xl cwa:flex-col cwa:gap-section cwa:px-4 cwa:pb-12 cwa:sm:px-8">
    <DashboardAttention v-if="$cwa.auth.isAdmin.value" />
    <div
      v-for="group in groups"
      :key="group.id"
      :class="{ 'cwa:sm:hidden': group.id === 'account' }"
    >
      <h2
        :id="`${idPrefix}-${group.id}`"
        class="cwa:m-0 cwa:mb-2 cwa:text-section cwa:text-fg-secondary"
      >
        {{ group.title }}
      </h2>
      <ul
        :aria-labelledby="`${idPrefix}-${group.id}`"
        class="cwa:m-0 cwa:grid cwa:list-none cwa:gap-2 cwa:p-0 cwa:sm:grid-cols-2 cwa:sm:gap-4 cwa:lg:grid-cols-3"
      >
        <DashboardCard
          v-for="card in group.cards"
          :key="card.id"
          :label="card.label"
          :to="card.to"
          :description="card.description"
          :total="totals[card.id]"
          @select="signOut"
        >
          <template #icon>
            <component
              :is="card.icon"
              v-if="card.icon"
              class="cwa:size-6"
            />
            <AreaIcon
              v-else
              :id="card.id"
              :svg="card.svg"
              class="cwa:size-full"
            />
          </template>
        </DashboardCard>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useSignOut } from '#cwa/admin/account/sign-out'
import { computed, onMounted, ref, useId } from 'vue'
import type { Component } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import ListHeading from '#cwa/templates/components/core/admin/ListHeading.vue'
import DashboardAttention from '#cwa/templates/components/core/admin/DashboardAttention.vue'
import DashboardCard from '#cwa/templates/components/core/admin/DashboardCard.vue'
import AreaIcon from '#cwa/templates/components/core/admin/AreaIcon.vue'
import IconAccount from '#cwa/templates/components/core/assets/IconAccount.vue'
import IconSignOut from '#cwa/templates/components/core/assets/IconSignOut.vue'
import CogIcon from '#cwa/templates/components/ui/icon/CogIcon.vue'
import { useCwa } from '#cwa/composables/public/cwa'
import { adminAreas } from '#cwa/build-shared/admin-areas'
import { hasPageDataTypes } from '#cwa/admin/pages/page-data-presence'
import { pageDataEntrypointKey, pageDataTypes } from '#cwa/admin/pages/page-data-types'
import type { CwaExtensionArea } from '#cwa/build-shared/extension-areas'
import { definePageMeta, useHead } from '#imports'
// @ts-ignore
import { extensionAreas } from '#build/cwa-extension-areas'

interface Card {
  id: string
  label: string
  to?: RouteLocationRaw
  description?: string
  icon?: Component
  svg?: string
}

const LISTS: Record<string, string> = { pages: '/_/pages', routes: '/_/routes', layouts: '/_/layouts', users: '/users' }

const $cwa = useCwa()

const idPrefix = useId()
const hasPageData = ref(false)
const totals = ref<Record<string, number>>({})

const areas = computed(() => adminAreas(extensionAreas as CwaExtensionArea[], { hasRole: role => $cwa.auth.hasRole(role), hasPageData: hasPageData.value }))

async function listTotal(endpoint: string) {
  const { _data } = await $cwa.fetch({ path: `${endpoint}?perPage=1`, noQuery: true }).response
  return _data?.totalItems
}

async function loadTotal(id: string, endpoints: (string | undefined)[]) {
  if (!endpoints.every(endpoint => endpoint !== undefined)) {
    return
  }
  const counts = await Promise.all(endpoints.map(listTotal)).catch(() => [undefined])
  if (counts.every(count => typeof count === 'number')) {
    totals.value[id] = counts.reduce((sum, count) => sum + count, 0)
  }
}

onMounted(async () => {
  areas.value.forEach(({ id }) => LISTS[id] && loadTotal(id, [LISTS[id]]))
  hasPageData.value = await hasPageDataTypes($cwa)
  if (areas.value.some(({ id }) => id === 'data')) {
    const docs = await $cwa.getApiDocumentation()
    loadTotal('data', pageDataTypes(docs).map(type => docs?.entrypoint?.[pageDataEntrypointKey(type)]))
  }
})

const isExtension = (card: Card) => card.id.startsWith('ext:')

const groups = computed(() => {
  const areaCards: Card[] = areas.value.map(area => ({ id: area.id, label: area.label, to: area.to, description: area.description, svg: area.icon }))
  const siteCards: Card[] = $cwa.auth.isAdmin.value
    ? [{ id: 'settings', label: 'Site settings', to: { name: '_cwa-settings' }, description: 'Site name, search engines, maintenance and cache.', icon: CogIcon }]
    : $cwa.auth.hasRole('ROLE_USER_ADMIN') ? [{ id: 'settings', label: 'Security log', to: { name: '_cwa-settings', hash: '#security' }, description: 'Sign-ins, failed sign-ins and changes to accounts.', icon: CogIcon }] : []
  const accountCards: Card[] = [
    { id: 'account', label: 'My profile', to: { name: '_cwa-account' }, icon: IconAccount },
    { id: 'sign-out', label: 'Sign out', icon: IconSignOut },
  ]
  return [
    { id: 'areas', title: 'Areas', cards: areaCards.filter(card => !isExtension(card)) },
    { id: 'extensions', title: 'Extensions', cards: areaCards.filter(isExtension) },
    { id: 'site', title: 'Site', cards: siteCards },
    { id: 'account', title: 'Account', cards: accountCards },
  ].filter(group => group.cards.length)
})

const signOut = useSignOut()

useHead({
  title: 'Dashboard',
})

definePageMeta({
  pageTransition: false,
})
</script>
