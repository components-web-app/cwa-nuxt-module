// useCwaChangeEmail: changes the signed-in user's email, or cancels a pending change.
import { computed, ref } from 'vue'
import { useCwa } from '#cwa/composables/public/cwa'
import { useCwaConfirm } from '#cwa/composables/public/cwa-confirm'
import { useCwaToast } from '#cwa/composables/public/cwa-toast'
import { useSsoStepUp } from '#cwa/composables/sso-step-up'
import { writeOwnUser } from '#cwa/admin/account/own-user-write'
import { writeOwnUserWithStepUp } from '#cwa/admin/account/own-user-step-up'
import { needsSsoReauthentication } from '#cwa/api/auth/sso'
import type { CwaUser } from '#cwa/storage/stores/auth/state'

export const useCwaChangeEmail = () => {
  const $cwa = useCwa()
  const toast = useCwaToast()
  const confirm = useCwaConfirm()
  const ssoStepUp = useSsoStepUp()
  const passwordNeeded = computed(() => $cwa.auth.user?.ssoOnly !== true)
  const newEmail = ref('')
  const oldPassword = ref('')
  const submitting = ref(false)
  const fieldErrors = ref<Record<string, string>>({})
  const returned = ref<CwaUser>()

  const pending = computed<string | undefined>(() => ((returned.value ?? $cwa.auth.user)?.newEmailAddress as string | null | undefined) || undefined)

  async function submit() {
    const step = { button: 'Change email', hash: '#account', keep: newEmail.value }
    if (!await ssoStepUp.ready(step)) {
      return false
    }
    submitting.value = true
    try {
      const { user, fieldErrors: errors, failure, error } = await writeOwnUserWithStepUp($cwa, confirm, { newEmailAddress: newEmail.value, ...(passwordNeeded.value ? { oldPassword: oldPassword.value } : {}) }, ['newEmailAddress', 'oldPassword'], {
        description: `Changing your email to ${newEmail.value} needs your second factor too.`,
        go: 'Change email',
      })
      if (!user && !passwordNeeded.value && error && needsSsoReauthentication(error)) {
        fieldErrors.value = {}
        await ssoStepUp.reauthenticate(step)
        return false
      }
      fieldErrors.value = errors
      if (failure) {
        toast.show({ tone: 'error', title: 'Your email wasn\'t changed.', description: failure })
      }
      if (!user) {
        return false
      }
      returned.value = user
      newEmail.value = ''
      oldPassword.value = ''
      return true
    }
    finally {
      submitting.value = false
    }
  }

  async function cancel() {
    submitting.value = true
    try {
      const { user, fieldErrors: errors, failure } = await writeOwnUser($cwa, { newEmailAddress: null }, ['newEmailAddress'])
      fieldErrors.value = errors
      if (failure) {
        toast.show({ tone: 'error', title: 'The email change wasn\'t cancelled.', description: failure })
      }
      if (user) {
        returned.value = user
      }
      return !!user
    }
    finally {
      submitting.value = false
    }
  }
  return { newEmail, oldPassword, passwordNeeded, submit, cancel, pending, submitting, fieldErrors }
}
