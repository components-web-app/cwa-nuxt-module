// Sends a visitor who is not signed in to the login page.
import { defineNuxtRouteMiddleware, navigateTo, useNuxtApp } from 'nuxt/app'
import type { RouteLocationNormalized } from 'vue-router'
import { useProcess } from '#cwa/utils/process'
import { loginPath } from '#build/cwa-login-path'

export default defineNuxtRouteMiddleware(async (to: RouteLocationNormalized) => {
  const { $cwa } = useNuxtApp()

  await $cwa.auth.init()

  if ($cwa.auth.signedIn.value) {
    return
  }

  if (useProcess().isServer) {
    return
  }

  return navigateTo({
    path: loginPath,
    query: { redirect: to.fullPath },
  })
})
