<!-- Renders the component for a resource IRI, with its styles, a loading state and warnings for editors. -->
<template>
  <div v-if="isLoading">
    <span
      role="status"
      class="cwa:inline-flex"
    ><Spinner /><span class="cwa:sr-only">Loading</span></span>
  </div>
  <CwaUiAlert
    v-else-if="warningPlaceholder"
    tone="warning"
    role="alert"
  >
    <p>{{ warningPlaceholder }}</p>
  </CwaUiAlert>
  <template v-else-if="missingWarning && isMounted && $cwa.auth.canEdit.value">
    <CwaUiAlert
      tone="warning"
      role="alert"
      @vue:mounted="$cwa.admin.eventBus.emit('componentUpdated', iri)"
    >
      <p>{{ missingWarning }}</p>
    </CwaUiAlert>
    <component
      v-bind="$attrs"
      :is="resolvedComponent"
      v-if="resolvedComponent"
      ref="resourceComponent"
      :iri="iri"
      :class="resourceClassNames"
    />
  </template>
  <component
    v-bind="$attrs"
    :is="resolvedComponent"
    v-else-if="resolvedComponent && !!resource?.data && iri"
    ref="resourceComponent"
    :iri="iri"
    :class="resourceClassNames"
  />
</template>

<script setup lang="ts">
import { computed, onMounted, watch, getCurrentInstance, ref, onBeforeMount, useTemplateRef } from 'vue'
import { consola as logger } from 'consola'
import { CwaResourceApiStatuses } from '../../../storage/stores/resources/state'
import type { CwaResourceApiStateError } from '../../../storage/stores/resources/state'
import { useCwa } from '#imports'
import type { CwaResourceMeta } from '#cwa/composables/public/cwa-resource'
import type { IriProp } from '#cwa/composables/public/cwa-resource.js'
import {
  CwaResourceTypes,
  getPublishedResourceState,
  getResourceTypeFromIri,
} from '#cwa/resources/resource-utils'
import Spinner from '#cwa/templates/components/ui/Spinner.vue'
import { resolveStyleClasses } from '#cwa/composables/cwa-styles'
import { styleClasses } from '#build/cwa-styles'

const $cwa = useCwa()
const instance = getCurrentInstance()

const props = withDefaults(
  defineProps<IriProp & { componentPrefix?: string, uiComponent?: any }>(),
  {
    componentPrefix: '',
    uiComponent: undefined,
  },
)

const resource = computed(() => $cwa.resources.getResource(props.iri).value)
const resourceComponent = useTemplateRef<CwaResourceMeta>('resourceComponent')

// Due to the nature of fetching down the tree of resources, a parent resource can know about a child IRI and place the resource loader immediately
// This can happen a split second before the API request is started. We do not want to assume that the child will begin to be fetched. The application is
// complicated so having a fallback with an error stating the resource was not fetched can be useful.
const resourceLoadBuffering = ref(!resource.value)
onBeforeMount(() => {
  if (resourceLoadBuffering.value) {
    setTimeout(() => {
      resourceLoadBuffering.value = false
    }, 20)
  }
})

const isLoading = computed(() => {
  if (!props.iri) {
    return false
  }
  const isLoading = !!resource.value && !resource.value?.data && resource.value?.apiState.status === CwaResourceApiStatuses.IN_PROGRESS
  return isLoading || (resource.value === undefined && resourceLoadBuffering.value)
})

const warningPlaceholder = computed((): string | undefined => {
  if (!props.iri) {
    return 'No IRI has been passed as a property to the `ResourceLoader` component'
  }
  if (!resource.value) {
    return `Resource '${props.iri}' has not been requested`
  }
  if (hasError.value && !hasSilentError.value) {
    if (resource.value?.apiState.ssr && resource.value?.data === undefined) {
      return undefined
    }
    const state = resource.value?.apiState as CwaResourceApiStateError
    const statusCode = state.error?.statusCode
    const statusMessage = state.error?.statusMessage
    const detail = statusCode ? `${statusCode}${statusMessage ? ` ${statusMessage}` : ''}` : 'Unknown error'
    return `Error loading resource '${props.iri}': ${detail}`
  }
  return undefined
})

const missingWarning = computed(() => {
  if (props.uiComponent || !resourceUiComponent.value || resolvedComponent.value === resourceUiComponent.value) {
    return
  }
  return `The component '${resourceUiComponent.value}' for resource '${props.iri}' cannot be resolved, so visitors see ${resolvedComponent.value ? 'its default UI' : 'nothing here'}`
})

