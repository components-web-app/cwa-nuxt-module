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
    <!--cwa-start-->
    <ResourceLoader
      v-for="positionIri of componentPositions"
      :key="getResourceKey(positionIri)"
      :iri="positionIri"
      :ui-component="ComponentPosition"
    />
    <!--cwa-end-->
  </template>
  <template v-else-if="isNewPosition && $cwa.admin.isEditing">
    <!--cwa-start-->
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
    <!--cwa-end-->
  </template>
  <template v-else-if="hasLocation && !locationResource && !$cwa.resources.isLoading.value">
    <!--cwa-start-->
    <div>
      <EditorWarning>
        The location provided `{{ resolvedLocation }}` is not a current resource
      </EditorWarning>
    </div>
    <!--cwa-end-->
  </template>
  <template v-else-if="signedInAndResourceExists">
    <!--cwa-start-->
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
    <!--cwa-end-->
  </template>
</template>

<script setup lang="ts">
import EditorWarning from '../core/ui/EditorWarning.vue'
// Comments around the resource loaders is to allow component groups not to need to be wrapped in a dev and so we know when one cg ends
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
import { CwaResourceApiStatuses, NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import { useCwa } from '#cwa/composables/public/cwa'
import { useCwaResourceManageable } from '#cwa/composables/cwa-resource-manageable'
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
  // do not use reference as configured by the user as this can change, so use IRI as reference here
  // const locationResourceReference = locationResource.value.data?.reference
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
  // is the whole resource chain loading is not loading, do not show the group as loading
  if (!$cwa.resources.isLoading.value) {
    return false
  }
  // if the resource has not been initialised yet, show the loader
  if (!resource.value) {
    return true
  }
  // if we do not have data yet (nothing cached either) and the api fetch status is in progress
  return !resource.value?.data && resource.value?.apiState?.status === CwaResourceApiStatuses.IN_PROGRESS
})

const componentGroupSynchronizer = new ComponentGroupUtilSynchronizer()

const { componentPositions } = useComponentGroupPositions(iri, $cwa)

useComponentGroupEvents(componentPositions, $cwa, {
  onLoaded: pairs => emit('componentsLoaded', pairs),
  onUpdated: pairs => emit('componentsUpdated', pairs),
})

const isNewPosition = computed(() => {
  return props.location === NEW_RESOURCE_IRI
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
