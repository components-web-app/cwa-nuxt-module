// Sends an SSO-only user to sign in again with their provider before a step-up, and handles their return.
import { inject } from 'vue'
import { routerKey } from 'vue-router'
import type { Router } from 'vue-router'
import { useCwa } from '#cwa/composables/public/cwa'
import { useCwaConfirm } from '#cwa/composables/public/cwa-confirm'
import { useCwaToast } from '#cwa/composables/public/cwa-toast'

export interface SsoStepUp {
  button: string
  beside?: string
  hash?: string
  keep?: string
}

function pressAgain(step: { button: string, beside?: string }) {
  return `Press “${step.button}”${step.beside ? ` beside ${step.beside}` : ''} again`
}

export function useSsoStepUp() {
  const $cwa = useCwa()
  const confirm = useCwaConfirm()
  const toast = useCwaToast()
  const router = inject<Router | null>(routerKey, null)

  async function comeBackTo() {
    if (!router) {
      return window.location.pathname
    }
    const { SSO_LANDING_KEYS } = await import('#cwa/api/auth/sso-landing')
    const { path, query } = router.currentRoute.value
    return router.resolve({ path, query: Object.fromEntries(Object.entries(query).filter(([key]) => !(SSO_LANDING_KEYS as readonly string[]).includes(key))) }).fullPath
  }

  async function reauthenticate(step: SsoStepUp) {
    const sso = await import('#cwa/api/auth/sso')
    const { twoFactorRefusal } = await import('#cwa/api/auth/two-factor')
    let identities
    try {
      identities = await sso.readSsoIdentities($cwa)
    }
    catch (error) {
      toast.show({ tone: 'error', title: 'We couldn\'t confirm it\'s you.', description: twoFactorRefusal(error).message })
      return false
    }
    const identity = sso.mostRecentIdentity(identities.filter(({ needsRelink }) => !needsRelink))
    if (!identity) {
      const relink = identities.find(({ needsRelink }) => needsRelink)
      toast.show({ tone: 'error', title: 'We couldn\'t confirm it\'s you.', description: relink ? sso.relinkFirst(relink.name || relink.provider) : 'Your account has no linked account to sign in again with. Contact the site\'s administrator.' })
      return false
    }
    const name = identity.name || identity.provider
    const go = await confirm({
      title: `Confirm it's you with ${name}`,
      lines: [
        { text: `Your account signs in with a linked account instead of a password, so ${name} asks you to sign in again first.` },
        { text: `Then you come back to this page. ${pressAgain(step)} within 5 minutes to finish.`, emphasis: 'strong' },
      ],
      keep: 'Cancel',
      go: `Continue with ${name}`,
      tone: 'accent',
    })
    if (!go) {
      return false
    }
    try {
      sso.ssoNavigation.assign(await sso.startSsoReauthentication($cwa, { id: identity.provider, provider: name, ...step }, await comeBackTo()))
    }
    catch (error) {
      toast.show({ tone: 'error', title: 'We couldn\'t confirm it\'s you.', description: sso.isSsoProviderUnavailable(error) ? sso.ssoReauthenticationError('provider_error', name) : twoFactorRefusal(error).message })
    }
    return false
  }

  async function ready(step: SsoStepUp, user: { ssoOnly?: unknown } | undefined = $cwa.auth.user) {
    if (user?.ssoOnly !== true) {
      return true
    }
    const { recentlyReauthenticated } = await import('#cwa/api/auth/sso')
    return recentlyReauthenticated() || reauthenticate(step)
  }

  async function showLanding() {
    if (!router) {
      return undefined
    }
    const route = router.currentRoute.value
    if (!('sso_reauthenticated' in route.query) && !('sso_error' in route.query)) {
      return undefined
    }
    const { takeSsoReauthentication, ssoReauthenticationError } = await import('#cwa/api/auth/sso')
    const { SSO_LANDING_KEYS } = await import('#cwa/api/auth/sso-landing')
    const landed = takeSsoReauthentication(route.query)
    if (!landed) {
      return undefined
    }
    if (landed.error) {
      toast.show({ tone: 'error', title: 'We couldn\'t confirm it\'s you.', description: ssoReauthenticationError(landed.error, landed.provider) })
    }
    else {
      toast.show({
        tone: 'success',
        title: `Signed in again with ${landed.provider}`,
        description: landed.button ? `${pressAgain(landed)} within 5 minutes to finish.` : 'Try again within 5 minutes to finish.',
      })
    }
    const kept = Object.fromEntries(Object.entries(route.query).filter(([key]) => !(SSO_LANDING_KEYS as readonly string[]).includes(key)))
    await router.replace({ path: route.path, query: kept, hash: landed.hash ?? route.hash })
    return landed
  }

  return { ready, reauthenticate, showLanding }
}