const isMounted = ref(false)

function prefixedName(rawName?: string) {
  if (!rawName) {
    return
  }
  if (!props.componentPrefix) {
    return rawName
  }
  const regExp = new RegExp(`^${props.componentPrefix}`)
  return props.componentPrefix + rawName.replace(regExp, '')
}

const resourceUiComponent = computed(() => {
  const data = resource.value?.data
  return prefixedName(data?.uiComponent || data?.['@type'])
})

const resourceClassNames = computed(() => {
  const componentName = typeof resolvedComponent.value === 'string' ? resolvedComponent.value : undefined
  const classes = resolveStyleClasses(styleClasses, componentName, resource.value?.data?.uiClassNames)
  return classes.length ? classes : undefined
})

const hasError = computed(() => {
  return resource.value?.apiState.status === CwaResourceApiStatuses.ERROR
})

const hasSilentError = computed<boolean>(() => {
  if (!hasError.value) {
    return false
  }
  const state = resource.value?.apiState as CwaResourceApiStateError
  const statusCode = state.error?.statusCode
  return !!(statusCode && statusCode >= 400 && statusCode < 500)
})

// todo: adjust to not be global https://github.com/nuxt/nuxt/issues/14036#issuecomment-2110180751
const resolvedComponent = computed(() => {
  if (props.uiComponent) {
    return props.uiComponent
  }
  const components = instance?.appContext.components
  if (typeof components !== 'object') {
    return
  }
  const names = [resourceUiComponent.value]
  if (getResourceTypeFromIri(props.iri) === CwaResourceTypes.COMPONENT) {
    names.push(prefixedName(resource.value?.data?.['@type']))
  }
  return names.find(name => name && name in components)
})

watch(missingWarning, (warning) => {
  warning && logger.warn(warning)
}, { immediate: true })

const ssrNoDataWithSilentError = computed(() => {
  return resource.value?.apiState.ssr
    && resource.value?.data === undefined
    && hasSilentError.value
    && (!!$cwa.auth.user || $cwa.isStaticRender)
})

const ssrPositionHasPartialData = computed(() => {
  // error caused by position and component both re-fetching at the same time. We get a scheduler flush issue - 'Cannot read properties of null (reading 'parentNode')'
  // occurs if the component only has a draft version and on server load, then client-side tries to refresh the component and the position at the same time
  return resource.value?.apiState.ssr
    && !!$cwa.auth.user
    && getResourceTypeFromIri(props.iri) === CwaResourceTypes.COMPONENT_POSITION
    && $cwa.resources.usesPageTemplate.value
})

const refetchPublishedSsrResourceToResolveDraft = computed(() => {
  if (getResourceTypeFromIri(props.iri) !== CwaResourceTypes.COMPONENT) {
    return false
  }
  if (!resource.value) {
    return
  }
  // will always have metadata even if not auth saying whether it's published or not
  const publishableState = getPublishedResourceState(resource.value)

  // if we already fetched a draft then we had permissions, if it was from server, and fetched published, we should re-fetch to check for draft version
  // the next fetch would simply fetch the draft if it's available as the default response from the API
  return publishableState === true
    && resource.value?.apiState.ssr
    && $cwa.auth.user
})

const isStaticRender = computed(() => {
  const apiState = resource.value?.apiState
  if (!apiState || apiState.status !== CwaResourceApiStatuses.SUCCESS || !apiState.ssr) {
    return false
  }
  return $cwa.isStaticRender
})

async function clientFetchResource() {
  await $cwa.fetchResource({
    path: props.iri,
  })
}

const methods = {
  async fetchResource() {
    if (isLoading.value) {
      return
    }
    if (
      ssrNoDataWithSilentError.value
      || ssrPositionHasPartialData.value
      || refetchPublishedSsrResourceToResolveDraft.value
    ) {
      await clientFetchResource()
    }

    // once we have a resource we need to make sure we have loaded the published as well if it is a draft, and the draft
    // if it is published. Just in case the server was also authenticated to load the draft - so we cannot guarantee that
    // a draft being loaded will also have the published
  },
}

onMounted(() => {
  isMounted.value = true
  isStaticRender.value && clientFetchResource()

  watch([hasSilentError, resource, () => !!$cwa.auth.user], methods.fetchResource, {
    immediate: true,
  })
})

defineExpose({
  resourceComponent,
})
</script>
