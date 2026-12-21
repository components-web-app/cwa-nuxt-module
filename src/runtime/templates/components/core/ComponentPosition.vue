<!-- Renders a component position: its component (draft, live or one being added), or a placeholder while editing. -->
<template>
  <component :is="elementsStart" />
  <ResourceLoader
    v-if="componentIri"
    ref="resourceLoaderRef"
    :iri="componentIri"
    component-prefix="CwaComponent"
  />
  <ComponentPlaceholder
    v-else-if="$cwa.auth.canEdit.value && $cwa.admin.isEditing"
    :name="resource?.data?.pageDataProperty"
    :iri="iri"
  />
  <component :is="elementsEnd" />
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, toRef, useTemplateRef, watchEffect } from 'vue'
import ResourceLoader from './ResourceLoader.vue'
import { elementsEnd, elementsStart } from './element-markers'
import { useCwa, useCwaResource } from '#imports'
import { useCwaResourceManageable } from '#cwa/composables/internal/cwa-resource-manageable'
import type { IriProp } from '#cwa/composables/cwa-resource'
import type { ManageableResourceOps } from '#cwa/admin/manageable-resource'
import { isNewResource, NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'

const ComponentPlaceholder = defineAsyncComponent(() => import('./ComponentPlaceholder.vue'))

defineOptions({ inheritAttrs: false })

const $cwa = useCwa()
const props = defineProps<IriProp>()
const resourceLoaderRef = useTemplateRef('resourceLoaderRef')
const resourceManagerOps: ManageableResourceOps = ref({})
const iriRef = toRef(props, 'iri')
const resource = useCwaResource(iriRef).getResource()
useCwaResourceManageable(iriRef)

const positionComponentIri = $cwa.resources.positionComponentIri(props.iri)

const addingEvent = computed(() => {
  return $cwa.resourcesManager.addResourceEvent.value
})

const componentIri = computed(() => {
  const newResource = $cwa.resources.getResource(NEW_RESOURCE_IRI)
  if (addingEvent.value?.targetIri === props.iri && addingEvent.value?.addAfter === null && newResource.value) {
    return NEW_RESOURCE_IRI
  }
  const iri = positionComponentIri.value
  if (isNewResource(iri)) {
    return iri
  }
  if (!iri) {
    return undefined
  }
  const publishedIri = $cwa.resources.findPublishedComponentIri(iri).value
  if ($cwa.admin.isEditing) {
    const selectedEditingIri = $cwa.admin.resourceStackManager.currentIri.value
    const draftIri = $cwa.resources.findDraftComponentIri(iri).value
    if (selectedEditingIri && [draftIri, publishedIri].includes(selectedEditingIri)) {
      return selectedEditingIri
    }
    return draftIri || iri
  }
  return publishedIri
})

watchEffect(() => {
  const component = resourceLoaderRef.value?.resourceComponent
  if (!component) {
    return
  }
  resourceManagerOps.value.disabled = !!component.disableManager
})

useCwaResourceManageable(componentIri, resourceManagerOps)
</script>
