// @vitest-environment happy-dom
import { describe, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { realtimeHooks, selectedIn, startMercure, stubCwa } from './realtime-harness'

const appCwa = vi.hoisted(() => ({ current: undefined as unknown }))
vi.mock('#cwa/composables/public/cwa', () => ({ useCwa: () => appCwa.current }))
vi.mock('#app/nuxt', () => ({ useNuxtApp: () => ({ vueApp: { _container: null } }) }))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/ComponentFocus.vue', () => ({
  default: { name: 'ComponentFocus', render: () => null },
}))

const LIVE = '/component/html_contents/live'
const DRAFT = '/component/html_contents/draft'
const PAGE = '/_/pages/home'
const OTHER_TAB = { clientId: 'other-tab', userId: '/_/users/2' }

const realtime = realtimeHooks()

async function selectedLiveComponentInThisTab() {
  setActivePinia(createPinia())
  const resourcesStoreDef = new ResourcesStore('cwa')
  const resourcesStore = resourcesStoreDef.useStore()
  resourcesStore.saveResource({ resource: { '@id': LIVE, '@type': 'HtmlContent', 'html': '<p>Hello</p>', '_metadata': { persisted: true, publishable: { published: true, publishedAt: '2026-10-01T00:00:00.000Z' } } } })
  resourcesStore.resetCurrentResources([LIVE])
  const { stackManager } = selectedIn(resourcesStoreDef, LIVE)
  const { $cwa, writeHeaders } = stubCwa(resourcesStore, realtime.editor(true), { page: PAGE, stackManager })
  appCwa.current = $cwa
  startMercure({ $cwa, resourcesStoreDef })
  await vi.waitFor(() => expect(writeHeaders['X-CWA-Client-Id']).toBeDefined())
  expect(stackManager.currentIri.value).toBe(LIVE)
  return { resourcesStore, stackManager }
}

const firstSaveInAnotherTab = { '@id': DRAFT, '@type': 'HtmlContent', 'html': '<p>Hello from Sam</p>', 'publishedResource': LIVE, '_metadata': { publishable: { published: false }, lastWrite: OTHER_TAB } }

describe('MercureClient: another admin\'s first save to a live component makes a draft (#429)', () => {
  test('a tab with the live component selected moves to that draft, so it edits and shows what was saved there', async () => {
    const { resourcesStore, stackManager } = await selectedLiveComponentInThisTab()

    await realtime.deliver(firstSaveInAnotherTab)

    expect(resourcesStore.findDraftComponentIri(LIVE)).toBe(DRAFT)
    expect(stackManager.currentIri.value).toBe(DRAFT)
    expect(resourcesStore.current.byId[stackManager.currentIri.value!]?.data?.html).toBe('<p>Hello from Sam</p>')
  })

  test('a tab that chose to edit the live version stays on it', async () => {
    const { stackManager } = await selectedLiveComponentInThisTab()
    stackManager.forcePublishedVersion.value = true

    await realtime.deliver(firstSaveInAnotherTab)

    expect(stackManager.currentIri.value).toBe(LIVE)
  })
})
