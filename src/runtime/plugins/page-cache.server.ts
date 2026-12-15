// Decides the page cache headers for a server render once it has rendered.
import type { ObjectPlugin } from '#app/nuxt'
import { defineNuxtPlugin, useRequestEvent } from '#imports'
import type Cwa from '#cwa/cwa'
import { buildPageCacheHeaders, resolvePageCacheOptions } from '#cwa/api/site/http-cache'
// @ts-ignore
import { pageCache } from '#build/cwa-render-options'

export default defineNuxtPlugin({
  name: 'cwa-page-cache-plugin',
  enforce: 'post',
  setup(nuxtApp) {
    const event = useRequestEvent()
    if (!event) {
      return
    }

    event.context.cwaPageCache = {}

    const isErrorRender = !!nuxtApp.ssrContext?.error

    nuxtApp.hook('app:rendered', () => {
      if (isErrorRender) {
        event.context.cwaPageCache = { unstorable: true }
        return
      }

      const $cwa = nuxtApp.$cwa as Cwa
      if ($cwa.auth.signedIn.value) {
        event.context.cwaPageCache = { unstorable: true }
        return
      }

      event.context.cwaPageCache = buildPageCacheHeaders({
        ids: $cwa.resources.allIds,
        dataOf: id => $cwa.resources.getResource(id).value?.data,
        api: $cwa.apiHttpCacheState,
        options: resolvePageCacheOptions(pageCache),
      })
    })
  },
} as ObjectPlugin)
