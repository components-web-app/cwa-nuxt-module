// @vitest-environment node

import http from 'node:http'
import net from 'node:net'
import type { AddressInfo } from 'node:net'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const mockSetResponseHeader = vi.fn()
const mockRemoveResponseHeader = vi.fn()

vi.mock('h3', () => ({
  setResponseHeader: (...args: any[]) => mockSetResponseHeader(...args),
  removeResponseHeader: (...args: any[]) => mockRemoveResponseHeader(...args),
}))

const mockGetRouteRules = vi.fn((_event: unknown): Record<string, unknown> => ({}))

vi.mock('nitropack/runtime', () => ({
  defineNitroPlugin: (fn: any) => fn,
  getRouteRules: (event: unknown) => mockGetRouteRules(event),
}))

const importPlugin = async () => (await import('./page-cache-plugin')).default

async function captureBeforeResponse() {
  const plugin = await importPlugin()
  let hook: ((event: any, response?: any) => void) | undefined
  plugin({
    hooks: {
      hook: (name: string, fn: (event: any, response?: any) => void) => {
        if (name === 'beforeResponse') {
          hook = fn
        }
      },
    },
  } as never)
  return hook!
}

const createEvent = (statusCode: number, cwaPageCache?: unknown) => ({
  node: { res: { statusCode } },
  context: (cwaPageCache === undefined ? {} : { cwaPageCache }) as Record<string, unknown>,
})

