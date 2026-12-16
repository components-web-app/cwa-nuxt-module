<!-- The page dialog's Info tab: ID, history, cache purge and Delete. -->
<template>
  <CwaUiFormSection>
    <ResourceIdDetail
      :iri="iri"
      data-testid="page-id"
    />
  </CwaUiFormSection>
  <CwaUiFormSection
    title="History"
    :columns="2"
  >
    <dl
      v-for="entry in history"
      :key="entry.label"
      class="cwa:m-0"
    >
      <dt class="cwa:text-label cwa:text-fg">
        {{ entry.label }}
      </dt>
      <dd class="cwa:m-0 cwa:mt-1.5 cwa:text-control cwa:text-fg-secondary">
        {{ entry.value }}
      </dd>
    </dl>
  </CwaUiFormSection>
  <CwaUiFormSection
    v-if="isDisplayedPage"
    title="Cache"
    description="Visitors may see a cached copy for a while after a change."
  >
    <PagePurgeCache />
  </CwaUiFormSection>
  <CwaUiFormSection
    title="Delete this page"
    :description="deleteSentence"
    data-testid="page-delete-section"
  >
    <div>
      <CwaUiButton
        tone="danger"
        :label="checkingDelete ? 'Checking' : 'Delete page'"
        :loading="checkingDelete || deleting"
        data-testid="page-delete"
        @click="emit('delete')"
      />
    </div>
  </CwaUiFormSection>
</template>

<script setup lang="ts">
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import ResourceIdDetail from '#cwa/templates/components/core/admin/ResourceIdDetail.vue'
import PagePurgeCache from '#cwa/templates/components/core/admin/PagePurgeCache.vue'

defineProps<{
  iri?: string
  history: { label: string, value: string }[]
  isDisplayedPage: boolean
  deleteSentence?: string
  checkingDelete: boolean
  deleting: boolean
}>()

const emit = defineEmits<{
  delete: []
}>()
</script>
