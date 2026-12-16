// Nitro plugin that sets the assistant connect page's framing, caching and referrer headers.
import type { H3Event } from 'h3'
import { appendResponseHeader, removeResponseHeader, setResponseHeader } from 'h3'
import { defineNitroPlugin } from 'nitropack/runtime'

const CONNECT_PATH = /\/_cwa\/connect\/*$/i

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hookOnce('request', () => {
    nitroApp.hooks.hook('beforeResponse', (event: H3Event) => {
      if (!CONNECT_PATH.test(event.path.split('?')[0]!)) {
        return
      }
      appendResponseHeader(event, 'Content-Security-Policy', 'frame-ancestors \'none\'')
      setResponseHeader(event, 'Cache-Control', 'private, no-store')
      setResponseHeader(event, 'Referrer-Policy', 'no-referrer')
      removeResponseHeader(event, 'Surrogate-Key')
    })
  })
})
