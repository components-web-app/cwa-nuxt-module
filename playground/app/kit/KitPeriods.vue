<script setup lang="ts">
import { computed, ref } from 'vue'
import { CwaUiButton, CwaUiDialog, CwaUiFormSection, CwaUiInput, CwaUiItemStepper, CwaUiPeriodPicker } from '#components'
import { fakeDialogForm } from './fake-dialog-form'

const period = ref()
const position = ref(3)
const open = ref(false)
const form = fakeDialogForm({ note: '' })
const title = computed(() => `Order ${1000 + position.value}`)
</script>

<template>
  <div class="kit-periods">
    <CwaUiPeriodPicker
      v-model="period"
      label="Report dates"
      data-testid="kit-period"
    />
    <p data-testid="kit-period-value">
      Gives <code>{{ period ? `${period.from} to ${period.to}` : '…' }}</code>
    </p>
    <CwaUiButton
      label="Open an order"
      data-testid="kit-stepper-open"
      @click="open = true"
    />
    <CwaUiDialog
      v-if="open"
      :title="title"
      placement="right"
      :form="form"
      data-testid="kit-stepper-dialog"
      @close="open = false"
      @save="form.save()"
    >
      <template #header-actions>
        <CwaUiItemStepper
          v-model="position"
          :total="24"
          noun="order"
        />
      </template>
      <CwaUiFormSection title="Order">
        <CwaUiInput
          field="note"
          label="Note"
          info="Type here, then press an arrow: it asks before leaving."
        />
      </CwaUiFormSection>
    </CwaUiDialog>
  </div>
</template>

<style scoped>
.kit-periods {
  display: grid;
  gap: 1rem;
  justify-items: start;
}

p {
  margin: 0;
  color: var(--cwa-color-fg-muted);
}
</style>
