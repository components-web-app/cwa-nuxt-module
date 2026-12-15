// Nuxt plugin that creates the Cwa instance, provides it as $cwa and adds the global route middleware.
import type { ObjectPlugin } from '#app/nuxt'
import { addRouteMiddleware, defineNuxtPlugin, useRouter } from '#imports'
import CwaRouteMiddleware from '#cwa/middleware/route-middleware'
import { keepPageOnScreen } from '#cwa/middleware/navigation-end'
import Cwa from '#cwa/cwa'
// @ts-ignore
import { options, currentModulePackageInfo } from '#build/cwa-options'

export default defineNuxtPlugin({
  name: 'cwa-plugin',
  enforce: 'post',
  dependsOn: ['pinia'],
  setup(nuxtApp) {
    const router = useRouter()
    const cwa = new Cwa(router, options, currentModulePackageInfo)
    cwa.prerendered.value = !!nuxtApp.payload.prerenderedAt
    keepPageOnScreen(router, cwa)
    addRouteMiddleware('cwa-route-middleware', CwaRouteMiddleware, { global: true })
    return {
      provide: {
        cwa,
      },
    }
  },
  hooks: {},
} as ObjectPlugin<{ cwa: Cwa }>)
