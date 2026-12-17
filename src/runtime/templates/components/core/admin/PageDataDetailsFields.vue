<!-- The page dialog's Details fields for page data: title, meta description and template. -->
<template>
  <CwaUiFormSection>
    <CwaUiInput
      field="title"
      label="Title"
    />
  </CwaUiFormSection>
  <CwaUiFormSection
    title="Search engines"
    description="What people see in search results."
  >
    <CwaUiTextarea
      field="metaDescription"
      label="SEO meta description"
      optional
      counter
    />
  </CwaUiFormSection>
  <CwaUiFormSection title="Template">
    <CwaUiSelect
      field="page"
      label="Dynamic page"
      :options="pageOptions"
    />
    <div v-if="hasTemplate">
      <CwaUiButton
        label="Go to dynamic template"
        :icon="EyeGlyph"
        data-testid="go-to-template"
        @click="emit('goToTemplate')"
      />
    </div>
    <p
      v-else
      class="cwa:m-0 cwa:text-helper cwa:text-fg-muted"
      data-testid="no-template"
    >
      No template selected
    </p>
  </CwaUiFormSection>
</template>

<script setup lang="ts">
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import CwaUiInput from '#cwa/templates/components/ui/Input.vue'
import CwaUiTextarea from '#cwa/templates/components/ui/Textarea.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import EyeGlyph from '#cwa/templates/components/ui/icon/EyeIcon.vue'
import type { MenuEntry } from '#cwa/templates/components/core/ui/menu-entries'

defineProps<{
  pageOptions: MenuEntry[]
  hasTemplate: boolean
}>()

const emit = defineEmits<{
  goToTemplate: []
}>()
</script>
