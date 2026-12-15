// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { RouteLocationNormalizedLoaded, RouteLocationRaw, Router } from 'vue-router'
import { keepPageOnScreen } from './navigation-end'
import { isCwaRoute } from '#cwa/resources/cwa-route'
import { primaryFetchIri } from '#cwa/resources/primary-fetch-iri'

const component = { template: '<div />' }

describe('the CWA page on screen when a navigation ends', () => {
  let router: Router
  let loginAnswer: () => RouteLocationRaw | boolean | Promise<RouteLocationRaw | boolean>
  const $cwa = {
    primaryFetchPath: undefined as string | undefined,
    clearPrimaryFetch: vi.fn(() => {
      $cwa.primaryFetchPath = undefined
    }),
    fetchRoute: vi.fn(async (route: RouteLocationNormalizedLoaded) => {
      $cwa.primaryFetchPath = isCwaRoute(route) ? primaryFetchIri(route) : `/_/layouts/${route.meta.cwa?.layout}`
      return undefined
    }),
  }

  beforeEach(async () => {
    $cwa.primaryFetchPath = undefined
    loginAnswer = () => '/'
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component, meta: { cwa: { fetch: true } } },
        { path: '/cheeses', component, meta: { cwa: { fetch: true } } },
        { path: '/login', component, beforeEnter: () => loginAnswer() },
        { path: '/login-in-layout', component, meta: { cwa: { layout: 'main' } }, beforeEnter: () => loginAnswer() },
        { path: '/own-page', component },
      ],
    })
    router.beforeEach((to) => {
      if (isCwaRoute(to) || to.meta.cwa?.layout) {
        $cwa.fetchRoute(to)
      }
    })
    keepPageOnScreen(router, $cwa)
    await router.push('/')
    vi.clearAllMocks()
  })

  test('a login page that sends someone signed in back to the page they are on leaves that page showing', async () => {
    await router.push('/login')

    expect(router.currentRoute.value.path).toBe('/')
    expect($cwa.clearPrimaryFetch).not.toHaveBeenCalled()
    expect($cwa.fetchRoute).not.toHaveBeenCalled()
    expect($cwa.primaryFetchPath).toBe('/_/routes//')
  })

  test('a login page that refuses the navigation leaves the page showing', async () => {
    loginAnswer = () => false
    await router.push('/login')

    expect($cwa.primaryFetchPath).toBe('/_/routes//')
  })

  test.each([['sends them back', '/'], ['refuses', false]])('a login page in a CWA layout, whose layout was already asked for when it %s, has the page on screen loaded again', async (_, answer) => {
    loginAnswer = () => answer
    await router.push('/login-in-layout')

    expect($cwa.fetchRoute).toHaveBeenCalledTimes(2)
    expect($cwa.primaryFetchPath).toBe('/_/routes//')
  })

  test('a login page that sends them to another CWA page does not clear that page', async () => {
    loginAnswer = () => '/cheeses'
    await router.push('/login')

    expect($cwa.clearPrimaryFetch).not.toHaveBeenCalled()
    expect($cwa.primaryFetchPath).toBe('/_/routes//cheeses')
  })

  test('arriving at a page outside CWA clears the page left behind, unless it names its layout', async () => {
    loginAnswer = () => true
    await router.push('/login-in-layout')
    expect($cwa.clearPrimaryFetch).not.toHaveBeenCalled()

    await router.push('/own-page')
    expect($cwa.clearPrimaryFetch).toHaveBeenCalledOnce()
  })

  test('a navigation cancelled by a newer one leaves the newer one\'s page alone', async () => {
    let answer = (_: boolean) => {}
    loginAnswer = () => new Promise<boolean>((resolve) => {
      answer = resolve
    })
    const first = router.push('/login')
    await vi.waitFor(() => expect(answer.name).not.toBe('answer'))
    const second = router.push('/cheeses')
    answer(true)
    await Promise.all([first, second])

    expect($cwa.clearPrimaryFetch).not.toHaveBeenCalled()
    expect($cwa.fetchRoute).toHaveBeenCalledOnce()
    expect($cwa.primaryFetchPath).toBe('/_/routes//cheeses')
  })

  test('a link to the page on screen fetches nothing', async () => {
    await router.push('/')

    expect($cwa.fetchRoute).not.toHaveBeenCalled()
  })
})
