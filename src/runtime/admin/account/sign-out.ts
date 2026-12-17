// Signs out, with a Try again toast when the API still has the admin signed in.
import { FetchError } from 'ofetch'
import { useCwa } from '#cwa/composables/public/cwa'
import { useCwaToast } from '#cwa/composables/public/cwa-toast'

const FAILED_TOAST = 'cwa-sign-out-failed'

export function useSignOut() {
  const $cwa = useCwa()
  const toast = useCwaToast()

  async function signOut() {
    toast.dismiss(FAILED_TOAST)
    const result = await $cwa.auth.signOut()
    if (result instanceof FetchError && $cwa.auth.signedIn.value) {
      toast.show({
        id: FAILED_TOAST,
        tone: 'error',
        title: 'You\'re still signed in.',
        description: 'Signing out didn\'t work. Try again before you leave this computer.',
        actions: [{ label: 'Try again', onClick: () => signOut() }],
      })
    }
    return result
  }

  return signOut
}
