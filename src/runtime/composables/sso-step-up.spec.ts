// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, routerKey } from 'vue-router'
import { useSsoStepUp } from './sso-step-up'

const { show } = vi.hoisted(() => ({ show: vi.fn() }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => ({ cwaFetch: { fetch: vi.fn() }, auth: { user: { '@id': '/_/users/1', 'ssoOnly': true } } }) }))
vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => vi.fn() }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))

async function land(path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:any(.*)', component: { render: () => null } }] })
  await router.push(path)
  let stepUp!: ReturnType<typeof useSsoStepUp>
  mount(defineComponent({
    setup() {
      stepUp = useSsoStepUp()
      return () => h('div')
    },
  }), { global: { provide: { [routerKey as symbol]: router } } })
  await stepUp.showLanding()
  await flushPromises()
  return { router, stepUp }
}

beforeEach(() => {
  show.mockReset()
  sessionStorage.clear()
})

describe('coming back from signing in again with a linked account (#658, unconfirmed: the bundle\'s security review)', () => {
  test('says what to press to finish, opens the tab it was pressed on, drops the landing and counts as a recent sign-in', async () => {
    sessionStorage.setItem('cwa_sso_reauthenticating', JSON.stringify({ provider: 'Google', button: 'Turn off', hash: '#security' }))
    const { router, stepUp } = await land('/_cwa/account?sso_reauthenticated=google&keep=1')
    expect(show).toHaveBeenCalledExactlyOnceWith({ tone: 'success', title: 'Signed in again with Google', description: 'Press “Turn off” again within 5 minutes to finish.' })
    expect(router.currentRoute.value.fullPath).toBe('/_cwa/account?keep=1#security')
    expect(sessionStorage.getItem('cwa_sso_reauthenticating')).toBeNull()
    expect(await stepUp.ready({ button: 'Turn off' })).toBe(true)
  })

  test('names what the button was beside, so a list row is clear', async () => {
    sessionStorage.setItem('cwa_sso_reauthenticating', JSON.stringify({ provider: 'GitHub', button: 'Remove', beside: 'Google', hash: '#security' }))
    await land('/_cwa/account?sso_reauthenticated=github')
    expect(show.mock.calls[0]![0].description).toBe('Press “Remove” beside Google again within 5 minutes to finish.')
  })

  test('an ordinary visit says nothing and counts as no sign-in', async () => {
    const { router } = await land('/_cwa/account?keep=1')
    expect(show).not.toHaveBeenCalled()
    expect(router.currentRoute.value.fullPath).toBe('/_cwa/account?keep=1')
    expect(sessionStorage.getItem('cwa_sso_reauthenticated')).toBeNull()
  })
})
