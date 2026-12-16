// @vitest-environment happy-dom

import { mockedInstance } from '../utils/mocked-instance'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import Mercure from '#cwa/api/mercure/mercure'
import ApiDocumentation from '#cwa/api/api-documentation'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { FetcherStore } from '#cwa/storage/stores/fetcher/fetcher-store'
import { Resources } from '#cwa/resources/resources'
import FetchStatusManager from '#cwa/api/fetcher/fetch-status-manager'
import Fetcher from '#cwa/api/fetcher/fetcher'

vi.mock('#cwa/api/mercure/mercure')
vi.mock('#cwa/api/api-documentation')

const positionIri = '/_/component_positions/body'
const groupIri = '/_/component_groups/primary'
const pageIri = '/_/pages/template'
const componentOf = (article: string) => `/component/html_contents/${article}`

const node = (iri: string, children: unknown[] = []) => ({ iri, children })
const resource = (iri: string, extra: Record<string, unknown> = {}) => ({ '@id': iri, '@type': 'Test', '_metadata': { persisted: true }, ...extra })

function answer(url: string, path: string) {
  const article = path.slice(1)
  switch (url) {
    case `/_/resource_manifest/${path}`:
      return { resource_iris: [node(`/_/routes/${path}`, [node(`/page_data/${article}`, [node(pageIri, [node(groupIri, [node(positionIri, [node(componentOf(article))])])])])])] }
    case `/_/routes/${path}`:
      return resource(url, { pageData: `/page_data/${article}` })
    case `/page_data/${article}`:
      return resource(url, { page: pageIri })
    case pageIri:
      return resource(url, { isTemplate: true, componentGroups: [groupIri] })
    case groupIri:
      return resource(url, { componentPositions: [positionIri] })
    case positionIri:
      return resource(url, { component: componentOf(article), _metadata: { persisted: true, isDynamicPosition: true } })
    default:
      return resource(url)
  }
}

function setup() {
  setActivePinia(createPinia())
  const resourcesStore = new ResourcesStore('cwa')
  const fetcherStore = new FetcherStore('cwa')
  const held: { path: string, respond: () => void }[] = []
  const hold = { positions: false }
  const raw = vi.fn((url: string, { headers: { path } }: { headers: { path: string } }) => new Promise((resolve) => {
    const respond = () => resolve({ _data: answer(url, path), headers: { get: () => null } })
    hold.positions && url === positionIri ? held.push({ path, respond }) : respond()
  }))
  const manager = new FetchStatusManager(fetcherStore, mockedInstance(Mercure), mockedInstance(ApiDocumentation), resourcesStore, undefined, { runWithContext: () => undefined } as never)
  const fetcher = new Fetcher({ fetch: { raw } } as never, manager, { currentRoute: { value: { query: {} } } } as never, resourcesStore)
  const resources = new Resources(resourcesStore, fetcherStore)
  return {
    fetcher,
    held,
    hold,
    visit: (article: string) => fetcher.fetchResource({ path: `/_/routes//${article}`, manifestPath: `/_/resource_manifest//${article}`, isPrimary: true }),
    displayedPageData: resources.pageDataIriAtDepth(0),
    shown: resources.positionComponentIri(positionIri, 0),
  }
}

describe('a dynamic position shared by page data pages never shows another page\'s component (#446)', () => {
  let app: ReturnType<typeof setup>

  beforeEach(async () => {
    app = setup()
    await app.visit('article-a')
    expect(app.shown.value).toBe(componentOf('article-a'))
    app.hold.positions = true
  })

  async function showsWhileLoading(article: string) {
    await vi.waitFor(() => expect(app.held.at(-1)?.path).toBe(`/${article}`))
    await vi.waitFor(() => expect(app.displayedPageData.value).toBe(`/page_data/${article}`))
    expect(app.shown.value).toBe(componentOf(article))
  }

  test('when a second link is followed before the first page has loaded', async () => {
    void app.visit('article-b')
    await showsWhileLoading('article-b')

    const visit = app.visit('article-c')
    await showsWhileLoading('article-c')

    app.held.forEach(({ respond }) => respond())
    await visit
    expect(app.shown.value).toBe(componentOf('article-c'))
  })

  test('when a link is followed while the position is being re-fetched in the background', async () => {
    void app.fetcher.fetchResource({ path: positionIri, noSave: true, shallowFetch: true })

    const visit = app.visit('article-b')
    await showsWhileLoading('article-b')

    app.held.forEach(({ respond }) => respond())
    await visit
    expect(app.shown.value).toBe(componentOf('article-b'))
  })
})
