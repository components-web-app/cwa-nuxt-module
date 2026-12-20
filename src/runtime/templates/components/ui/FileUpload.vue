<!-- A file field that uploads, replaces or removes a resource's file, with a preview and save state. -->
<script setup lang="ts">
import { focusRingInset } from '#cwa/templates/components/core/ui/focus-ring'
import { computed, inject, ref, useId, useTemplateRef, watch } from 'vue'
import Field from '../core/ui/Field.vue'
import FileGlyph from '../core/ui/FileGlyph.vue'
import CwaUiButton from './Button.vue'
import { IDLE_STATE, useFieldProps } from '../core/ui/field-context'
import { useAnnounce } from '../core/ui/announce'
import { formSurfaceKey, managerTabKey, tabMetaOnlyKey } from '../core/ui/field-keys'
import { useCwaResourceUpload } from '#cwa/composables/cwa-resource-upload'
import type { ResourceModelField } from '#cwa/resources/model-editors'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'

export interface CwaUploadField {
  file: { readonly value: { name: string, size: string, url?: string, downloadUrl?: string, mimeType?: string } | undefined }
  state: { readonly value: CwaFieldState }
  updating: { readonly value: boolean }
  readOnly?: { readonly value: boolean }
  handleInputChangeFile: (file: File | undefined) => Promise<void>
  handleInputDeleteFile: () => Promise<void>
  retry: () => Promise<void>
  reset: () => Promise<void>
}

const props = withDefaults(defineProps<{
  label: string
  labelHidden?: boolean
  info?: string
  description?: string
  accept?: string
  disabled?: boolean
  disabledReason?: string
  field?: string
  upload?: CwaUploadField
}>(), {
  labelHidden: false,
  info: undefined,
  description: undefined,
  accept: undefined,
  disabled: false,
  disabledReason: undefined,
  field: undefined,
  upload: undefined,
})

const tab = inject(managerTabKey, undefined)
const metaOnly = inject(tabMetaOnlyKey, false)
props.field && tab?.register(props.field)
const tabIri = computed(() => tab?.iri.value)
const own = props.field && tab && !metaOnly && !props.upload ? useCwaResourceUpload(tabIri, { field: props.field, label: props.label }) : undefined
const bound = computed<CwaUploadField | undefined>(() => props.upload ?? own)

const id = useId()
const picker = useTemplateRef<HTMLInputElement>('picker')
const state = computed(() => bound.value?.state.value ?? IDLE_STATE)
const file = computed(() => bound.value?.file.value)
const brokenUrl = ref<string>()
const isImage = computed(() => !!file.value?.mimeType?.startsWith('image/') && !!file.value.url && file.value.url !== brokenUrl.value)
const inactive = computed(() => props.disabled || !!bound.value?.readOnly?.value || !bound.value || !!bound.value.updating.value)

const surface = inject(formSurfaceKey, undefined)
const announce = useAnnounce()
const sending = ref<string>()
const canRetry = computed(() => !!surface && state.value.status === 'error' && state.value.error?.kind !== 'violation')

watch(() => state.value.status, (status) => {
  if (!surface) {
    return
  }
  status === 'saving' && sending.value && announce(`Uploading ${sending.value}`)
  status === 'saved' && announce(`${props.label} saved`)
  status === 'error' && announce(`${props.label} wasn't saved. ${state.value.error?.message ?? ''}`)
})

const statusModel = computed<ResourceModelField<string>>(() => ({
  model: { value: file.value?.name },
  remoteChange: { value: undefined },
  readOnly: bound.value?.readOnly,
  retry: () => bound.value?.retry() ?? Promise.resolve(),
  reset: () => bound.value?.reset() ?? Promise.resolve(),
}))
const fieldProps = useFieldProps(props, { state, model: statusModel, controlId: id, inactive: () => !bound.value || !!bound.value.updating.value })

function choose() {
  picker.value?.click()
}

