import type { H3Event } from 'h3'
import { appendResponseHeader } from 'h3'
import { defineNitroPlugin, useRuntimeConfig } from 'nitropack/runtime'
import { scriptSrcPolicy } from './script-csp'

interface RenderResponse {
  body?: unknown
  headers?: Record<string, string | undefined>
}

function cdnOrigin(cdnURL: string | undefined): string[] {
  if (cdnURL?.startsWith('//') && URL.canParse(`https:${cdnURL}`)) {
    return [new URL(`https:${cdnURL}`).host]
  }
  if (!cdnURL || !URL.canParse(cdnURL)) {
    return []
  }
  return [new URL(cdnURL).origin]
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('render:response', (response: RenderResponse, { event }: { event: H3Event }) => {
    if (typeof response.body !== 'string' || !response.headers?.['content-type']?.includes('text/html')) {
      return
    }
    const { app, cwa } = useRuntimeConfig(event)
    const sources = [...cdnOrigin(app.cdnURL), ...(cwa.csp?.scriptSrc ?? [])]
    appendResponseHeader(event, 'Content-Security-Policy', scriptSrcPolicy(response.body, sources))
  })
})
