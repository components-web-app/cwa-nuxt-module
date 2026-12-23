// Nitro plugin that adds a script-src Content-Security-Policy to rendered HTML.
import { randomBytes } from 'node:crypto'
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

interface RenderHtml {
  head: string[]
  bodyPrepend: string[]
  body: string[]
  bodyAppend: string[]
}

const OWN_HTML = 'cwaScriptPolicyOwnHtml'
const TELEPORT_START = '<!--teleport start anchor-->'

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('render:html', (html: RenderHtml, { event }: { event: H3Event }) => {
    event.context[OWN_HTML] = html
  })
  nitroApp.hooks.hook('render:response', (response: RenderResponse, { event }: { event: H3Event }) => {
    if (typeof response.body !== 'string' || !response.headers?.['content-type']?.includes('text/html')) {
      return
    }
    const { app, cwa } = useRuntimeConfig(event)
    const sources = [...cdnOrigin(app.cdnURL), ...(cwa.csp?.scriptSrc ?? [])]
    const html: RenderHtml | undefined = event.context[OWN_HTML]
    const ownHtml = html ? [...html.head, ...html.bodyPrepend.filter(chunk => !chunk.startsWith(TELEPORT_START)), ...html.body.slice(2), ...html.bodyAppend].join('') : ''
    const nonce = cwa.csp?.edgeNonce === true ? randomBytes(16).toString('base64') : undefined
    appendResponseHeader(event, cwa.csp?.reportOnly === true ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy', scriptSrcPolicy(response.body, sources, nonce, ownHtml))
  })
})