async function onPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const picked = input.files?.[0]
  input.value = ''
  if (!picked || !bound.value) {
    return
  }
  sending.value = picked.name
  try {
    await bound.value.handleInputChangeFile(picked)
  }
  finally {
    sending.value = undefined
  }
  surface && state.value.status === 'idle' && announce(`${picked.name} chosen`)
}

function remove() {
  bound.value?.handleInputDeleteFile()
}
</script>

<template>
  <Field
    v-bind="fieldProps"
  >
    <template #default="{ describedBy, busy, labelId }">
      <div
        :id="id"
        role="group"
        :aria-labelledby="labelId"
        :aria-describedby="describedBy"
        :aria-busy="busy ? 'true' : undefined"
        data-testid="file-upload"
        class="cwa:flex cwa:h-control cwa:items-center cwa:gap-2 cwa:pointer-coarse:h-hit"
      >
        <img
          v-if="isImage"
          :src="file!.url"
          alt=""
          class="cwa:size-control cwa:shrink-0 cwa:bg-field cwa:object-cover cwa:pointer-coarse:size-hit"
          @error="brokenUrl = file!.url"
        >
        <span
          v-else-if="file"
          aria-hidden="true"
          data-testid="file-thumbnail-file"
          class="cwa:grid cwa:size-control cwa:shrink-0 cwa:place-items-center cwa:bg-field cwa:text-muted-on-field cwa:pointer-coarse:size-hit"
        >
          <FileGlyph />
        </span>
        <span
          v-else
          aria-hidden="true"
          data-testid="file-thumbnail-empty"
          class="cwa:size-control cwa:shrink-0 cwa:bg-field cwa:pointer-coarse:size-hit"
        >
          <svg
            viewBox="0 0 1 1"
            preserveAspectRatio="none"
            class="cwa:block cwa:size-full cwa:text-fg-muted"
          >
            <line
              x1="0"
              y1="1"
              x2="1"
              y2="0"
              stroke="currentColor"
              stroke-width="1.5"
              vector-effect="non-scaling-stroke"
            />
          </svg>
        </span>
        <a
          v-if="file?.downloadUrl && !sending"
          :href="file.downloadUrl"
          download
          target="_blank"
          rel="noopener"
          data-testid="file-name"
          :class="[focusRingInset, 'cwa:flex cwa:h-full cwa:min-w-0 cwa:max-w-[6rem] cwa:items-center cwa:text-control cwa:text-fg cwa:underline cwa:underline-offset-2 cwa:hover:text-accent-fg cwa:sm:max-w-[12rem]']"
        ><span class="cwa:truncate"><span class="cwa:sr-only">Download </span>{{ `${file.name} · ${file.size}` }}</span></a>
        <span
          v-else
          class="cwa:min-w-0 cwa:max-w-[6rem] cwa:truncate cwa:text-control cwa:sm:max-w-[12rem]"
          :class="file ? 'cwa:text-fg' : 'cwa:text-fg-muted'"
          data-testid="file-name"
        >{{ sending ? `Uploading ${sending}` : file ? `${file.name} · ${file.size}` : 'No file' }}</span>
        <CwaUiButton
          :label="file ? 'Replace' : 'Upload'"
          :disabled="inactive"
          :loading="!!bound?.updating.value"
          data-testid="file-choose"
          @click="choose"
        />
        <CwaUiButton
          v-if="file"
          label="Remove"
          :disabled="inactive"
          data-testid="file-remove"
          @click="remove"
        />
        <input
          ref="picker"
          type="file"
          class="cwa:sr-only"
          tabindex="-1"
          aria-hidden="true"
          :accept="accept"
          data-testid="file-picker"
          @change="onPicked"
        >
      </div>
    </template>
    <template
      v-if="canRetry"
      #after
    >
      <CwaUiButton
        label="Retry"
        size="sm"
        :disabled="inactive"
        class="cwa:mt-2 cwa:self-start"
        data-testid="file-retry"
        @click="bound?.retry()"
      />
    </template>
    <template
      v-if="$slots.beside"
      #beside
    >
      <slot name="beside" />
    </template>
  </Field>
</template>
