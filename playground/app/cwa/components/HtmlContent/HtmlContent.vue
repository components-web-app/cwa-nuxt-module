<template>
  <article>
    <TestEditor
      v-if="$cwa.admin.isEditing"
      :iri="iri"
      field="html"
      :class="proseClasses"
    />
    <div
      v-else
      ref="htmlContainer"
      v-cwa-html="htmlContent"
      :class="proseClasses"
    />
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import type { IriProp } from '#cwa/composables/cwa-resource'
import { useCwaComponent, useCwaHtmlContent, defineCwaConfig } from '#imports'

defineCwaConfig({
  name: 'Body Text',
  description: 'Paragraphs, headings, lists and links, styled to match the site',
  icon: 'rich-text',
  group: 'Text',
  allowMultiple: true,
  styles: {
    'black-bg': { label: 'Black Background', classes: 'bg-black border border-white p-2' },
  },
})

const props = defineProps<IriProp>()
const { resource, exposeMeta, $cwa } = useCwaComponent(props)
defineExpose(exposeMeta)

const htmlContainer = ref<null | HTMLElement>(null)
const htmlContent = computed<string>(() => resource.value?.data?.html)
const { vCwaHtml } = useCwaHtmlContent(htmlContainer, htmlContent)

const proseClasses = 'prose prose-invert prose-primary max-w-none'
</script>
