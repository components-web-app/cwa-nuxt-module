// useCwaResendVerifyEmail: resends a verification email, counting down while the API throttles it.
import { getCurrentScope, onScopeDispose, ref } from 'vue'
import { FetchError } from 'ofetch'
import { consola as logger } from 'consola'
import { useCwa } from '#cwa/composables/public/cwa'
import { formatWait, retryAfterSeconds } from '#cwa/api/retry-after'

export const useCwaResendVerifyEmail = () => {
  const $cwa = useCwa()

  const error = ref<string | undefined>()
  const submitting = ref(false)
  const success = ref(false)
  const retryIn = ref(0)
  let countdown: ReturnType<typeof setInterval> | undefined

  function stopCountdown() {
    clearInterval(countdown)
    countdown = undefined
  }

  function startCountdown(seconds: number) {
    stopCountdown()
    retryIn.value = seconds
    countdown = setInterval(() => {
      retryIn.value = Math.max(retryIn.value - 1, 0)
      if (!retryIn.value) {
        stopCountdown()
      }
    }, 1000)
  }

  if (getCurrentScope()) {
    onScopeDispose(stopCountdown)
  }

  function handleResetError(fetchError: FetchError) {
    if (fetchError.status === 429) {
      const seconds = retryAfterSeconds(fetchError)
      error.value = `A confirmation email was already sent. You can send another ${seconds ? `in ${formatWait(seconds)}` : 'shortly'}.`
      if (seconds) {
        startCountdown(seconds)
      }
    }
    else if (fetchError.status === 503) {
      error.value = 'The email couldn\'t be sent. Please try again.'
    }
    else if (fetchError.status === 400) {
      error.value = 'The email couldn\'t be sent. Please contact the site administrator.'
      logger.warn('[CWA] The API refused to send the email (400). The likely cause is that this site\'s origin is not in the API\'s `user.email_links.allowed_origins` and no `default_origin` is configured.')
    }
    else if (fetchError.status === 404) {
      error.value = 'Username not found'
    }
    else {
      error.value = fetchError.data?.message || fetchError.statusMessage || 'Unexpected error'
    }
  }

  async function resendVerifyEmail(username: string, type: 'current' | 'new' = 'current') {
    if (!username) {
      error.value = 'Please enter a username'
      return
    }
    submitting.value = true
    error.value = undefined
    success.value = false
    const callFunction = (type: 'current' | 'new') => {
      if (type === 'new') {
        return $cwa.auth.resendVerifyNewEmail(username)
      }
      return $cwa.auth.resendVerifyEmail(username)
    }
    const response = await callFunction(type)
    if (response instanceof FetchError) {
      handleResetError(response)
    }
    else {
      success.value = true
    }
    submitting.value = false
  }

  return {
    resendVerifyEmail,
    error,
    submitting,
    success,
    retryIn,
  }
}
