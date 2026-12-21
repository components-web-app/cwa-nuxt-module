<!-- CwaComponentGroup: renders a group's positions, with the loading, empty and add states. -->
<template>
  <div
    v-if="showLoader"
    class="component-group-placeholder"
  >
    <span
      role="status"
      class="cwa:inline-flex"
    ><Spinner /><span class="cwa:sr-only">Loading</span></span>
  </div>
  <template v-else-if="componentPositions?.length">
    <component :is="elementsStart" />
    <ResourceLoader
      v-for="positionIri of componentPositions"
      :key="getResourceKey(positionIri)"
      :iri="positionIri"
      :ui-component="ComponentPosition"
    />
    <component :is="elementsEnd" />
  </template>
  <template v-else-if="isNewPosition && $cwa.admin.isEditing">
    <component :is="elementsStart" />
    <EditPlaceholder
      label="Empty group"
      info="Add the component to populate this component group."
    >
      <template #default="cue">
        <LazyHotSpot
          screen-reader-action="Add a component to this group"
          :aria-describedby="cue?.describedBy"
          :iri="iri"
          :disabled="true"
        />
      </template>
    </EditPlaceholder>
    <component :is="elementsEnd" />
  </template>
  <template v-else-if="hasLocation && !locationResource && !$cwa.resources.isLoading.value">
    <component :is="elementsStart" />
    <div>
      <EditorWarning>
        The location provided `{{ resolvedLocation }}` is not a current resource
      </EditorWarning>
    </div>
    <component :is="elementsEnd" />
  </template>
  <template v-else-if="signedInAndResourceExists">
    <component :is="elementsStart" />
    <EditPlaceholder
      label="Empty group"
      :info="addDisabled ? 'This group is part of the page template. Add components to it on the template.' : 'Visitors see nothing here until a component is added.'"
    >
      <template #default="cue">
        <LazyHotSpot
          screen-reader-action="Add a component to this group"
          :aria-describedby="cue?.describedBy"
          :iri="iri"
          :disabled="addDisabled"
        />
      </template>
    </EditPlaceholder>
    <component :is="elementsEnd" />
  </template>
</template>

<script setup lang="ts">
import EditorWarning from '../core/ui/EditorWarning.vue'
import {
  computed,
  onMounted,
  onBeforeUnmount,
  defineAsyncComponent,
  watch,
} from 'vue'
import { ComponentGroupUtilSynchronizer } from '#cwa/templates/components/main/_parts/component-group-synchronizer'
import {
  useComponentGroupPositions,
} from '#cwa/templates/components/main/_parts/component-group-positions'
import {
  useComponentGroupEvents,
} from '#cwa/templates/components/main/_parts/component-group-events'
import type { CwaComponentGroupPair } from '#cwa/templates/components/main/_parts/component-group-events'
import type { CwaAllowedComponent } from '#cwa/types'
import ComponentPosition from '#cwa/templates/components/core/ComponentPosition.vue'
import ResourceLoader from '#cwa/templates/components/core/ResourceLoader.vue'
import { elementsEnd, elementsStart } from '#cwa/templates/components/core/element-markers'
import { CwaResourceApiStatuses, isNewResource } from '#cwa/storage/stores/resources/state'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaResourceManageable } from '#cwa/composables/internal/cwa-resource-manageable'
import Spinner from '#cwa/templates/components/ui/Spinner.vue'

const LazyHotSpot = defineAsyncComponent({
  suspensible: false,
  loader: () => import('#cwa/templates/components/core/ui/HotSpot.vue'),
})

const EditPlaceholder = defineAsyncComponent({
  suspensible: false,
  loader: () => import('#cwa/templates/components/ui/EditPlaceholder.vue'),
})

const iri = computed<string | undefined>(() => resource.value?.data?.['@id'])
const $cwa = useCwa()

type PropsType = { reference: string, locationReference?: string, location?: string, allowedComponents?: CwaAllowedComponent[] | null, maxComponents?: number | null, hideComponentSearch?: boolean }
const props = defineProps<PropsType>()

useCwaResourceManageable(iri, computed(() => ({ hideComponentSearch: props.hideComponentSearch })))

const hasLocation = computed(() => props.location !== undefined)

const emit = defineEmits<{
  componentsLoaded: [pairs: CwaComponentGroupPair[]]
  componentsUpdated: [pairs: CwaComponentGroupPair[]]
}>()

const resolvedLocation = computed(() => {
  if (props.location === undefined) {
    return
  }
  return $cwa.resources.findPublishedComponentIri(props.location).value ?? props.location
})

const locationResource = computed(() => {
  if (resolvedLocation.value === undefined) {
    return
  }
  return $cwa.resources.getResource(resolvedLocation.value).value
})

const fullReference = computed(() => {
  return `${props.reference}_${props.locationReference || resolvedLocation.value}`
})

const resource = computed(() => {
  return $cwa.resources.getComponentGroupByReference(fullReference.value)
})

const signedInAndResourceExists = computed(() => {
  return $cwa.auth.signedIn.value && !!resource.value?.data && $cwa.admin.isEditing
})

const addDisabled = computed(() => !iri.value || $cwa.admin.resourceStackManager.isComponentGroupDisabled(iri.value, resolvedLocation.value))

const showLoader = computed(() => {
  if (!hasLocation.value) {
    return false
  }
  if (!$cwa.resources.isLoading.value) {
    return false
  }
  if (!resource.value) {
    return true
  }
  return !resource.value?.data && resource.value?.apiState?.status === CwaResourceApiStatuses.IN_PROGRESS
})

const componentGroupSynchronizer = new ComponentGroupUtilSynchronizer()

const { componentPositions } = useComponentGroupPositions(iri, $cwa)

useComponentGroupEvents(componentPositions, $cwa, {
  onLoaded: pairs => emit('componentsLoaded', pairs),
  onUpdated: pairs => emit('componentsUpdated', pairs),
})

const isNewPosition = computed(() => {
  return isNewResource(props.location)
})

function getResourceKey(positionIri: string) {
  return `ResourceLoaderGroupPosition_${iri.value}_${positionIri}`
}

let syncWatcherStarted = false

onMounted(() => {
  if (isNewPosition.value) {
    return
  }
  watch(resolvedLocation, (location) => {
    if (syncWatcherStarted || location === undefined) {
      return
    }
    syncWatcherStarted = true
    componentGroupSynchronizer.createSyncWatcher({
      resource,
      location,
      fullReference,
      allowedComponents: props.allowedComponents,
      maxComponents: props.maxComponents,
    })
  }, { immediate: true })
})

onBeforeUnmount(() => {
  componentGroupSynchronizer.stopSyncWatcher()
})

defineExpose({
  componentPositions,
})
</script>
