// useCwaResetPassword: sets a new password from a reset link and shows the form's errors.
import { computed, reactive, ref } from 'vue'
import { FetchError } from 'ofetch'
import { navigateTo, useRoute } from '#imports'
import { useCwa } from '#cwa/composables/public/cwa'
import { loginPath } from '#build/cwa-login-path'

export const useCwaResetPassword = () => {
  const route = useRoute()
  const $cwa = useCwa()

  const error = ref<string | null>(null)
  const submitting = ref(false)
  const success = ref(false)
  const submittedFormIri = ref<string | null>(null)

  const passwords = reactive({
    first: '',
    second: '',
  })

  const inputErrors = computed(() => {
    const formIri = submittedFormIri.value
    if (!formIri) {
      return
    }
    return {
      form: $cwa.forms.getFormViewErrors(formIri, 'password_update').value,
      password: $cwa.forms.getFormViewErrors(formIri, 'password_update[plainPassword][first]').value,
    }
  })

  submittedFormIri.value && $cwa.forms.getFormViewErrors(submittedFormIri.value, 'password_update[plainPassword][first]')

  function getStringFromParam(paramName: string): string {
    const paramValue = route.params[paramName]
    return (Array.isArray(paramValue) ? paramValue[0] : paramValue) || ''
  }

  function handleResetError(fetchError: FetchError) {
    if (fetchError.status === 404) {
      return 'The reset link is invalid or has expired. Please restart the reset password process.'
    }
    if (fetchError.status === 422) {
      $cwa.resourcesManager.storeResource({
        resource: fetchError.data,
      })
      submittedFormIri.value = fetchError.data['@id']
      return
    }
    return fetchError.data?.message || fetchError.statusMessage || 'Unexpected error'
  }

  async function resetPassword() {
    if (success.value) {
      navigateTo(loginPath)
    }
    const previousFormIri = submittedFormIri.value
    if (previousFormIri) {
      $cwa.resourcesManager.removeResource({ resource: previousFormIri })
      submittedFormIri.value = null
    }
    submitting.value = true
    error.value = null
    const response = await $cwa.auth.resetPassword({
      username: getStringFromParam('username'),
      token: getStringFromParam('token'),
      passwords,
    })
    if (response instanceof FetchError) {
      error.value = handleResetError(response)
    }
    else {
      success.value = true
    }
    submitting.value = false
  }
  return {
    error,
    submitting,
    success,
    passwords,
    inputErrors,
    resetPassword,
  }
}
