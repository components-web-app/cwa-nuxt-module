// Lets into /_cwa pages only a signed-in user with the role the page needs.
import { defineNuxtRouteMiddleware, navigateTo, useNuxtApp } from 'nuxt/app'
import type { RouteLocationNormalized } from 'vue-router'
import { useProcess } from '#cwa/utils/process'
import { loginPath } from '#build/cwa-login-path'

export default defineNuxtRouteMiddleware(async (to: RouteLocationNormalized) => {
  const { $cwa } = useNuxtApp()

  await $cwa.auth.init()

  if ([(to.meta.cwaAdminRole as string | string[] | undefined) ?? 'ROLE_CMS_ADMIN'].flat().some(role => $cwa.auth.hasRole(role))) {
    return
  }

  if ($cwa.auth.signedIn.value) {
    return navigateTo('/')
  }

  if (useProcess().isServer) {
    return
  }

  return navigateTo({
    path: loginPath,
    query: { redirect: to.fullPath },
  })
})
