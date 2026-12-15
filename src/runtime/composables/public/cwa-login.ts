// useCwaLogin: signs in with a password, a second factor or a provider's landing, then redirects.
import { computed, getCurrentInstance, onMounted, reactive, ref, toValue } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { FetchError } from 'ofetch'
import { withoutTrailingSlash } from 'ufo'
import { navigateTo, useRoute } from '#imports'
import { useCwa } from '#cwa/composables/public/cwa'
import { resolveRedirectTarget } from '#cwa/api/auth/login-redirect'
import { loginPath } from '#build/cwa-login-path'
import type { TwoFactorChallenge, TwoFactorMethod } from '#cwa/api/auth/two-factor'
import { forgetSsoSignIn, recalledSsoProvider, SSO_LANDING_KEYS, ssoLanding, ssoSignInError } from '#cwa/api/auth/sso-landing'
import type { SsoLanding } from '#cwa/api/auth/sso-landing'

type CwaLoginStep = 'password' | 'code' | 'setup'

export interface UseCwaLoginOps {
  redirect?: MaybeRefOrGetter<string | undefined>
  onSignedIn?: () => void
  stayOnPage?: boolean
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

function landingChallenge(landing: SsoLanding): TwoFactorChallenge {
  const methods = landing.methods?.filter((method): method is TwoFactorMethod => (['totp', 'passkey', 'recovery'] as string[]).includes(method)) ?? []
  return { methods: methods.length ? methods : ['totp'], ...(landing.trustedDeviceDays ? { trustedDeviceDays: landing.trustedDeviceDays } : {}) }
}

export const useCwaLogin = (ops: UseCwaLoginOps = {}) => {
  const $cwa = useCwa()
  const route = useRoute()
  const landing = ops.stayOnPage ? {} : ssoLanding(route.query)

  const credentials = reactive({
    username: '',
    password: '',
  })

  const error = ref()
  const submitting = ref(false)
  const step = ref<CwaLoginStep>(landing.step ?? 'password')
  const challenge = ref<TwoFactorChallenge | undefined>(landing.step === 'code' ? landingChallenge(landing) : undefined)
  const code = ref('')
  const trustDevice = ref(false)
  const twoFactorError = ref<string>()
  const locked = ref(false)

  function getRedirectTarget() {
    const explicit = toValue(ops.redirect)
    return resolveRedirectTarget(explicit === undefined ? route.query?.redirect : explicit)
  }

  function signedIn() {
    ops.onSignedIn?.()
    if (ops.stayOnPage) {
      return
    }
    navigateTo(getRedirectTarget(), { replace: withoutTrailingSlash(route.path) === loginPath })
  }

  function leaveTwoFactor(message?: string) {
    step.value = 'password'
    challenge.value = undefined
    code.value = ''
    trustDevice.value = false
    twoFactorError.value = undefined
    locked.value = false
    error.value = message
  }

  async function signIn() {
    submitting.value = true
    error.value = undefined
    const user = await $cwa.auth.signIn(credentials)
    if (user instanceof FetchError) {
      if (user.statusCode === 403 && user.data?.reason === 'two_factor_enrolment_required') {
        credentials.password = ''
        step.value = 'setup'
      }
      else if (user.status === 429) {
        const { twoFactorRefusal } = await import('#cwa/api/auth/two-factor')
        error.value = twoFactorRefusal(user, 'password').message
      }
      else {
        error.value = signInFailure(user)
      }
    }
    else if (user && 'twoFactor' in user) {
      const { twoFactorChallenge } = await import('#cwa/api/auth/two-factor')
      credentials.password = ''
      challenge.value = twoFactorChallenge(user)
      step.value = 'code'
    }
    else {
      signedIn()
    }
    submitting.value = false
  }

  async function finishSignIn() {
    const user = await $cwa.auth.completeSignIn()
    if (user instanceof FetchError) {
      leaveTwoFactor(signInFailure(user))
      return false
    }
    signedIn()
    return true
  }

  async function verify(method: 'code' | 'passkey' = 'code') {
    if (submitting.value || locked.value) {
      return
    }
    submitting.value = true
    twoFactorError.value = undefined
    const api = await import('#cwa/api/auth/two-factor')
    const passkeys = method === 'passkey' ? await import('#cwa/api/auth/passkeys') : undefined
    try {
      const factor = passkeys ? await passkeys.getPasskey(await api.passkeyRequestOptions($cwa)) : code.value.trim()
      await api.verifyTwoFactor($cwa, factor, trustDevice.value)
    }
    catch (caught) {
      submitting.value = false
      code.value = ''
      if (passkeys && caught instanceof passkeys.PasskeyError) {
        twoFactorError.value = caught.message
        return
      }
      const refusal = api.twoFactorRefusal(caught, 'code')
      if (refusal.kind === 'expired') {
        leaveTwoFactor(refusal.message)
        return
      }
      locked.value = refusal.kind === 'locked'
      twoFactorError.value = refusal.message
      return
    }
    await finishSignIn()
    submitting.value = false
  }

  getCurrentInstance() && !ops.stayOnPage && onMounted(() => {
    const query = route.query ?? {}
    if (!SSO_LANDING_KEYS.some(key => key in query)) {
      return
    }
    if (landing.error) {
      error.value = ssoSignInError(landing.error, recalledSsoProvider())
      forgetSsoSignIn()
    }
    const kept = Object.fromEntries(Object.entries(query).filter(([key]) => !(SSO_LANDING_KEYS as readonly string[]).includes(key)))
    navigateTo({ path: route.path, query: kept, hash: route.hash }, { replace: true })
  })

  return {
    credentials,
    error,
    submitting,
    signIn,
    step,
    challenge,
    code,
    trustDevice,
    twoFactorError,
    locked,
    verify,
    finishSignIn,
    restart: () => leaveTwoFactor(),
    redirectTarget: computed(getRedirectTarget),
  }
}
