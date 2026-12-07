import { defineNuxtRouteMiddleware, navigateTo, useNuxtApp } from 'nuxt/app'
import type { RouteLocationNormalized } from 'vue-router'
import { resolveRedirectTarget } from '#cwa/api/login-redirect'

export default defineNuxtRouteMiddleware(async (to: RouteLocationNormalized) => {
  const nuxtApp = useNuxtApp()
  const { $cwa } = nuxtApp

  if ($cwa.auth.signedIn.value) {
    await $cwa.auth.refreshUser()
  }

  if (!$cwa.auth.signedIn.value) {
    return
  }

  const target = resolveRedirectTarget(to.query.redirect)
  if (nuxtApp.isHydrating && nuxtApp.payload.serverRendered) {
    nuxtApp.hooks.hookOnce('app:suspense:resolve', () => {
      nuxtApp.runWithContext(() => navigateTo(target, { replace: true }))
    })
    return
  }
  return navigateTo(target)
})
