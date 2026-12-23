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
interface HtmlParts { head: string[], bodyPrepend: string[], body: string[], bodyAppend: string[] }
const parts = (part: Partial<HtmlParts>): HtmlParts => ({ head: [], bodyPrepend: [], body: [], bodyAppend: [], ...part })
const page = parts({ head: ['<script>a()</script>'], body: ['<div id="__nuxt"><p>Page</p></div>'], bodyAppend: ['<script type="application/json" id="__NUXT_DATA__">[]</script><script type="module" src="/_nuxt/entry.js"></script>'] })
const documentOf = (html: HtmlParts) => `<!DOCTYPE html><html><head>${html.head.join('')}</head><body>${[...html.bodyPrepend, ...html.body, ...html.bodyAppend].join('')}</body></html>`

let server: http.Server | undefined

afterEach(() => {
  server?.closeAllConnections()
  server?.close()
  settings.options.csp = undefined
  settings.cdnURL = ''
})

async function cspOf(html: HtmlParts | string, contentType = 'text/html;charset=utf-8', routeRuleCsp?: string, header = 'content-security-policy', sent?: { body?: string }, later?: (html: HtmlParts) => void) {
  const plugin = (await import('./script-csp-plugin')).default
  const hooks = createHooks<Record<string, any>>()
  ;(plugin as unknown as (nitro: unknown) => void)({ hooks })
  const app = createApp()
  app.use(eventHandler(async (event) => {
    if (routeRuleCsp) {
      setResponseHeader(event, 'Content-Security-Policy', routeRuleCsp)
    }
    if (typeof html !== 'string') {
      await hooks.callHook('render:html', html, { event })
      later?.(html)
    }
    const response = { body: typeof html === 'string' ? html : documentOf(html), headers: { 'content-type': contentType } }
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

  test('allows the inline scripts the head and the start and end of the body add, wherever they sit', async () => {
    const html = parts({ head: ['<script>a()</script>'], bodyPrepend: ['<script>b()</script>'], body: ['<div id="__nuxt"></div>'], bodyAppend: ['<script>c()</script>'] })
    expect(await cspOf(html)).toEqual([`script-src 'self' ${hash('a()')} ${hash('b()')} ${hash('c()')}; object-src 'none'; base-uri 'self'`])
  })

  test('never allows an inline script in the rendered app, or teleported out of it to the start of the body', async () => {
    const html = parts({
      head: ['<script>a()</script>'],
      bodyPrepend: ['<script>b()</script>', '<!--teleport start anchor--><script>teleported()</script><!--teleport anchor-->'],
      body: ['<div id="__nuxt"><div><script>page()</script></div></div>', '<div id="teleports"><!--teleport start anchor--><script>moved()</script><!--teleport anchor--></div>'],
      bodyAppend: ['<script>c()</script>'],
    })
    expect(await cspOf(html)).toEqual([`script-src 'self' ${hash('a()')} ${hash('b()')} ${hash('c()')}; object-src 'none'; base-uri 'self'`])
  })

  test('allows a script another module adds to the end of the body after this plugin has seen the page', async () => {
    const html = parts({ head: ['<script>a()</script>'], body: ['<div id="__nuxt"></div>'] })
    expect(await cspOf(html, undefined, undefined, undefined, undefined, (later) => {
      later.bodyAppend.push('<script>added()</script>')
    })).toEqual([`script-src 'self' ${hash('a()')} ${hash('added()')}; object-src 'none'; base-uri 'self'`])
  })

  test('allows a script a module adds to the body after the rendered app and its teleports, as nuxt-site-config does on a client-only page', async () => {
    const html = parts({ head: ['<script>a()</script>'], body: ['<div id="__nuxt"><script>page()</script></div>', '<div id="teleports"><script>teleports()</script></div>', '<script>window.__NUXT_SITE_CONFIG__={}</script>'] })
    expect(await cspOf(html)).toEqual([`script-src 'self' ${hash('a()')} ${hash('window.__NUXT_SITE_CONFIG__={}')}; object-src 'none'; base-uri 'self'`])
  })

  test('never allows a script in what is teleported to the start of the body, whatever markers it holds', async () => {
    const html = parts({
      head: ['<script>a()</script>'],
      bodyPrepend: ['<script>b()</script>', '<!--teleport start anchor--><div><!--teleport anchor--><script>moved()</script></div><!--teleport anchor-->'],
      body: ['<div id="__nuxt"></div>', '<div id="teleports"></div>'],
    })
    expect(await cspOf(html)).toEqual([`script-src 'self' ${hash('a()')} ${hash('b()')}; object-src 'none'; base-uri 'self'`])
  })

  test('allows no inline script at all for a page the renderer never described', async () => {
    expect(await cspOf('<!DOCTYPE html><html><head><script>a()</script></head><body></body></html>')).toEqual([`script-src 'self'; object-src 'none'; base-uri 'self'`])
  })

  test('still allows @nuxt/image\'s error handler on an image in the rendered app', async () => {
    const html = { ...page, body: ['<div id="__nuxt"><img src="/a.png" onerror="this.setAttribute(&#39;data-error&#39;, 1)"></div>'] }
    expect(await cspOf(html)).toEqual([`script-src 'self' ${hash('a()')}; script-src-attr 'unsafe-hashes' ${hash('this.setAttribute(\'data-error\', 1)')}; object-src 'none'; base-uri 'self'`])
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
      expect(sent.body).toBe(documentOf(page))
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

    test('reports @nuxt/image\'s error handler allowance with the rest of the policy, never enforcing it', async () => {
      settings.options.csp = { scriptSrc: [], reportOnly: true }
      const withImage = { ...page, body: ['<div id="__nuxt"><img src="/a.png" onerror="this.setAttribute(&#39;data-error&#39;, 1)"></div>'] }
      const policy = `script-src 'self' ${hash('a()')}; script-src-attr 'unsafe-hashes' ${hash('this.setAttribute(\'data-error\', 1)')}; object-src 'none'; base-uri 'self'`
      expect(await cspOf(withImage, undefined, undefined, 'content-security-policy-report-only')).toEqual([policy])
      expect(await cspOf(withImage)).toBeUndefined()
    })

    test('leaves the frame-ancestors policy enforced', async () => {
      settings.options.csp = { scriptSrc: [], reportOnly: true }
      expect(await cspOf(page, undefined, 'frame-ancestors \'self\'')).toEqual(['frame-ancestors \'self\''])
    })
  })
})

describe('the parts of a page Nuxt and Vue build, which decide what the policy leaves out', () => {
  test('Vue starts what it teleports to body with the marker the policy drops it by', async () => {
    const { createSSRApp, h, Teleport } = await import('vue')
    const { renderToString } = await import('vue/server-renderer')
    const context: { teleports?: Record<string, string> } = {}
    await renderToString(createSSRApp({ render: () => h('div', [h(Teleport, { to: 'body' }, [h('script', 'teleported()')]), h('p', 'Page')]) }), context)
    expect(context.teleports?.body?.startsWith('<!--teleport start anchor-->')).toBe(true)
    expect(context.teleports?.body).toContain('teleported()')
  })

  test('Nuxt keeps the body teleports as their own part before the page and puts the rendered app and its teleports first in the body', async () => {
    const { createRequire } = await import('node:module')
    const { readFileSync } = await import('node:fs')
    const { dirname, join } = await import('node:path')
    const nuxt = dirname(createRequire(import.meta.url).resolve('nuxt/package.json'))
    const renderer = readFileSync(join(nuxt, 'dist/runtime/server/renderer/index.js'), 'utf8').replace(/\s+/g, ' ')
    expect(renderer).toContain('bodyPrepend: normalizeChunks([bodyTagsOpen, ssrContext.teleports?.body])')
    expect(renderer).toContain('body: [componentIslands ? replaceIslandTeleports(ssrContext, _rendered.html) : _rendered.html, renderAppTeleports(ssrContext)]')
  })
})
