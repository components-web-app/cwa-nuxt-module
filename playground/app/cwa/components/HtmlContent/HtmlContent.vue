<template>
  <article>
    <LazyTipTapHtmlEditor
      v-if="$cwa.admin.isEditing"
      :model="resourceModel"
      :iri="iri"
      field="html"
      :disabled="disableEditor"
      data-placeholder="[Empty HTML Content Area]"
      :class="{ 'is-empty opacity-50 text-inherit': disableEditor && !htmlContent }"
      :hidden="!editorReady"
      :editor-classes="proseClasses"
      @ready="editorReady = true"
    />
    <div
      v-if="!$cwa.admin.isEditing || !editorReady"
      ref="htmlContainer"
      v-cwa-html="htmlContent"
      :class="proseClasses"
    />
  </article>
</template>

<script setup lang="ts">
import { computed, ref, toRef } from 'vue'
import type { IriProp } from '#cwa/composables/public/cwa-resource'
import { useCwaComponent, useCwaHtmlContent, defineCwaConfig } from '#imports'
import { useCustomHtmlComponent } from '~/composables/useCustomHtmlComponent'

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

const { resourceModel, disableEditor, editorReady } = useCustomHtmlComponent(toRef(props, 'iri'))

const proseClasses = 'prose prose-invert prose-primary max-w-none'
</script>

<style>
.prose
{
  p.is-editor-empty:first-child::before,
  > div.is-empty::before {
    content: attr(data-placeholder);
    float: left;
    height: 0;
    pointer-events: none;
  }
}
</style>
