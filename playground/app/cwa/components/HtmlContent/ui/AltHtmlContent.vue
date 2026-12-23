<template>
  <article
    class="prose prose-stone prose-invert max-w-none min-h-[20px]"
    :class="styleKeys.length ? undefined : 'bg-gray-900 px-4 pt-4 pb-0 border border-stone-200'"
  >
    <nuxt-img
      src="/logo.svg"
      placeholder
    />
    <TestEditor
      v-if="$cwa.admin.isEditing"
      :iri="iri"
      field="html"
    />
    <div
      v-else
      ref="htmlContainer"
      v-cwa-html="htmlContent"
    />
  </article>
</template>

<script setup lang="ts">
import { computed, ref, toRef } from 'vue'
import type { IriProp } from '#cwa/composables/cwa-resource'
import { useCwaResource, useCwaHtmlContent, defineCwaConfig } from '#imports'

defineCwaConfig({
  name: 'Alternative',
})

// Setup the resource
const props = defineProps<IriProp>()
const iriRef = toRef(props, 'iri')
const { getResource, exposeMeta, $cwa, styleKeys } = useCwaResource(iriRef, { name: 'Alternative' })
defineExpose(exposeMeta)

const resource = getResource()

// HTML Content composable, converting anchors to nuxt link and link enable/disable with editable status
const htmlContainer = ref<null | HTMLElement>(null)

const htmlContent = computed<string>(() => resource.value?.data?.html)
const { vCwaHtml } = useCwaHtmlContent(htmlContainer, htmlContent)
</script>
