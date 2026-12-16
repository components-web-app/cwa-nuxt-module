// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import Mercure from '../mercure/mercure'
import ApiDocumentation from '../api-documentation'
import { ResourcesStore } from '../../storage/stores/resources/resources-store'
import { FetcherStore } from '../../storage/stores/fetcher/fetcher-store'
import { CwaResourceApiStatuses } from '../../storage/stores/resources/state'
import FetchStatusManager from './fetch-status-manager'
import Fetcher from './fetcher'
import { encodePathHeader } from './path-header'
import { mockedInstance } from '../../../../test/utils/mocked-instance'

vi.mock('../mercure/mercure')
vi.mock('../api-documentation')

function decodedByTheApi(header: string) {
  return new TextDecoder().decode(Uint8Array.from(header.replace(/%([0-9a-f]{2})/gi, (_match, hex) => String.fromCharCode(parseInt(hex, 16))), char => char.charCodeAt(0)))
}

function pathInIri(path: string) {
  return path.replace(/%(?=[0-9a-f]{2})/gi, '%25')
}

const storedPaths = ['/contact', '/café', '/łódź', '/🎉-party', '/50%-off', '/a%20b', '/café/50%-off', '/café', '/50%é', '/a%2é', '/日本/a%25b']

describe('the path header is ASCII, and the API decodes it once to the stored path (#572, api-components-bundle#635)', () => {
  test.each(storedPaths)('%s, from its route IRI and from a browser address', (path) => {
    for (const sent of [encodePathHeader(pathInIri(path)), encodePathHeader(encodeURI(path))]) {
      expect(sent).toMatch(/^[\x20-\x7E]+$/)
      expect(decodedByTheApi(sent!)).toBe(path)
    }
  })

  test.each(['/contact', '/caf%C3%A9', '/caf%c3%a9', '/50%-off', '/a%2520b', '/page_data/articles/1', '/a+b&c=d'])('%s is sent as it is, so its cache key does not change', (path) => {
    expect(encodePathHeader(path)).toBe(path)
  })

  test('non-ASCII characters are UTF-8 in uppercase hex, as the API\'s cache warmer sends them', () => {
    expect(encodePathHeader('/łódź-é')).toBe('/%C5%82%C3%B3d%C5%BA-%C3%A9')
  })

  test('no path stays no path', () => {
    expect(encodePathHeader(undefined)).toBeUndefined()
  })
})

describe.each([
  { from: 'a link in the browser', routePath: '/łódź' },
  { from: 'the address, as the server renders it', routePath: '/%C5%82%C3%B3d%C5%BA' },
])('loading /łódź from $from', ({ routePath }) => {
  const position = '/_/component_positions/body'
  const group = '/_/component_groups/primary'
  const routeIri = '/_/routes//łódź'
  const header = '/%C5%82%C3%B3d%C5%BA'
  let send: ReturnType<typeof vi.fn>
  let fetcher: Fetcher
  let store: ReturnType<ResourcesStore['useStore']>

  beforeEach(() => {
    setActivePinia(createPinia())
    const resourcesStore = new ResourcesStore('cwa')
    const fetcherStore = new FetcherStore('cwa')
    store = resourcesStore.useStore()
    send = vi.fn(async (url: string, { headers }: { headers: Record<string, string> }) => {
      void new Headers(headers)
      if (url.startsWith('/_/resource_manifest/')) {
        return { _data: { resource_iris: [{ iri: routeIri, children: [{ iri: group, children: [{ iri: position, children: [] }] }] }] }, headers: new Headers() }
      }
      return { _data: { '@id': decodeURI(url), '@type': 'Any', '_metadata': { persisted: true } }, headers: new Headers() }
    })
    const manager = new FetchStatusManager(fetcherStore, mockedInstance(Mercure), mockedInstance(ApiDocumentation), resourcesStore, undefined, { runWithContext: vi.fn() } as never)
    fetcher = new Fetcher({ fetch: { raw: send } } as never, manager, { currentRoute: { value: { path: routePath, query: {} } } } as never, resourcesStore)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const sentFor = (url: string) => send.mock.calls.filter(([sent]) => sent === url).map(([, { headers }]) => headers.path)

  test('the route, manifest and position are requested with the same encoded path, and the position keeps it for later comparison', async () => {
    await fetcher.fetchRoute({ path: routePath, params: {}, matched: [{}], meta: { cwa: { fetch: true } } } as never)

    expect(sentFor(`/_/routes/${routePath}`)[0]).toBe(header)
    expect(sentFor(`/_/resource_manifest/${routePath}`)).toEqual([header])
    expect(sentFor(position)).toEqual([header])
    expect(store.current.byId[position]!.apiState).toMatchObject({ status: CwaResourceApiStatuses.SUCCESS, headers: { path: header } })
  })

  test('a Mercure re-fetch of the position sends it too', async () => {
    await fetcher.fetchRoute({ path: routePath, params: {}, matched: [{}], meta: { cwa: { fetch: true } } } as never)
    send.mockClear()

    await fetcher.fetchResource({ path: position, noSave: true, shallowFetch: true })

    expect(sentFor(position)).toEqual([header])
  })
})
