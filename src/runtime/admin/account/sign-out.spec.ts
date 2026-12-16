// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, ref } from 'vue'
import { FetchError } from 'ofetch'
import * as cwaComposable from '#cwa/composables/public/cwa'
import { useSignOut } from '#cwa/admin/account/sign-out'

const { showToast, dismissToast } = vi.hoisted(() => ({ showToast: vi.fn(), dismissToast: vi.fn() }))

vi.mock('#cwa/composables/public/cwa-toast', () => ({
  useCwaToast: () => ({ show: showToast, dismiss: dismissToast }),
}))

function mockCwa(answers: Array<'ok' | 'busy' | 'signed-out'>) {
  const signedIn = ref(true)
  const signOut = vi.fn(async () => {
    const answer = answers.shift()
    if (answer === 'ok') {
      signedIn.value = false
      return undefined
    }
    if (answer === 'signed-out') {
      signedIn.value = false
    }
    return Object.assign(new FetchError('refused'), { statusCode: answer === 'busy' ? 503 : 401 })
  })
  const auth = {
    signOut,
    get signedIn() {
      return computed(() => signedIn.value)
    },
  }
  // @ts-expect-error partial mock
  vi.spyOn(cwaComposable, 'useCwa').mockReturnValue({ auth })
  return { signOut }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('signing out', () => {
  test('a sign-out that fails while still signed in says so, with Try again, and stays until closed', async () => {
    const { signOut } = mockCwa(['busy', 'ok'])
    await useSignOut()()

    expect(showToast).toHaveBeenCalledOnce()
    const toast = showToast.mock.calls[0]![0]
    expect(toast).toMatchObject({ id: 'cwa-sign-out-failed', tone: 'error', title: 'You\'re still signed in.' })
    expect(toast.duration).toBeUndefined()
    expect(toast.actions.map((action: { label: string }) => action.label)).toEqual(['Try again'])

    await toast.actions[0].onClick()
    expect(signOut).toHaveBeenCalledTimes(2)
    expect(showToast).toHaveBeenCalledOnce()
    expect(dismissToast).toHaveBeenCalledWith('cwa-sign-out-failed')
  })

  test('a sign-out that works, or a refusal that left nobody signed in, says nothing', async () => {
    mockCwa(['ok', 'signed-out'])
    const signOut = useSignOut()
    await signOut()
    await signOut()
    expect(showToast).not.toHaveBeenCalled()
  })
})
