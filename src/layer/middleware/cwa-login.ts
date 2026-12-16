// Sends someone already signed in away from the login page.
import { defineNuxtRouteMiddleware, navigateTo, useNuxtApp } from 'nuxt/app'
import type { RouteLocationNormalized } from 'vue-router'
import { resolveRedirectTarget } from '#cwa/api/auth/login-redirect'
import { useProcess } from '#cwa/utils/process'

export default defineNuxtRouteMiddleware(async (to: RouteLocationNormalized) => {
  const nuxtApp = useNuxtApp()
  const { $cwa } = nuxtApp
  const { isServer } = useProcess()
  const isFirstLoad = !isServer && !!nuxtApp.isHydrating
  const target = resolveRedirectTarget(to.query.redirect)

  if (!isFirstLoad && $cwa.auth.signedIn.value) {
    await $cwa.auth.refreshUser({ hold: false })
  }

  if ($cwa.auth.user && !(isFirstLoad && nuxtApp.payload.serverRendered)) {
    return navigateTo(target)
  }

  if (isServer) {
    return
  }

  const { $router } = nuxtApp
  const sendOnOnceKnown = async () => {
    await $cwa.auth.init()
    if ($cwa.auth.signedIn.value && $router.currentRoute.value.path === to.path) {
      await nuxtApp.runWithContext(() => navigateTo(target, { replace: true }))
    }
  }
  if (isFirstLoad) {
    nuxtApp.hooks.hookOnce('app:suspense:resolve', () => {
      sendOnOnceKnown()
    })
    return
  }
  const stop = $router.afterEach(() => {
    stop()
    sendOnOnceKnown()
  })
})
