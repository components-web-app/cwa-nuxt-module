<template>
  <div
    id="cwa-root-layout"
    ref="rootLayout"
    class="cwa:relative cwa:h-full cwa:flex cwa:flex-col"
    @click.capture="markInPage"
    @contextmenu.capture="markInPage"
    @click="onRootClick"
    @contextmenu="onRootContextMenu"
  >
    <ClientOnly>
      <LazyCwaAdminHeader v-if="showHeader" />
      <OutdatedContentNotice
        v-else
        class="cwa:absolute cwa:top-0 cwa:mt-1.5 cwa:left-1/2 cwa:-translate-x-1/2 cwa:z-50"
      />
      <SessionLock v-if="showHeader || $cwa.auth.twoFactorEnrolmentRequired" />
      <EditorWarning
        v-if="showAdmin && unresolvableWarning"
      >
        <p>{{ unresolvableWarning }}</p>
      </EditorWarning>
    </ClientOnly>
    <component
      :is="resolvedComponent"
      v-if="resolvedComponent"
      class="cwa:relative"
      :class="layoutStyleClasses"
    >
      <div
        ref="page"
        data-cwa-page-area
        class="cwa:grow"
      >
        <slot />
      </div>
    </component>
    <ClientOnly>
      <template v-if="showAdmin">
        <LazyCwaAdminResourceManager ref="resourceManager" />
        <LazyCwaAdminResourceManagerLayoutPageOverlay
          v-if="$cwa.admin.isEditing && page && rootLayout"
          :page="page"
          :layout="rootLayout"
        />
      </template>
    </ClientOnly>
  </div>
</template>

<script setup lang="ts">
import EditorWarning from '#cwa/templates/components/core/ui/EditorWarning.vue'
import { computed, defineAsyncComponent, ref, getCurrentInstance, watch, nextTick } from 'vue'
import type { Component } from 'vue'
import { consola as logger } from 'consola'
import { useWindowScroll } from '@vueuse/core'
import { useCwa, useHead } from '#imports'
import { LazyCwaAdminHeader, LazyCwaAdminResourceManager, LazyCwaAdminResourceManagerLayoutPageOverlay, LazyCwaDefaultLayout } from '#components'
import OutdatedContentNotice from '#cwa/templates/components/main/admin/header/_parts/OutdatedContentNotice.vue'
import type { GlobalComponentNames } from '#cwa/types'
import { resolveStyleClasses } from '#cwa/composables/cwa-styles'
import { styleClasses } from '#build/cwa-styles'
// @ts-ignore
import { adminShellRoles } from '#build/cwa-extension-menu'

const SessionLock = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/_parts/session-lock-loader').then(module => module.default))

const $cwa = useCwa()
const resourceManager = ref<null | InstanceType<typeof LazyCwaAdminResourceManager>>(null)
const page = ref<null | HTMLElement>(null)
const rootLayout = ref<null | HTMLElement>(null)
const instance = getCurrentInstance()

function callResourceManagerHandler(handler: 'contextMenuHandler' | 'clickHandler', e: MouseEvent, type: 'layout' | 'page') {
  resourceManager.value && resourceManager.value[handler](e, type)
}

const eventsInPage = new WeakSet<Event>()

function markInPage(e: MouseEvent) {
  if (page.value && (page.value === e.target || page.value.contains(e.target as Node))) {
    eventsInPage.add(e)
  }
}

function isInPage(e: MouseEvent) {
  return eventsInPage.has(e)
}

function onRootClick(e: MouseEvent) {
  callResourceManagerHandler('clickHandler', e, isInPage(e) ? 'page' : 'layout')
}

function onRootContextMenu(e: MouseEvent) {
  callResourceManagerHandler('contextMenuHandler', e, isInPage(e) ? 'page' : 'layout')
}

const layoutResource = computed(() => {
  return $cwa.resources.layout.value
})

const layoutUiComponent = computed<GlobalComponentNames | Component>(() => {
  return (layoutResource.value?.data?.uiComponent as GlobalComponentNames) || LazyCwaDefaultLayout
})

const hasNamedLayout = computed(() => !!layoutResource.value?.data?.uiComponent)

const stableLayoutUiComponent = ref<GlobalComponentNames | Component | undefined>(hasNamedLayout.value ? layoutUiComponent.value : undefined)
watch(hasNamedLayout, (isNamed) => {
  if (isNamed) {
    stableLayoutUiComponent.value = layoutUiComponent.value
  }
})

const unresolvableUiComponent = computed<string | undefined>(() => {
  const components = instance?.appContext.components
  if (typeof components !== 'object') {
    return
  }
  const name = layoutUiComponent.value
  if (typeof name !== 'string' || name in components) {
    return
  }
  return name
})

const unresolvableWarning = computed(() => {
  if (!unresolvableUiComponent.value) {
    return
  }
  const iri = $cwa.resources.layoutIri.value
  return `The layout component '${unresolvableUiComponent.value}' for resource '${iri}' cannot be resolved, so visitors see the default layout`
})

watch(unresolvableWarning, (warning) => {
  warning && logger.warn(warning)
}, { immediate: true })

// todo: adjust to not be global https://github.com/nuxt/nuxt/issues/14036#issuecomment-2110180751
const resolvedComponent = computed(() => {
  if (typeof instance?.appContext.components !== 'object') {
    return LazyCwaDefaultLayout
  }
  if (unresolvableUiComponent.value) {
    return LazyCwaDefaultLayout
  }
  if (!hasNamedLayout.value && $cwa.resources.layoutIri.value && stableLayoutUiComponent.value) {
    return stableLayoutUiComponent.value
  }
  return layoutUiComponent.value
})

const layoutStyleClasses = computed(() => {
  const componentName = typeof resolvedComponent.value === 'string' ? resolvedComponent.value : undefined
  return resolveStyleClasses(styleClasses, componentName, layoutResource.value?.data?.uiClassNames)
})

const cachedWindowScroll = ref<{ x: number, y: number }>()
const windowScroll = useWindowScroll()

watch(() => $cwa.admin.isEditing, () => {
  cachedWindowScroll.value = {
    x: windowScroll.x.value,
    y: windowScroll.y.value,
  }
}, {
  flush: 'pre',
})

watch(() => $cwa.admin.isEditing, async () => {
  // when lots of elements on the page are replaced with drafts, it can cause the scroll to revert to the top of the page. Prevent this.
  // we may need to wait for other components to have loaded in from drafts... todo: have a think about draft component loading and taking some time.
  await nextTick()
  setTimeout(() => {
    if (cachedWindowScroll.value) {
      window.scrollTo(cachedWindowScroll.value.x, cachedWindowScroll.value.y)
      cachedWindowScroll.value = undefined
    }
  }, 10)
}, {
  flush: 'post',
})

const showAdmin = $cwa.auth.canEdit
const showHeader = computed(() => (adminShellRoles as string[]).some(role => $cwa.auth.hasRole(role)))
useHead({
  titleTemplate: () => {
    if ($cwa.siteConfig.config.concatTitle) {
      return '%s %separator %siteName'
    }
    return '%s'
  },
})

defineSlots<{
  default(): any
}>()
</script>
