<!-- The Dashboard's Needs attention list: maintenance mode, blocked search engines and missing files. -->
<template>
  <div
    v-if="items.length"
    data-testid="dashboard-attention"
  >
    <h2
      :id="headingId"
      class="cwa:m-0 cwa:mb-2 cwa:text-section cwa:text-fg-secondary"
    >
      Needs attention
    </h2>
    <CwaUiAlert
      tone="warning"
      :aria-labelledby="headingId"
    >
      <ul class="cwa:m-0 cwa:flex cwa:list-none cwa:flex-col cwa:gap-3 cwa:p-0">
        <li
          v-for="item in items"
          :key="item.id"
        >
          <NuxtLink
            :to="item.to"
            :aria-describedby="`${headingId}-${item.id}`"
            class="cwa:font-semibold cwa:text-fg cwa:underline cwa:underline-offset-2 cwa:outline-1 cwa:outline-transparent cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg"
          >{{ item.label }}</NuxtLink>
          <p
            :id="`${headingId}-${item.id}`"
            class="cwa:m-0"
          >
            {{ item.text }}
          </p>
        </li>
      </ul>
    </CwaUiAlert>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, useId } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import { useCwa } from '#cwa/composables/public/cwa'
import type { SiteConfigParams } from '#cwa/types'
import { useOrphanedFileReport } from '#cwa-layer/_composables/useOrphanReport'
import { robotsTxtWarnings } from '#cwa-layer/_composables/useSiteSettingsForm'

interface Item {
  id: string
  label: string
  text: string
  to: RouteLocationRaw
}

const $cwa = useCwa()
const headingId = useId()
const config = ref<SiteConfigParams>()
const { missingCount, loadReport } = useOrphanedFileReport()

const items = computed(() => {
  const found: Item[] = []
  if (config.value?.maintenanceModeEnabled) {
    found.push({ id: 'maintenance', label: 'Maintenance mode is on', text: 'Visitors can\'t see the site.', to: { name: '_cwa-settings', hash: '#maintenance' } })
  }
  const notIndexed = config.value?.indexable === false
  if (notIndexed || robotsTxtWarnings(config.value?.robotsText).length) {
    found.push({ id: 'search-engines', label: 'Search engines are blocked', text: notIndexed ? '“Allow your website to be indexed” is off.' : 'The custom robots.txt keeps the site out of search results.', to: { name: '_cwa-settings', hash: '#seo' } })
  }
  if (missingCount.value) {
    found.push({ id: 'missing-files', label: missingCount.value === 1 ? '1 file is missing' : `${missingCount.value} files are missing`, text: 'Pages may have broken images or downloads.', to: { name: '_cwa-orphaned' } })
  }
  return found
})

onMounted(() => {
  loadReport()
  $cwa.siteConfig.loadConfig().then((loaded) => {
    config.value = loaded
  }, () => {})
})
</script>