describe('cwa page cache nitro plugin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetRouteRules.mockReturnValue({})
  })

  test('sends private, no-store and no Surrogate-Key for a page whose route rule turns the page cache off, such as an extension\'s basket', async () => {
    const beforeResponse = await captureBeforeResponse()
    const event = createEvent(200, {
      surrogateKey: 'cwa-html, /_api/_/routes//basket',
      cacheControl: 'public, max-age=0, s-maxage=300',
    })
    mockGetRouteRules.mockReturnValue({ cwa: { pageCache: false } })

    beforeResponse(event)

    expect(mockGetRouteRules).toHaveBeenCalledWith(event)
    expect(mockRemoveResponseHeader).toHaveBeenCalledWith(event, 'Surrogate-Key')
    expect(mockSetResponseHeader).toHaveBeenCalledTimes(1)
    expect(mockSetResponseHeader).toHaveBeenCalledWith(event, 'Cache-Control', 'private, no-store')
  })

  test('caches a page whose route rule leaves the page cache on', async () => {
    const beforeResponse = await captureBeforeResponse()
    const event = createEvent(200, {
      surrogateKey: 'cwa-html, /_api/_/routes//account',
      cacheControl: 'public, max-age=0, s-maxage=300',
    })
    mockGetRouteRules.mockReturnValue({ cwa: { pageCache: true } })

    beforeResponse(event)

    expect(mockSetResponseHeader).toHaveBeenCalledWith(event, 'Cache-Control', 'public, max-age=0, s-maxage=300')
  })

  test('emits both headers on a 200', async () => {
    const beforeResponse = await captureBeforeResponse()
    const event = createEvent(200, {
      surrogateKey: '/_api/_/routes//, /_api/component/titles/abc',
      cacheControl: 'public, max-age=0, s-maxage=300',
    })

    beforeResponse(event)

    expect(mockSetResponseHeader).toHaveBeenCalledWith(event, 'Surrogate-Key', '/_api/_/routes//, /_api/component/titles/abc')
    expect(mockSetResponseHeader).toHaveBeenCalledWith(event, 'Cache-Control', 'public, max-age=0, s-maxage=300')
  })

  test('an accented route\'s tag reaches the cache as the UTF-8 bytes the API purges it by, and the page is unchanged (#572)', async () => {
    const beforeResponse = await captureBeforeResponse()
    const surrogateKey = 'cwa-html, /_api/_/routes//łódź, /_api/_/routes//café'
    const html = '<p>Łódź café</p>'
    mockSetResponseHeader.mockImplementation((event: any, name: string, value: string) => event.node.res.setHeader(name, value))
    const server = http.createServer((_req, res) => {
      const response = { body: html as string | Uint8Array }
      beforeResponse({ node: { res }, context: { cwaPageCache: { surrogateKey, cacheControl: 'public, max-age=0, s-maxage=300' } } }, response)
      res.end(response.body)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const raw = await new Promise<string>((resolve, reject) => {
      const chunks: Uint8Array[] = []
      const socket = net.connect((server.address() as AddressInfo).port, '127.0.0.1', () => socket.write('GET / HTTP/1.1\r\nHost: test\r\nConnection: close\r\n\r\n'))
      socket.on('data', chunk => chunks.push(chunk as Uint8Array))
      socket.on('error', reject)
      socket.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    }).finally(() => {
      server.close()
      mockSetResponseHeader.mockReset()
    })

    expect(raw).toContain(`Surrogate-Key: ${surrogateKey}\r\n`)
    expect(raw).toContain('Cache-Control: public, max-age=0, s-maxage=300\r\n')
    expect(raw).toContain(html)
  })

  test('a page with only ASCII tags keeps its body as it is', async () => {
    const beforeResponse = await captureBeforeResponse()
    const response = { body: '<p>Café</p>' }

    beforeResponse(createEvent(200, { surrogateKey: 'cwa-html', cacheControl: 'public, max-age=0, s-maxage=300' }), response)

    expect(response.body).toBe('<p>Café</p>')
  })

  test('sends private, no-store when the site config could not be fetched, so a render with the fallback site name is never stored', async () => {
    const beforeResponse = await captureBeforeResponse()
    const event = createEvent(200, { surrogateKey: 'cwa-html', cacheControl: 'public, max-age=0, s-maxage=300' })
    event.context.cwaSiteConfigUnavailable = true

    beforeResponse(event)

    expect(mockSetResponseHeader).toHaveBeenCalledWith(event, 'Cache-Control', 'private, no-store')
    expect(mockSetResponseHeader).not.toHaveBeenCalledWith(event, 'Surrogate-Key', expect.anything())
  })

  test('sends private, no-store and no Surrogate-Key when the render resolved to a redirect, so Souin never coalesces concurrent visitors onto one response', async () => {
    const beforeResponse = await captureBeforeResponse()
    const event = createEvent(308, {
      surrogateKey: '/_api/_/routes//',
      cacheControl: 'public, max-age=0, s-maxage=300',
    })

    beforeResponse(event)

    expect(mockRemoveResponseHeader).toHaveBeenCalledWith(event, 'Surrogate-Key')
    expect(mockSetResponseHeader).toHaveBeenCalledWith(event, 'Cache-Control', 'private, no-store')
    expect(mockSetResponseHeader).toHaveBeenCalledTimes(1)
  })

  test('sends private, no-store and no Surrogate-Key when a failed primary fetch left the render cacheable', async () => {
    const beforeResponse = await captureBeforeResponse()
    const event = createEvent(404, {
      surrogateKey: '/_api/_/routes//missing',
      cacheControl: 'public, max-age=0, s-maxage=300',
    })

    beforeResponse(event)

    expect(mockRemoveResponseHeader).toHaveBeenCalledWith(event, 'Surrogate-Key')
    expect(mockSetResponseHeader).toHaveBeenCalledWith(event, 'Cache-Control', 'private, no-store')
    expect(mockSetResponseHeader).toHaveBeenCalledTimes(1)
  })

  test('forces private, no-store when the render was personalised', async () => {
    const beforeResponse = await captureBeforeResponse()
    const event = createEvent(200, { unstorable: true })

    beforeResponse(event)

    expect(mockSetResponseHeader).toHaveBeenCalledWith(event, 'Cache-Control', 'private, no-store')
    expect(mockSetResponseHeader).toHaveBeenCalledTimes(1)
  })

  test('leaves a 200 alone when CWA rendered no resources', async () => {
    const beforeResponse = await captureBeforeResponse()

    beforeResponse(createEvent(200, {}))

    expect(mockSetResponseHeader).not.toHaveBeenCalled()
    expect(mockRemoveResponseHeader).not.toHaveBeenCalled()
  })

  test('ignores requests that ran no CWA render', async () => {
    const beforeResponse = await captureBeforeResponse()

    beforeResponse(createEvent(404))
    beforeResponse(createEvent(200))

    expect(mockSetResponseHeader).not.toHaveBeenCalled()
    expect(mockRemoveResponseHeader).not.toHaveBeenCalled()
  })
})
