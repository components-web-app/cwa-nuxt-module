<!-- The page dialog's Nesting fields: no parent, a parent page or a parent page data. -->
<template>
  <CwaUiFormSection title="Nesting">
    <CwaUiSegmented
      v-model="parentType"
      label="Nested under"
      :options="parentTypeOptions"
    />
    <CwaReveal :when="parentType === 'page'">
      <CwaUiSelect
        field="parentPage"
        label="Parent page"
        :options="parentPageOptions"
        nullable
      />
    </CwaReveal>
    <CwaReveal :when="parentType === 'data'">
      <CwaUiSelect
        v-model="dataType"
        label="Parent data type"
        :options="dataTypeOptions"
      />
      <CwaReveal :when="!!dataType">
        <CwaUiSelect
          field="parentPageData"
          label="Parent data"
          :options="dataInstanceOptions"
          nullable
        />
      </CwaReveal>
    </CwaReveal>
  </CwaUiFormSection>
</template>

<script setup lang="ts">
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import CwaUiSegmented from '#cwa/templates/components/ui/Segmented.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaReveal from '#cwa/templates/components/core/ui/Reveal.vue'
import type { MenuEntry } from '#cwa/templates/components/core/ui/menu-entries'
import { parentTypeOptions } from './page-details-options'

defineProps<{
  parentPageOptions: MenuEntry[]
  dataTypeOptions: MenuEntry[]
  dataInstanceOptions: MenuEntry[]
}>()

const parentType = defineModel<string>('parentType', { required: true })
const dataType = defineModel<string | null>('dataType', { required: true })
</script>
