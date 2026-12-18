<!-- The Dashboard's Needs attention list: maintenance mode, blocked search engines and missing files. -->
<template>
  <div
    v-if="items.length"
    data-testid="dashboard-attention"
  >
    <h2
      :id="headingId"
      class="cwa:m-0 cwa:mb-section-head cwa:text-section cwa:text-fg"
    >
      Needs attention
    </h2>
    <ul
      :aria-labelledby="headingId"
      class="cwa:m-0 cwa:list-none cwa:bg-surface cwa:p-0"
    >
      <li
        v-for="item in items"
        :key="item.id"
        class="cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-x-3 cwa:gap-y-1 cwa:border-b cwa:border-surface-raised cwa:px-4.5 cwa:py-3.5 cwa:last:border-b-0"
      >
        <span
          aria-hidden="true"
          class="cwa:size-2 cwa:shrink-0 cwa:rounded-toggle cwa:bg-warning"
        />
        <div
          :id="`${headingId}-${item.id}`"
          class="cwa:min-w-0 cwa:flex-1"
        >
          <p class="cwa:m-0 cwa:text-control cwa:font-semibold cwa:text-fg">
            {{ item.label }}
          </p>
          <p class="cwa:m-0 cwa:text-helper cwa:text-fg-muted">
            {{ item.text }}
          </p>
        </div>
        <NuxtLink
          :to="item.to"
          :aria-describedby="`${headingId}-${item.id}`"
          :class="[focusRing, 'cwa:inline-flex cwa:items-center cwa:text-label cwa:text-accent-fg cwa:no-underline cwa:hover:underline cwa:hover:underline-offset-2 cwa:pointer-coarse:min-h-hit']"
        >{{ item.link }}</NuxtLink>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'
import { computed, onMounted, ref, useId } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { useCwa } from '#cwa/composables/cwa'
import type { SiteConfigParams } from '#cwa/types'
import { useOrphanedFileReport } from '#cwa-layer/_composables/useOrphanReport'
import { robotsTxtWarnings } from '#cwa-layer/_composables/useSiteSettingsForm'

interface Item {
  id: string
  label: string
  text: string
  link: string
  to: RouteLocationRaw
}

const $cwa = useCwa()
const headingId = useId()
const config = ref<SiteConfigParams>()
const { missingCount, loadReport } = useOrphanedFileReport()

const items = computed(() => {
  const found: Item[] = []
  if (config.value?.maintenanceModeEnabled) {
    found.push({ id: 'maintenance', label: 'Maintenance mode is on', text: 'Visitors can\'t see the site.', link: 'Open maintenance settings', to: { name: '_cwa-settings', hash: '#maintenance' } })
  }
  const notIndexed = config.value?.indexable === false
  if (notIndexed || robotsTxtWarnings(config.value?.robotsText).length) {
    found.push({ id: 'search-engines', label: 'Search engines are blocked', text: notIndexed ? '“Allow your website to be indexed” is off.' : 'The custom robots.txt keeps the site out of search results.', link: 'Open SEO settings', to: { name: '_cwa-settings', hash: '#seo' } })
  }
  if (missingCount.value) {
    found.push({ id: 'missing-files', label: missingCount.value === 1 ? '1 file is missing' : `${missingCount.value} files are missing`, text: 'Pages may have broken images or downloads.', link: 'Review files', to: { name: '_cwa-orphaned' } })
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
