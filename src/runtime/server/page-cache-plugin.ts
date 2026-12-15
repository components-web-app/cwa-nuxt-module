// Nitro plugin that sends the page cache decision as Surrogate-Key and Cache-Control headers.
import type { H3Event } from 'h3'
import { removeResponseHeader, setResponseHeader } from 'h3'
import { defineNitroPlugin, getRouteRules } from 'nitropack/runtime'

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('beforeResponse', (event: H3Event, response) => {
    const decision = event.context.cwaPageCache
    if (!decision) {
      return
    }

    if (event.node.res.statusCode !== 200 || (getRouteRules(event) as { cwa?: { pageCache?: boolean } }).cwa?.pageCache === false) {
      removeResponseHeader(event, 'Surrogate-Key')
      setResponseHeader(event, 'Cache-Control', 'private, no-store')
      return
    }

    if (decision.unstorable || event.context.cwaSiteConfigUnavailable) {
      setResponseHeader(event, 'Cache-Control', 'private, no-store')
      return
    }

    if (!decision.surrogateKey || !decision.cacheControl) {
      return
    }

    const surrogateKey = Buffer.from(decision.surrogateKey).toString('latin1')
    if (surrogateKey !== decision.surrogateKey && typeof response.body === 'string') {
      response.body = Buffer.from(response.body)
    }
    setResponseHeader(event, 'Surrogate-Key', surrogateKey)
    setResponseHeader(event, 'Cache-Control', decision.cacheControl)
  })
})
