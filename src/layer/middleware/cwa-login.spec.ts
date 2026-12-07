// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { computed, ref } from 'vue'
import * as nuxt from 'nuxt/app'
import cwaLoginMiddleware from './cwa-login'

function login(query: Record<string, unknown> = {}) {
  return { path: '/login', fullPath: '/login', query, hash: '', params: {}, meta: {}, matched: [] } as unknown as RouteLocationNormalizedLoaded
}

function mockAuth({ believed, valid = believed }: { believed: boolean, valid?: boolean }) {
  const signedIn = ref(believed)
  const refreshUser = vi.fn(async () => {
    signedIn.value = valid
  })
  vi.spyOn(nuxt, 'useNuxtApp').mockImplementation(() => ({ $cwa: { auth: { signedIn: computed(() => signedIn.value), refreshUser } } }) as never)
  return refreshUser
}

describe('the login page for someone already signed in (#539)', () => {
  beforeEach(() => {
    vi.spyOn(nuxt, 'navigateTo').mockImplementation(() => 'redirected' as never)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test.each([
    ['home', {}, '/'],
    ['where they were going', { redirect: '/_cwa/pages?page=2' }, '/_cwa/pages?page=2'],
    ['home, never another site', { redirect: '//evil.example.com' }, '/'],
  ])('sends them on to %s, leaving the page they came from in the history', async (_, query, target) => {
    const refreshUser = mockAuth({ believed: true })
    expect(await cwaLoginMiddleware(login(query), login())).toBe('redirected')
    expect(refreshUser).toHaveBeenCalledTimes(1)
    expect(nuxt.navigateTo).toHaveBeenCalledExactlyOnceWith(target)
  })

  test('a tab whose session the API no longer knows gets the form', async () => {
    mockAuth({ believed: true, valid: false })
    expect(await cwaLoginMiddleware(login({ redirect: '/members' }), login())).toBeUndefined()
    expect(nuxt.navigateTo).not.toHaveBeenCalled()
  })

  test('a visitor not seen signed in, as on a server the API cookie never reaches, gets the form with no request', async () => {
    const refreshUser = mockAuth({ believed: false, valid: true })
    expect(await cwaLoginMiddleware(login(), login())).toBeUndefined()
    expect(refreshUser).not.toHaveBeenCalled()
    expect(nuxt.navigateTo).not.toHaveBeenCalled()
  })
})
