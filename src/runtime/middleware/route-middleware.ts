// Global route middleware that fetches the CWA page for a route and follows route redirects.
import { v4 as uuidv4 } from 'uuid'
import { consola as logger } from 'consola'
import type { RouteLocationNormalized } from 'vue-router'
import { isCwaRoute } from '../resources/cwa-route'
import type { CwaResource } from '../resources/resource-utils'
import {
  abortNavigation,
  defineNuxtRouteMiddleware,
  navigateTo,
  useNuxtApp,
  useRequestEvent,
} from 'nuxt/app'
import { useProcess } from '#cwa/utils/process'

let middlewareToken = ''

export default defineNuxtRouteMiddleware(async (to: RouteLocationNormalized, from: RouteLocationNormalized) => {
  const { isClient } = useProcess()
  middlewareToken = uuidv4()
  const nuxtApp = useNuxtApp()

  const adminRouteGuard = nuxtApp.$cwa.adminNavigationGuardFn(to, from)
  if (adminRouteGuard === false) {
    return abortNavigation()
  }

  const discardAddingSuccess = await nuxtApp.$cwa.resourcesManager.confirmDiscardAddingResource()
  if (!discardAddingSuccess) {
    return abortNavigation()
  }

  if (adminRouteGuard !== true) {
    return navigateTo(adminRouteGuard)
  }

  if (isClient) {
    await nuxtApp.$cwa.initClientSide()
  }

  if (!isCwaRoute(to) && !to.meta.cwa?.layout) {
    return
  }

  const waitForMiddleware = () => {
    return new Promise((resolve) => {
      const checkInterval = setInterval(() => {
        if (nuxtApp._processingMiddleware === undefined) {
          resolve(true)
          clearInterval(checkInterval)
        }
      }, 10)
    })
  }

  const handleRouteRedirect = async (resource: CwaResource | undefined) => {
    if (resource?.redirectPath && nuxtApp.$cwa.followsRedirect(resource)) {
      if (isClient && nuxtApp._processingMiddleware) {
        await waitForMiddleware()
      }
      logger.info(`Handling route redirect to: '${resource.redirectPath}'`)
      if (!isClient) {
        const baseURL = nuxtApp.$config.app.baseURL.replace(/\/+$/, '')
        return navigateTo(`${baseURL}${resource.redirectPath}`, { redirectCode: 308, external: true })
      }
      const redirectPath = nuxtApp.$cwa.navigationDisabled
        ? `${resource.redirectPath}${resource.redirectPath.includes('?') ? '&' : '?'}cwa_force=true`
        : resource.redirectPath
      return navigateTo(redirectPath, { redirectCode: 308 })
    }
  }

  // todo: pending https://github.com/nuxt/framework/issues/9705
  if (!isClient) {
    nuxtApp.$cwa.siteConfig.loadRenderConfig(useRequestEvent()?.context).catch((error: unknown) => {
      logger.error('Could not load the site configuration', error)
    })
    const resource = await nuxtApp.$cwa.fetchRoute(to)
    return handleRouteRedirect(resource)
  }

  const isFirstClientSideRun = nuxtApp.isHydrating && nuxtApp.payload.serverRendered

  if (
    isFirstClientSideRun
    && from.fullPath === to.fullPath
  ) {
    return
  }

  if (from?.meta.cwa?.admin) {
    nuxtApp.$cwa.admin.allowVisit(to.path)
  }

  const startedMiddlewareToken = middlewareToken

  nuxtApp.$cwa.fetchRoute(to)
    .then(async (resource: CwaResource | undefined) => {
      if (startedMiddlewareToken !== middlewareToken && resource?.redirectPath) {
        return
      }
      const response = await handleRouteRedirect(resource)
      if (response) {
        logger.info('Redirect handler failed', response)
      }
    })
})
