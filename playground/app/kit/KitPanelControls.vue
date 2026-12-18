<script setup lang="ts">
import { h, ref } from 'vue'
import { useCwaManagerPanelView } from '#imports'
import { CwaUiButton, CwaUiInput, CwaUiManagerTab, CwaUiSegmented } from '#components'

const { bold, italic } = defineProps<{ bold: boolean, italic: boolean }>()
const emit = defineEmits<{ bold: [], italic: [] }>()

const link = ref(false)
const style = ref(false)
const address = ref('/kitchens')
const size = ref<string | null>('normal')
useCwaManagerPanelView(link, 'Link')
useCwaManagerPanelView(style, 'Text style')

const stroke = { 'viewBox': '0 0 16 16', 'fill': 'none', 'stroke': 'currentColor', 'stroke-width': 2 }
const BoldIcon = () => h('svg', stroke, [h('path', { d: 'M4.5 2.5h4a2.6 2.6 0 0 1 0 5.2h-4zM4.5 7.7h4.8a2.9 2.9 0 0 1 0 5.8H4.5z' })])
const ItalicIcon = () => h('svg', stroke, [h('path', { d: 'M6.5 2.5h6M3.5 13.5h6M9.5 2.5l-3 11' })])
const sizes = [{ value: 'small', label: 'Small' }, { value: 'normal', label: 'Normal' }, { value: 'large', label: 'Large' }, { value: 'lead', label: 'Lead paragraph' }]
</script>

<template>
  <CwaUiManagerTab v-if="link">
    <CwaUiInput
      v-model="address"
      label="Link address"
    />
    <CwaUiButton
      label="Apply"
      @click="link = false"
    />
  </CwaUiManagerTab>
  <CwaUiManagerTab v-else-if="style">
    <CwaUiSegmented
      v-model="size"
      label="Size"
      :options="sizes"
    />
  </CwaUiManagerTab>
  <CwaUiManagerTab v-else>
    <CwaUiButton
      label="Bold"
      :icon="BoldIcon"
      icon-only
      variant="ghost"
      :pressed="bold"
      @click="emit('bold')"
    />
    <CwaUiButton
      label="Italic"
      :icon="ItalicIcon"
      icon-only
      variant="ghost"
      :pressed="italic"
      @click="emit('italic')"
    />
    <CwaUiButton
      label="Link"
      @click="link = true"
    />
    <CwaUiButton
      label="Text style"
      @click="style = true"
    />
  </CwaUiManagerTab>
</template>
