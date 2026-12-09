// @vitest-environment node
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { createApp, eventHandler, setResponseHeader, toNodeListener } from 'h3'
import { createHooks } from 'hookable'
import { afterEach, describe, expect, test, vi } from 'vitest'
import plugin from './assistant-connect-plugin'

vi.mock('nitropack/runtime', () => ({ defineNitroPlugin: (setup: unknown) => setup }))

let server: http.Server | undefined

afterEach(() => {
  server?.closeAllConnections()
  server?.close()
})

async function headersOf(path: string, appHeaders: Record<string, string> = {}) {
  const hooks = createHooks<Record<string, any>>()
  ;(plugin as unknown as (nitro: unknown) => void)({ hooks })
  hooks.hook('beforeResponse', (event) => {
    for (const name in appHeaders) {
      setResponseHeader(event, name, appHeaders[name]!)
    }
  })
  const app = createApp({
    onRequest: event => hooks.callHook('request', event),
    onBeforeResponse: (event, response) => hooks.callHook('beforeResponse', event, response),
  })
  app.use(eventHandler(() => '<html></html>'))
  server = http.createServer(toNodeListener(app))
  await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve))
  return await new Promise<{ csp?: string[], cache?: string, referrer?: string, key?: string | string[] }>((resolve, reject) => {
    http.get({ port: (server!.address() as AddressInfo).port, path }, (response) => {
      response.resume()
      resolve({ csp: response.headersDistinct['content-security-policy'], cache: response.headers['cache-control'], referrer: response.headers['referrer-policy'], key: response.headers['surrogate-key'] })
    }).on('error', reject)
  })
}

const guarded = { cache: 'private, no-store', referrer: 'no-referrer', key: undefined }

describe('the headers of the page where an assistant is allowed', () => {
  test.each(['/_cwa/connect', '/_cwa/connect?request=1', '/_cwa/connect/', '/_CWA/Connect', '/_cwa/conn%65ct', '/base/_cwa/connect'])('%s cannot be framed, stored or named to another site', async (path) => {
    expect(await headersOf(path)).toEqual({ ...guarded, csp: ['frame-ancestors \'none\''] })
  })

  test('an app\'s own policy stays as it is beside ours, and its looser headers do not win, even when its plugin runs after ours', async () => {
    const policy = 'default-src \'self\'; frame-ancestors *'
    expect(await headersOf('/_cwa/connect', { 'Content-Security-Policy': policy, 'Cache-Control': 'public, s-maxage=60', 'Referrer-Policy': 'unsafe-url', 'Surrogate-Key': 'cwa-html' }))
      .toEqual({ ...guarded, csp: [policy, 'frame-ancestors \'none\''] })
  })

  test.each(['/', '/_cwa', '/_cwa/connected', '/connect', '/page?x=/_cwa/connect'])('%s is left alone', async (path) => {
    expect(await headersOf(path)).toEqual({ csp: undefined, cache: undefined, referrer: undefined, key: undefined })
  })
})
