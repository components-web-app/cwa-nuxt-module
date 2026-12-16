<!-- CwaLink: a NuxtLink that picks its target and does nothing while navigation is disabled. -->
<script lang="ts" setup>
import type { NuxtLinkProps } from 'nuxt/app'
import { computed, useAttrs } from 'vue'
import { hashMode } from '#build/router.options.mjs'
import { useCwa, defineNuxtLink } from '#imports'

defineSlots<{
  default(): any
}>()

// todo: find out why href and rel are not compatible with the defineNuxtLink definition
const props = defineProps<Omit<NuxtLinkProps, 'href' | 'rel' | 'noPrefetch'>>()

const $cwa = useCwa()
const attrs = useAttrs()
const hasAddress = computed(() => [props.to, attrs.href].some(address => address !== undefined && address !== null && address !== ''))
const CwaLinkComponent = defineNuxtLink({
  componentName: 'CwaLink',
})

const cwaLink = CwaLinkComponent.useLink(props)

const target = computed(() => {
  if (props.target) {
    return props.target
  }
  if (typeof cwaLink.to.value === 'string' && /^(?:mailto|tel):/i.test(cwaLink.to.value)) {
    return '_self'
  }
  return cwaLink.isExternal.value ? '_blank' : '_self'
})

function isHashLinkWithoutHashMode(link: NuxtLinkProps['to']) {
  return !hashMode && typeof link === 'string' && link.startsWith('#')
}

function handleClick(e: MouseEvent) {
  if ($cwa.navigationDisabled) {
    e.preventDefault()
    return
  }
  if (!cwaLink.isExternal.value && !isHashLinkWithoutHashMode(cwaLink.to.value)) {
    return
  }
}
</script>

<template>
  <CwaLinkComponent
    v-if="hasAddress"
    v-bind="props"
    :prefetch="props.prefetch ?? false"
    :target="target"
    @click="handleClick"
  >
    <slot />
  </CwaLinkComponent>
  <slot v-else />
</template>
