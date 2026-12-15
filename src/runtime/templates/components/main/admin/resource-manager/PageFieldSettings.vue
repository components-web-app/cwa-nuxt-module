<!-- Opens the page settings dialog for a clicked page field or tab, and leaves a deleted page. -->
<template>
  <PageResourceAdminModal
    :iri="target.iri"
    :resource-type="resourceType"
    :open-tab="target.tab ?? 'details'"
    :open-field="target.field"
    hide-view-link
    @close="$emit('close')"
    @reload="leaveDeletedPage"
  />
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'
import PageResourceAdminModal from '#cwa/templates/components/core/admin/PageResourceAdminModal.vue'
import { useCwa } from '#cwa/composables/public/cwa'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import type { PageFieldTarget } from '#cwa/admin/editing/page-fields'

const { target } = defineProps<{ target: PageFieldTarget }>()
defineEmits<{ close: [] }>()

const $cwa = useCwa()
const router = useRouter()
const resourceType = getResourceTypeFromIri(target.iri) === CwaResourceTypes.PAGE
  ? 'Page'
  : $cwa.resources.getResource(target.iri).value?.data?.['@type']

function shownPageIsGone() {
  const { resources } = $cwa
  return Array.from({ length: resources.depthCount.value }, (_, depth) => [resources.pageIriAtDepth(depth).value, resources.pageDataIriAtDepth(depth).value])
    .flat()
    .some(iri => !!iri && !resources.getResource(iri).value)
}

function leaveDeletedPage() {
  if (!router.currentRoute.value.meta.cwa?.admin && shownPageIsGone()) {
    router.replace({ path: '/_cwa/pages', query: { cwa_force: 'true' } })
  }
}
</script>
