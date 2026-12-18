<script setup lang="ts">
import { computed, ref } from 'vue'
import { useCwaManagerPanel, useCwaScreen } from '#imports'
import { CwaUiToggle } from '#components'
import KitPanelControls from './KitPanelControls.vue'

const shown = ref(false)
const bold = ref(true)
const italic = ref(false)

useCwaManagerPanel(shown, {
  title: 'Text',
  component: KitPanelControls,
  props: () => ({
    bold: bold.value,
    italic: italic.value,
    onBold: () => (bold.value = !bold.value),
    onItalic: () => (italic.value = !italic.value),
  }),
})

const screen = useCwaScreen()
const flags = computed(() => (['mobile', 'tablet', 'desktop', 'widescreen', 'touch'] as const).filter(name => screen[name].value).join(', '))
</script>

<template>
  <div class="kit-manager-panel">
    <CwaUiToggle
      v-model="shown"
      label="Text panel over the bar"
      data-testid="kit-practice-panel"
    />
    <p>
      <strong>Try:</strong> the bar's tabs give way to Close, a title and these controls; the status and Publish stay. Bold is on. Link and Text style turn Close into Back. Click another component and the panel closes itself.
    </p>
    <p data-testid="kit-practice-screen">
      This screen is: {{ flags }}.
    </p>
  </div>
</template>

<style scoped>
.kit-manager-panel {
  display: grid;
  gap: 0.5rem;
}

.kit-manager-panel p {
  margin: 0;
  color: var(--cwa-color-fg-muted);
  font-size: 0.8125rem;
}
</style>
