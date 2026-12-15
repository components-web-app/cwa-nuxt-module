// useCwaChangePassword: changes the signed-in user's password, with the step-up when needed.
import { computed, ref } from 'vue'
import { useCwa } from '#cwa/composables/public/cwa'
import { useCwaToast } from '#cwa/composables/public/cwa-toast'
import { useCwaConfirm } from '#cwa/composables/public/cwa-confirm'
import { writeOwnUserWithStepUp } from '#cwa/admin/account/own-user-step-up'
import { needsSsoReauthentication } from '#cwa/api/auth/sso'
import { useSsoStepUp } from '#cwa/composables/sso-step-up'

export const useCwaChangePassword = () => {
  const $cwa = useCwa()
  const toast = useCwaToast()
  const confirm = useCwaConfirm()
  const ssoStepUp = useSsoStepUp()
  const passwordNeeded = computed(() => $cwa.auth.user?.ssoOnly !== true)
  const oldPassword = ref('')
  const password = ref('')
  const repeatPassword = ref('')
  const submitting = ref(false)
  const saved = ref(false)
  const fieldErrors = ref<Record<string, string>>({})

  async function submit() {
    saved.value = false
    if (password.value !== repeatPassword.value) {
      fieldErrors.value = { repeatPassword: 'The passwords don\'t match.' }
      return false
    }
    const step = { button: 'Change password', hash: '#account' }
    if (!await ssoStepUp.ready(step)) {
      return false
    }
    submitting.value = true
    try {
      const { user, fieldErrors: errors, failure, error } = await writeOwnUserWithStepUp($cwa, confirm, { ...(passwordNeeded.value ? { oldPassword: oldPassword.value } : {}), plainPassword: password.value }, ['oldPassword', 'plainPassword'], {
        description: 'Changing your password needs your second factor too.',
        go: 'Change password',
      })
      if (!user && !passwordNeeded.value && error && needsSsoReauthentication(error)) {
        fieldErrors.value = {}
        await ssoStepUp.reauthenticate(step)
        return false
      }
      const { plainPassword, ...others } = errors
      fieldErrors.value = plainPassword ? { ...others, password: plainPassword } : others
      if (failure) {
        toast.show({ tone: 'error', title: 'Your password wasn\'t changed.', description: failure })
      }
      if (!user) {
        return false
      }
      oldPassword.value = ''
      password.value = ''
      repeatPassword.value = ''
      saved.value = true
      return true
    }
    finally {
      submitting.value = false
    }
  }

  return { oldPassword, passwordNeeded, password, repeatPassword, submit, submitting, fieldErrors, saved }
}
