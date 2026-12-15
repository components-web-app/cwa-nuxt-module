<!-- The username and password step of the sign-in form. -->
<template>
  <AuthTemplate
    ref="template"
    :title="title"
    :submitting="submitting"
    :submit-button-text="submitButtonText"
    :error="error"
    :main="main"
    @submit="$emit('submit')"
  >
    <slot name="header" />
    <CwaUiInput
      v-model="credentials.username"
      label="Username or Email"
      name="username"
      autocomplete="username"
      required
    />
    <CwaUiInput
      v-model="credentials.password"
      label="Password"
      name="password"
      type="password"
      autocomplete="current-password"
      required
    />
    <slot name="footer">
      <div
        v-if="homePath || forgotPasswordPath"
        class="cwa:flex cwa:flex-wrap cwa:items-center cwa:justify-between cwa:gap-x-4 cwa:gap-y-2"
      >
        <AuthPageLink
          v-if="homePath"
          :link-to="homePath"
          link-text="< Back to home"
        />
        <AuthPageLink
          v-if="forgotPasswordPath"
          :link-to="forgotPasswordPath"
          link-text="Forgot your password?"
        />
      </div>
    </slot>
    <template
      v-if="$slots.after"
      #after
    >
      <slot name="after" />
    </template>
  </AuthTemplate>
</template>

<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from 'vue'
import AuthTemplate from './_parts/AuthTemplate.vue'
import AuthPageLink from './_parts/AuthPageLink.vue'
import CwaUiInput from '../../ui/Input.vue'

const emit = defineEmits(['submit', 'update:modelValue'])

const props = withDefaults(defineProps<{
  title?: string
  submitButtonText: string
  submitting: boolean
  modelValue: {
    username: string
    password: string
  }
  error?: string
  main?: boolean
  homePath?: string | false
  forgotPasswordPath?: string | false
  takeFocus?: boolean
}>(), {
  title: 'Sign in',
  error: undefined,
  main: true,
  homePath: '/',
  forgotPasswordPath: '/forgot-password',
  takeFocus: false,
})

const template = useTemplateRef<InstanceType<typeof AuthTemplate>>('template')

onMounted(() => {
  if (props.takeFocus) {
    template.value?.focusField('username')
  }
})

defineSlots<{
  header(): any
  footer(): any
  after?(): any
}>()

const credentials = computed({
  get() {
    return props.modelValue
  },
  set(newValue) {
    emit('update:modelValue', newValue)
  },
})
</script>
