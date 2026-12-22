<!-- The body of a conflict's popover: who changed the field, both versions, with Use theirs and Keep mine. -->
<script setup lang="ts">
import { useTemplateRef } from 'vue'
import CwaUiButton from '../../ui/Button.vue'
import { shownValue } from './field-value'
import type { FieldValueFormat } from './field-value'

const { who, theirs, yours, format } = defineProps<{
  who: string
  theirs?: { value: unknown }
  yours?: { value: unknown }
  format?: FieldValueFormat
}>()

const emit = defineEmits<{ theirs: [], mine: [] }>()

const actions = useTemplateRef<HTMLElement>('actions')

function focusTheirs() {
  actions.value?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
}

defineExpose({ focusTheirs })
</script>

<template>
  <p class="cwa:m-0 cwa:trim-text">
    {{ who }} changed this while you were editing.
  </p>
  <dl
    v-if="theirs || yours"
    class="cwa:m-0 cwa:mt-2 cwa:grid cwa:gap-1 cwa:text-helper"
  >
    <template v-if="theirs">
      <dt class="cwa:text-fg-muted">
        {{ who }}’s
      </dt>
      <dd class="cwa:m-0 cwa:bg-field cwa:px-3 cwa:py-2 cwa:break-words">
        {{ shownValue(theirs.value, format) }}
      </dd>
    </template>
    <template v-if="yours">
      <dt class="cwa:text-fg-muted">
        Yours
      </dt>
      <dd class="cwa:m-0 cwa:bg-field cwa:px-3 cwa:py-2 cwa:break-words">
        {{ shownValue(yours.value, format) }}
      </dd>
    </template>
  </dl>
  <div
    ref="actions"
    class="cwa:mt-4 cwa:flex cwa:flex-wrap cwa:justify-end cwa:gap-actions"
  >
    <CwaUiButton
      :label="`Use ${who}’s`"
      size="sm"
      data-testid="field-status-theirs"
      @click="emit('theirs')"
    />
    <CwaUiButton
      label="Keep mine"
      size="sm"
      data-testid="field-status-mine"
      @click="emit('mine')"
    />
  </div>
</template>
