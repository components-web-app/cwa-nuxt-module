// @vitest-environment node
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { createHash } from 'node:crypto'
import { createApp, eventHandler, setResponseHeader, toNodeListener } from 'h3'
import { createHooks } from 'hookable'
import { afterEach, describe, expect, test, vi } from 'vitest'

const settings = vi.hoisted(() => ({ options: {} as { csp?: { scriptSrc?: string[], edgeNonce?: boolean, reportOnly?: boolean } }, cdnURL: '' }))

vi.mock('nitropack/runtime', () => ({
  defineNitroPlugin: (setup: unknown) => setup,
  useRuntimeConfig: () => ({ app: { cdnURL: settings.cdnURL }, cwa: settings.options }),
}))

const hash = (source: string) => `'sha256-${createHash('sha256').update(source, 'utf8').digest('base64')}'`
const page = '<!DOCTYPE html><html><head><script>a()</script></head><body><script type="application/json" id="__NUXT_DATA__">[]</script><script type="module" src="/_nuxt/entry.js"></script></body></html>'

let server: http.Server | undefined

afterEach(() => {
  server?.closeAllConnections()
  server?.close()
  settings.options.csp = undefined
  settings.cdnURL = ''
})

async function cspOf(body: string, contentType = 'text/html;charset=utf-8', routeRuleCsp?: string, header = 'content-security-policy', sent?: { body?: string }) {
  const plugin = (await import('./script-csp-plugin')).default
  const hooks = createHooks<Record<string, any>>()
  ;(plugin as unknown as (nitro: unknown) => void)({ hooks })
  const app = createApp()
  app.use(eventHandler(async (event) => {
    if (routeRuleCsp) {
      setResponseHeader(event, 'Content-Security-Policy', routeRuleCsp)
    }
    const response = { body, headers: { 'content-type': contentType } }
    await hooks.callHook('render:response', response, { event })
    setResponseHeader(event, 'Content-Type', contentType)
    if (sent) {
      sent.body = response.body
    }
    return response.body
  }))
  server = http.createServer(toNodeListener(app))
  await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve))
  return await new Promise<string[] | undefined>((resolve, reject) => {
    http.get({ port: (server!.address() as AddressInfo).port, path: '/' }, (response) => {
      response.resume()
      resolve(response.headersDistinct[header])
    }).on('error', reject)
  })
}

describe('the script policy sent with each rendered page', () => {
  test('allows the site and the page\'s own inline scripts', async () => {
    expect(await cspOf(page)).toEqual([`script-src 'self' ${hash('a()')}; object-src 'none'; base-uri 'self'`])
  })

  test('is a header of its own beside the frame-ancestors policy, which stays as it was', async () => {
    expect(await cspOf(page, undefined, 'frame-ancestors \'self\'')).toEqual(['frame-ancestors \'self\'', `script-src 'self' ${hash('a()')}; object-src 'none'; base-uri 'self'`])
  })

  test('adds the sources the site lists in cwa.csp.scriptSrc', async () => {
    settings.options.csp = { scriptSrc: ['https://analytics.example'] }
    expect(await cspOf(page)).toEqual([`script-src 'self' https://analytics.example ${hash('a()')}; object-src 'none'; base-uri 'self'`])
  })

  test('allows the origin of a CDN the built assets are served from', async () => {
    settings.cdnURL = 'https://cdn.example/site/'
    expect(await cspOf(page)).toEqual([`script-src 'self' https://cdn.example ${hash('a()')}; object-src 'none'; base-uri 'self'`])
  })

  test('allows the host of a protocol-relative CDN URL, on the page\'s own scheme', async () => {
    settings.cdnURL = '//cdn.example/site/'
    expect(await cspOf(page)).toEqual([`script-src 'self' cdn.example ${hash('a()')}; object-src 'none'; base-uri 'self'`])
  })

  test('adds nothing for a CDN URL on the site itself', async () => {
    settings.cdnURL = '/assets/'
    expect(await cspOf(page)).toEqual([`script-src 'self' ${hash('a()')}; object-src 'none'; base-uri 'self'`])
  })

  test.each(['application/json;charset=utf-8', 'text/plain'])('is not sent with a %s response from the renderer', async (contentType) => {
    expect(await cspOf('{"a":"<script>a()</script>"}', contentType)).toBeUndefined()
  })

  describe('with edgeNonce', () => {
    const nonceOf = (policy: string | undefined) => policy?.match(/'nonce-([^']+)'/)?.[1]

    test('adds a nonce of 128 random bits after the hashes, fresh for every render', async () => {
      settings.options.csp = { scriptSrc: [], edgeNonce: true }
      const [first] = (await cspOf(page))!
      const [second] = (await cspOf(page))!
      expect(first).toMatch(new RegExp(`^script-src 'self' ${hash('a()').replace(/[+/]/g, '\\$&')} 'nonce-[A-Za-z0-9+/]{22}==';`))
      expect(nonceOf(first)).not.toBe(nonceOf(second))
    })

    test('never puts the nonce in the page itself', async () => {
      settings.options.csp = { scriptSrc: [], edgeNonce: true }
      const sent: { body?: string } = {}
      const [policy] = (await cspOf(page, undefined, undefined, undefined, sent))!
      expect(sent.body).toBe(page)
      expect(sent.body).not.toContain(nonceOf(policy)!)
    })

    test('adds none when it is off', async () => {
      settings.options.csp = { scriptSrc: [], edgeNonce: false }
      expect(await cspOf(page)).toEqual([`script-src 'self' ${hash('a()')}; object-src 'none'; base-uri 'self'`])
    })
  })

  describe('with reportOnly', () => {
    test('sends the same policy to be reported, never enforced', async () => {
      settings.options.csp = { scriptSrc: [], reportOnly: true }
      expect(await cspOf(page, undefined, undefined, 'content-security-policy-report-only')).toEqual([`script-src 'self' ${hash('a()')}; object-src 'none'; base-uri 'self'`])
      expect(await cspOf(page)).toBeUndefined()
    })

    test('leaves the frame-ancestors policy enforced', async () => {
      settings.options.csp = { scriptSrc: [], reportOnly: true }
      expect(await cspOf(page, undefined, 'frame-ancestors \'self\'')).toEqual(['frame-ancestors \'self\''])
    })
  })
})
