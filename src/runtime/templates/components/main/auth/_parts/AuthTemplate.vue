<!-- The auth card: title, alerts, form surface and submit button, shared by every auth step. -->
<template>
  <AuthFrame
    :framed="!signInCard"
    :main="main"
  >
    <div
      data-testid="auth-card"
      v-bind="$attrs"
      class="cwa-sign-in cwa:mx-auto cwa:w-full cwa:max-w-md cwa:bg-surface cwa:px-4 cwa:py-8 cwa:text-control cwa:text-fg cwa:shadow-popover cwa:[--cwa-spacing-control:var(--cwa-spacing-control-lg)] cwa:[--cwa-text-control:var(--cwa-text-control-lg)] cwa:sm:px-10"
    >
      <SignInHeader v-if="signInCard" />
      <h1
        v-if="title"
        ref="title"
        class="cwa:mt-0 cwa:mb-stack cwa:text-title cwa:text-fg"
      >
        {{ title }}
      </h1>
      <p
        role="status"
        data-testid="auth-announcement"
        class="cwa:sr-only"
      >
        {{ announcement }}
      </p>
      <CwaUiAlert
        v-if="errorText"
        ref="errorAlert"
        tone="danger"
        :title="errorText"
        data-testid="auth-error"
        class="cwa:mb-stack"
      />
      <CwaUiAlert
        v-else-if="success"
        ref="successAlert"
        tone="success"
        :title="success"
        data-testid="auth-success"
        class="cwa:mb-stack"
      >
        <slot
          v-if="$slots.success"
          name="success"
        />
      </CwaUiAlert>
      <form
        ref="form"
        action="#"
        method="post"
        class="cwa:flex cwa:flex-col cwa:gap-y-stack"
        @submit.prevent="$emit('submit')"
      >
        <slot />
        <CwaUiButton
          v-if="!hideSubmit"
          type="submit"
          variant="solid"
          :label="submitButtonText"
          :loading="submitting"
          class="cwa:w-full"
        />
      </form>
      <slot name="after" />
    </div>
  </AuthFrame>
</template>

<script setup lang="ts">
import { computed, inject, provide, useTemplateRef, watch } from 'vue'
import CwaUiAlert from '../../../ui/Alert.vue'
import CwaUiButton from '../../../ui/Button.vue'
import { formSurfaceKey } from '../../../core/ui/field-keys'
import { moveFocus } from '../../../core/ui/move-focus'
import AuthFrame from './AuthFrame.vue'
import { signInCardKey } from './sign-in-card'

defineOptions({ inheritAttrs: false })

defineEmits(['submit'])
const props = withDefaults(defineProps<{
  title?: string
  submitButtonText: string
  submitting: boolean
  error?: string | null | string[]
  fieldErrors?: string
  success?: string
  hideSubmit?: boolean
  main?: boolean
}>(), {
  title: undefined,
  error: undefined,
  fieldErrors: undefined,
  success: undefined,
  hideSubmit: false,
  main: true,
})

const signInCard = inject(signInCardKey, undefined)
const SignInHeader = () => signInCard?.header()

provide(formSurfaceKey, { unsaved: () => false, register: () => () => {} })

const errorText = computed(() => (Array.isArray(props.error) ? props.error.join(' ') : props.error) || undefined)

const announcement = computed(() => errorText.value ?? props.fieldErrors ?? props.success ?? '')

const form = useTemplateRef<HTMLFormElement>('form')
const successAlert = useTemplateRef<{ focus: () => void }>('successAlert')
const errorAlert = useTemplateRef<{ focus: () => void }>('errorAlert')
const titleHeading = useTemplateRef<HTMLElement>('title')

watch(() => props.fieldErrors, (fieldErrors) => {
  if (fieldErrors) {
    form.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }
}, { flush: 'post' })

watch(() => props.success, (success) => {
  if (success) {
    successAlert.value?.focus()
  }
}, { flush: 'post' })

function submitForm() {
  if (!form.value) {
    return
  }
  form.value.submit()
}

function focusTitle() {
  moveFocus(titleHeading.value)
}

function focusError() {
  errorAlert.value?.focus()
}

function focusField(name: string) {
  form.value?.querySelector<HTMLElement>(`[name="${name}"]`)?.focus()
}

defineExpose({
  submitForm,
  focusTitle,
  focusError,
  focusField,
})
defineSlots<{
  default(): any
  success?(): any
  after?(): any
}>()
</script>

<style src="./sign-in.css"></style>
