<template>
  <article class="mx-auto w-full max-w-7xl py-10 px-4 lg:px-8">
    <h1
      data-cwa-page-field="title"
      class="text-3xl"
    >
      {{ article?.title }}
    </h1>
    <div
      data-cwa-page-field="metaDescription"
      class="mt-6 py-6"
    >
      <NuxtLink to="/">
        {{ article?.metaDescription || 'No description yet' }}
      </NuxtLink>
      <CwaComponentGroup
        reference="primary"
        :location="props.iri"
      />
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { IriProp } from '#cwa/composables/public/cwa-resource'
import { defineCwaConfig, useCwa } from '#imports'

defineCwaConfig({
  name: 'Article Page',
})

const props = defineProps<IriProp>()
const $cwa = useCwa()
const article = computed(() => $cwa.resources.displayPage.value?.data)
</script>
