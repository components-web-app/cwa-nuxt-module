<!-- The manager bar's Page data tab: select or add the component a data page holds for a dynamic position. -->
<script lang="ts" setup>
import { resourcesConfig } from '#build/cwa-config'
import { computed, ref } from 'vue'
import { useCwaResourceManagerTab } from '#cwa/composables/public/cwa-resource-manager-tab'
import { DEFAULT_TAB_ORDER } from '#cwa/admin/manager-tabs-resolver'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiManagerTab from '#cwa/templates/components/ui/ManagerTab.vue'
import { publishBlocked } from '#cwa/admin/saving/publish-permission'

const loadingDynamicMetadata = ref(false)

const { exposeMeta, resource, $cwa, iri } = useCwaResourceManagerTab({
  name: 'Page data',
  order: DEFAULT_TAB_ORDER,
})

const blocked = computed(() => publishBlocked($cwa))

defineExpose(exposeMeta)

const hasDynamicComponent = computed(() => {
  if (!resource.value?.data?.component) {
    return false
  }
  if (!resource.value?.data?._metadata.staticComponent) {
    return true
  }
  return resource.value?.data?.component !== resource.value?.data?._metadata.staticComponent
})

const availablePropsToComponentNames = computed<{ [prop: string]: string }>(() => {
  const pageDataIri = iri.value ? $cwa.resources.pageDataIriOf(iri.value).value : undefined
  const pageData = pageDataIri ? $cwa.resources.getResource(pageDataIri).value : undefined
  if (!pageData) {
    return {}
  }
  return pageData?.data?._metadata.pageDataMetadata.properties.reduce(
    (obj: { [prop: string]: string }, item: { property: string, componentShortName: string }) => {
      obj[item.property] = item.componentShortName
      return obj
    },
    {},
  ) || {}
})

const pageDataProperty = computed(() => {
  return resource.value?.data?.pageDataProperty
})

const componentName = computed<string | undefined>(() => {
  if (!pageDataProperty.value) {
    return
  }
  return availablePropsToComponentNames.value?.[pageDataProperty.value]
})

const resourceConfig = computed(() => {
  if (!componentName.value) {
    return
  }
  return resourcesConfig[componentName.value]
})

const dynamicComponentName = computed(() => {
  return resourceConfig.value?.name || componentName.value
})

const instantAdd = computed(() => (!!resourceConfig.value?.instantAdd))

async function getApiMetadata() {
  if (!componentName.value) {
    throw new Error('Cannot get API Metadata when componentName is not set')
  }
  const apiComponents = await $cwa.getComponentMetadata(false, false)
  if (!apiComponents) {
    throw new Error('Could not retrieve component metadata from the API')
  }
  return apiComponents[componentName.value]
}

async function addDynamicComponent() {
  loadingDynamicMetadata.value = true
  try {
    const apiMetadata = await getApiMetadata()
    if (!componentName.value || !apiMetadata || !iri.value || !pageDataProperty.value) {
      return
    }
    await $cwa.resourcesManager.initAddResource(iri.value, null, $cwa.admin.resourceStackManager.resourceStack.value, pageDataProperty.value)
    // need to add the addResourceEvent
    await $cwa.resourcesManager.setAddResourceEventResource(componentName.value, apiMetadata.endpoint, apiMetadata.isPublishable, instantAdd.value)
  }
  finally {
    loadingDynamicMetadata.value = false
  }
}

function selectComponent() {
  const componentIri = resource.value?.data?.component
  if (!componentIri) {
    return
  }
  $cwa.admin.eventBus.emit('selectResource', componentIri)
}
</script>

<template>
  <CwaUiManagerTab>
    <CwaUiButton
      v-if="hasDynamicComponent"
      label="Select component"
      @click="selectComponent"
    />
    <CwaUiButton
      v-else-if="dynamicComponentName"
      :label="`Add ${dynamicComponentName}`"
      :loading="loadingDynamicMetadata"
      :disabled="!!blocked"
      :disabled-reason="blocked"
      @click="addDynamicComponent"
    />
  </CwaUiManagerTab>
</template>
