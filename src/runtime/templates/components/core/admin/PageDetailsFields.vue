<!-- The page dialog's Details fields for a page: reference, layout, UI, style and search engine text. -->
<template>
  <CwaUiFormSection>
    <CwaUiInput
      field="reference"
      label="Reference"
      info="Only admins see this. It names the page in lists."
    />
  </CwaUiFormSection>
  <CwaUiFormSection
    title="Appearance"
    :columns="2"
  >
    <CwaUiSelect
      field="layout"
      label="Layout"
      :options="layoutOptions"
    />
    <CwaUiSelect
      :model="uiModel"
      label="Page UI"
      :options="uiOptions"
    />
    <CwaUiSelect
      v-if="styleOptions.length"
      :model="styleModel"
      label="Style"
      :options="styleOptions"
      nullable
      none-label="Default"
    />
  </CwaUiFormSection>
  <CwaUiFormSection
    title="Search engines"
    description="What people see in search results."
  >
    <CwaUiInput
      field="title"
      label="SEO page title"
      optional
    />
    <CwaUiTextarea
      field="metaDescription"
      label="SEO meta description"
      optional
      counter
    />
  </CwaUiFormSection>
</template>

<script setup lang="ts">
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import CwaUiInput from '#cwa/templates/components/ui/Input.vue'
import CwaUiTextarea from '#cwa/templates/components/ui/Textarea.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import type { MenuEntry } from '#cwa/templates/components/core/ui/menu-entries'
import type { ResourceModelField } from '#cwa/resources/model-editors'

defineProps<{
  layoutOptions: MenuEntry[]
  uiModel: ResourceModelField<string>
  uiOptions: MenuEntry[]
  styleModel: ResourceModelField<string>
  styleOptions: MenuEntry[]
}>()
</script>
