import { inject } from 'vue'
import { routerKey } from 'vue-router'
import type { Router } from 'vue-router'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import { useCwaToast } from '#cwa/composables/cwa-toast'

export interface SsoStepUp {
  button: string
  beside?: string
  hash?: string
}

function pressAgain(step: { button: string, beside?: string }) {
  return `Press “${step.button}”${step.beside ? ` beside ${step.beside}` : ''} again`
}

export function useSsoStepUp() {
  const $cwa = useCwa()
  const confirm = useCwaConfirm()
  const toast = useCwaToast()
  const router = inject<Router | null>(routerKey, null)

  async function reauthenticate(step: SsoStepUp) {
    const sso = await import('#cwa/api/sso')
    const { twoFactorRefusal } = await import('#cwa/api/two-factor')
    let identity
    try {
      identity = sso.mostRecentIdentity(await sso.readSsoIdentities($cwa))
    }
    catch (error) {
      toast.show({ tone: 'error', title: 'We couldn\'t confirm it\'s you.', description: twoFactorRefusal(error).message })
      return false
    }
    if (!identity) {
      toast.show({ tone: 'error', title: 'We couldn\'t confirm it\'s you.', description: 'Your account has no linked account to sign in again with. Contact the site\'s administrator.' })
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
      sso.ssoNavigation.assign(await sso.startSsoReauthentication($cwa, { id: identity.provider, provider: name, ...step }, router?.currentRoute.value.path ?? window.location.pathname))
    }
    catch (error) {
      toast.show({ tone: 'error', title: 'We couldn\'t confirm it\'s you.', description: twoFactorRefusal(error).message })
    }
    return false
  }

  async function ready(step: SsoStepUp) {
    if ($cwa.auth.user?.ssoOnly !== true) {
      return true
    }
    const { recentlyReauthenticated } = await import('#cwa/api/sso')
    return recentlyReauthenticated() || reauthenticate(step)
  }

  async function showLanding() {
    if (!router) {
      return
    }
    const route = router.currentRoute.value
    if (!('sso_reauthenticated' in route.query)) {
      return
    }
    const { takeSsoReauthentication } = await import('#cwa/api/sso')
    const { SSO_LANDING_KEYS } = await import('#cwa/api/sso-landing')
    const landed = takeSsoReauthentication(route.query)
    if (landed) {
      toast.show({
        tone: 'success',
        title: `Signed in again with ${landed.provider}`,
        description: landed.button ? `${pressAgain(landed)} within 5 minutes to finish.` : 'Try again within 5 minutes to finish.',
      })
    }
    const kept = Object.fromEntries(Object.entries(route.query).filter(([key]) => !(SSO_LANDING_KEYS as readonly string[]).includes(key)))
    await router.replace({ path: route.path, query: kept, hash: landed?.hash ?? route.hash })
  }

  return { ready, reauthenticate, showLanding }
}
