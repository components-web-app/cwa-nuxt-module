import { computed, ref } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import type { CwaConfirmFactor } from '#cwa/composables/cwa-confirm'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { useSsoStepUp } from '#cwa/composables/sso-step-up'
import { writeOwnUser } from '#cwa/api/own-user-write'
import { stepUpPassword, TWO_FACTOR_CODE, twoFactorMethods } from '#cwa/api/two-factor'
import type { CwaUser } from '#cwa/storage/stores/auth/state'

const EMAIL_FIELDS = ['newEmailAddress', 'oldPassword', TWO_FACTOR_CODE]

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

  async function write(data: Record<string, unknown>, fields: string[], failed: string) {
    submitting.value = true
    try {
      const { user, fieldErrors: errors, failure } = await writeOwnUser($cwa, data, fields)
      fieldErrors.value = errors
      if (failure) {
        toast.show({ tone: 'error', title: failed, description: failure })
      }
      if (user) {
        returned.value = user
      }
      return user
    }
    finally {
      submitting.value = false
    }
  }

  function send(twoFactorCode?: CwaConfirmFactor) {
    const data = { newEmailAddress: newEmail.value, ...(passwordNeeded.value ? { oldPassword: oldPassword.value } : {}), ...(twoFactorCode === undefined ? {} : { twoFactorCode }) }
    return write(data, EMAIL_FIELDS, 'Your email wasn\'t changed.')
  }

  async function stepUp() {
    let user: CwaUser | undefined
    const known = twoFactorMethods($cwa.auth.user?.twoFactorMethods)
    const methods = known.length ? known : twoFactorMethods(['totp', 'recovery'])
    await confirm({
      title: 'Confirm it\'s you',
      description: `Changing your email to ${newEmail.value} needs your second factor too.`,
      keep: 'Cancel',
      go: 'Change email',
      tone: 'accent',
      password: stepUpPassword($cwa, {
        given: passwordNeeded.value ? oldPassword.value : '',
        error: { twoFactor: { methods, message: fieldErrors.value[TWO_FACTOR_CODE] } },
        submit: async (_password, code) => {
          user = await send(code)
          const message = fieldErrors.value[TWO_FACTOR_CODE]
          return message ? { twoFactor: { methods, message } } : undefined
        },
      }),
    })
    return user
  }

  async function submit() {
    if (!await ssoStepUp.ready({ button: 'Change email', hash: '#account' })) {
      return false
    }
    let user = await send()
    if (!user && fieldErrors.value[TWO_FACTOR_CODE]) {
      user = await stepUp()
    }
    const { [TWO_FACTOR_CODE]: _, ...shown } = fieldErrors.value
    fieldErrors.value = shown
    if (!user) {
      return false
    }
    newEmail.value = ''
    oldPassword.value = ''
    return true
  }

  async function cancel() {
    return !!await write({ newEmailAddress: null }, ['newEmailAddress'], 'The email change wasn\'t cancelled.')
  }

  return { newEmail, oldPassword, passwordNeeded, submit, cancel, pending, submitting, fieldErrors }
}
