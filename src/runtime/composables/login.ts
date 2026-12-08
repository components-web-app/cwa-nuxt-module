import { reactive, ref, toValue } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { FetchError } from 'ofetch'
import { withoutTrailingSlash } from 'ufo'
import { navigateTo, useRoute } from '#imports'
import { useCwa } from '#cwa/composables/cwa'
import { resolveRedirectTarget } from '#cwa/api/login-redirect'
import { loginPath } from '#build/cwa-login-path'

export interface UseCwaLoginOps {
  redirect?: MaybeRefOrGetter<string | undefined>
}

const INVALID_CREDENTIALS = 'Invalid credentials.'
const COOKIE_NOT_KEPT = 'We couldn\'t keep you signed in. Your browser didn\'t store the sign-in cookie; check the site\'s cookie settings or try again.'
const SIGN_IN_FAILED = 'We couldn\'t sign you in. Please try again.'

function requestPath(request: FetchError['request']) {
  const url = typeof request === 'string' ? request : request instanceof Request ? request.url : undefined
  if (!url) {
    return undefined
  }
  try {
    return new URL(url, 'http://localhost').pathname.replace(/\/+$/, '')
  }
  catch {
    return undefined
  }
}

function signInFailure(error: FetchError) {
  if (error.status !== 401) {
    return SIGN_IN_FAILED
  }
  return requestPath(error.request)?.endsWith('/login') ? INVALID_CREDENTIALS : COOKIE_NOT_KEPT
}

export const useCwaLogin = (ops: UseCwaLoginOps = {}) => {
  const $cwa = useCwa()
  const route = useRoute()

  const credentials = reactive({
    username: '',
    password: '',
  })

  const error = ref()
  const submitting = ref(false)

  function getRedirectTarget() {
    const explicit = toValue(ops.redirect)
    return resolveRedirectTarget(explicit === undefined ? route.query?.redirect : explicit)
  }

  async function signIn() {
    submitting.value = true
    error.value = undefined
    const user = await $cwa.auth.signIn(credentials)
    if (user instanceof FetchError) {
      error.value = signInFailure(user)
    }
    else {
      navigateTo(getRedirectTarget(), { replace: withoutTrailingSlash(route.path) === loginPath })
    }
    submitting.value = false
  }

  return {
    credentials,
    error,
    submitting,
    signIn,
  }
}
