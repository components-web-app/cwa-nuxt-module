import { defineNuxtRouteMiddleware, navigateTo, useNuxtApp } from 'nuxt/app'
import type { RouteLocationNormalized } from 'vue-router'
import { resolveRedirectTarget } from '#cwa/api/login-redirect'

export default defineNuxtRouteMiddleware(async (to: RouteLocationNormalized) => {
  const { $cwa } = useNuxtApp()

  if ($cwa.auth.signedIn.value) {
    await $cwa.auth.refreshUser()
  }

  if ($cwa.auth.signedIn.value) {
    return navigateTo(resolveRedirectTarget(to.query.redirect))
  }
})
