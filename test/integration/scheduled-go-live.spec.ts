// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { useCwaResourceModel } from '#cwa/composables/cwa-resource-model'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type MercureClient from '#cwa/api/mercure/mercure-client'
import type Fetcher from '#cwa/api/fetcher/fetcher'
import { editingCwa, realtimeHooks } from './realtime-harness'

const appCwa = vi.hoisted(() => ({ current: undefined as unknown }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => appCwa.current }))
vi.mock('#app/nuxt', () => ({ useNuxtApp: () => ({ vueApp: { _container: null } }) }))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/ComponentFocus.vue', () => ({
  default: { name: 'ComponentFocus', render: () => null },
}))

const LIVE = '/component/titles/live'
const DRAFT = '/component/titles/draft'
const NEXT_DRAFT = '/component/titles/next-draft'
const ANSWER_MS = 100
const OTHER_TAB = { clientId: '5f0c7e2a-9b1d-4c3e-8f4a-6b7c8d9e0f1a', userId: '/_/users/2', at: '2026-12-10T10:00:00.250+00:00' }

const hooks = realtimeHooks()
const mounted: VueWrapper[] = []

function fakeApi() {
  const live = { title: 'Live', version: 1 }
  const drafts: Record<string, { title: string, version: number }> = { [DRAFT]: { title: 'A', version: 1 } }
  const liveBody = (): CwaResource => ({ '@id': LIVE, '@type': 'Title', 'title': live.title, '_metadata': { persisted: true, version: live.version, publishable: { published: true } } })
  const draftBody = (iri: string): CwaResource => ({ '@id': iri, '@type': 'Title', ...drafts[iri], 'publishedResource': LIVE, '_metadata': { persisted: true, version: drafts[iri]!.version, publishable: { published: false } } })
  let first = false
  const gone = new Set<string>()
  return {
    gone,
    noDraftYet() {
      delete drafts[DRAFT]
      live.title = 'A'
      first = true
    },
    liveBody,
    draftBody,
    goLive() {
      Object.assign(live, { title: drafts[DRAFT]!.title, version: 2 })
      delete drafts[DRAFT]
    },
    read: (iri: string) => (iri === LIVE || !drafts[iri] ? liveBody() : draftBody(iri)),
    write(iri: string, typed: string) {
      if (gone.has(iri)) {
        throw Object.assign(new Error('Not Found'), { statusCode: 404 })
      }
      const title = typed.trim()
      const target = drafts[iri] ? iri : first ? DRAFT : NEXT_DRAFT
      first = false
      drafts[target] = { title, version: (drafts[target]?.version ?? 0) + 1 }
      return draftBody(target)
    },
    drafts,
    live,
  }
}

async function editingAScheduledDraft({ selected = LIVE, draftMadeHere = false } = {}) {
  const server = fakeApi()
  draftMadeHere && server.noDraftYet()
  const connected: { client?: MercureClient } = {}
  let due = false
  const after = <V>(value: () => V) => new Promise<V>(resolve => setTimeout(() => resolve(value()), ANSWER_MS))
  const cwa = editingCwa({
    isAdmin: hooks.editor(true),
    realtime: true,
    fetcher: { fetchResource: ({ path }: { path: string }) => after(() => server.read(path)) } as unknown as Fetcher,
    liveFor: (iri) => {
      const known = connected.client?.wentLive.get(iri)
      return known ? Promise.resolve(known) : due && iri === DRAFT ? connected.client!.revalidate([iri]).then(() => connected.client!.wentLive.get(iri)) : undefined
    },
  })
  appCwa.current = cwa.$cwa
  cwa.api.mockImplementation(async (path: string, { body }: { body: { title?: string, publishedAt?: string } }) => {
    if (body.publishedAt) {
      const draft = path.split('?')[0]!
      Object.assign(server.live, { title: server.drafts[draft]!.title, version: server.live.version + 1 })
      delete server.drafts[draft]
      server.gone.add(draft)
      return after(() => ({ ...server.liveBody(), draftResource: undefined }))
    }
    const saved = server.write(path.split('?')[0]!, body.title!)
    return after(() => saved)
  })
  cwa.seed(server.liveBody())
  draftMadeHere || cwa.seed(server.draftBody(DRAFT))
  cwa.select(selected)
  connected.client = cwa.connect()
  await vi.waitFor(() => expect(cwa.cwaFetch.writeHeaders['X-CWA-Client-Id']).toBeDefined())
  let field!: ReturnType<typeof useCwaResourceModel<string>>
  const rendered: unknown[] = []
  mounted.push(mount(defineComponent({
    setup() {
      field = useCwaResourceModel<string>(cwa.resourceStackManager.currentIri, 'title')
      return () => {
        rendered.push(field.model.value)
        return field.model.value
      }
    },
  })))
  const shown: unknown[] = []
  const type = async (text: string) => {
    for (const letter of text) {
      field.model.value = `${field.model.value}${letter}`
      await vi.advanceTimersByTimeAsync(20)
      shown.push(field.model.value)
    }
  }
  return {
    server,
    type,
    shown,
    rendered,
    model: field.model,
    currentIri: cwa.resourceStackManager.currentIri,
    showManager: cwa.resourceStackManager.showManager,
    remoteChange: field.remoteChange,
    async publishedElsewhere(gap: number) {
      server.goLive()
      server.gone.add(DRAFT)
      hooks.hub.deliver({ ...server.liveBody(), _metadata: { ...server.liveBody()._metadata, lastWrite: OTHER_TAB } })
      gap && await new Promise(resolve => setTimeout(resolve, gap))
      hooks.hub.deliver({ '@id': DRAFT })
    },
    changedElsewhere(title: string) {
      const iri = server.drafts[NEXT_DRAFT] ? NEXT_DRAFT : LIVE
      Object.assign(server.drafts[iri] ?? server.live, { title, version: 9 })
      const body = server.read(iri)
      hooks.hub.deliver({ ...body, _metadata: { ...body._metadata, lastWrite: OTHER_TAB } })
    },
    restored() {
      server.gone.delete(DRAFT)
      server.drafts[DRAFT] = { title: 'A', version: 5 }
      cwa.seed(server.draftBody(DRAFT))
    },
    deletedElsewhere() {
      delete server.drafts[DRAFT]
      server.gone.add(DRAFT)
      hooks.hub.deliver({ '@id': DRAFT })
    },
    reread: () => connected.client!.revalidate([DRAFT]),
    goLive() {
      server.goLive()
      due = true
    },
    publish: () => cwa.resourcesManager.updateResource({ endpoint: DRAFT, data: { publishedAt: 'now' } }),
    publishes: () => cwa.sent().filter(({ body }) => body.publishedAt),
    saved: () => cwa.sent().map(({ path, body }) => [path, body.title]),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(async () => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  await vi.runOnlyPendingTimersAsync()
  vi.useRealTimers()
})

describe('typing alone on a live component while its first save makes the draft', () => {
  test('the field never shows less than was typed, so a caret on the page stays where the typing is', async () => {
    const page = await editingAScheduledDraft({ draftMadeHere: true })
    await page.type('b')
    await vi.advanceTimersByTimeAsync(260)
    page.rendered.splice(0)
    await page.type('cdefghij')
    await vi.advanceTimersByTimeAsync(1000)

    expect(page.server.drafts[DRAFT]?.title).toBe('Abcdefghij')
    expect(page.currentIri.value).toBe(DRAFT)
    expect(page.rendered.filter((value, i) => i && !String(value).startsWith(String(page.rendered[i - 1])))).toStrictEqual([])
  })
})

describe('typing while this admin\'s own Publish is answered', () => {
  test('is kept and sent only once the publish is stored, so what goes live is what was typed before it, and the typing goes to a new draft', async () => {
    const page = await editingAScheduledDraft()
    await page.type('b')
    const publishing = page.publish()
    await page.type('cdefgh')
    expect(page.model.value).toBe('Abcdefgh')
    await vi.advanceTimersByTimeAsync(2000)
    await publishing
    expect(page.server.live.title).toBe('Ab')

    await vi.advanceTimersByTimeAsync(2000)
    expect(page.model.value).toBe('Abcdefgh')
    expect(page.server.drafts[NEXT_DRAFT]?.title).toBe('Abcdefgh')
  })
})

describe('a save that fails as this admin presses Publish', () => {
  test('nothing is published and the draft is kept, so the older text never goes live while the newest typing is unsaved', async () => {
    const page = await editingAScheduledDraft({ selected: DRAFT })
    page.server.write = () => {
      throw Object.assign(new Error('Server Error'), { statusCode: 500 })
    }
    await page.type('b')
    const published = page.publish()
    await vi.advanceTimersByTimeAsync(2000)

    expect(await published).toBeUndefined()
    expect(page.publishes()).toStrictEqual([])
    expect(page.server.live.title).toBe('Live')
    expect(page.server.drafts[DRAFT]?.title).toBe('A')
    expect(page.model.value).toBe('Ab')
  })
})

describe('a scheduled draft goes live while someone is typing in it', () => {
  test.each([LIVE, DRAFT])('what was typed but not yet sent stays in the field and is saved to a new draft, with %s selected', async (selected) => {
    const page = await editingAScheduledDraft({ selected })
    page.goLive()
    void page.reread()
    await vi.advanceTimersByTimeAsync(ANSWER_MS - 10)
    await page.type('B')
    expect(page.currentIri.value).toBe(LIVE)
    expect(page.model.value).toBe('AB')

    await vi.advanceTimersByTimeAsync(2000)
    expect(page.model.value).toBe('AB')
    expect(page.server.drafts).toMatchObject({ [NEXT_DRAFT]: { title: 'AB' } })
    expect(page.server.live.title).toBe('A')
    expect(page.currentIri.value).toBe(NEXT_DRAFT)
  })

  test.each([0, 100, 200, 300, 400, 500, 700])('typing that goes on through it, starting %i ms before the draft goes live, keeps every letter on screen and in the draft', async (before) => {
    const page = await editingAScheduledDraft()
    const text = 'bcdefghijklmnopqrstuvwxyzbcdefghijklmnopqrstuvwxyz'
    setTimeout(() => {
      page.goLive()
      void page.reread()
    }, before)
    await page.type(text)
    await vi.advanceTimersByTimeAsync(3000)

    expect(page.shown).toStrictEqual([...text].map((_, i) => `A${text.slice(0, i + 1)}`))
    expect(page.model.value).toBe(`A${text}`)
    expect(page.server.drafts[NEXT_DRAFT]?.title).toBe(`A${text}`)
  })

  test.each([20, 60, 120, 260, 400])('a pause after the draft goes live, then %i ms later more typing, loses nothing', async (pause) => {
    const page = await editingAScheduledDraft()
    await page.type('BC')
    page.goLive()
    void page.reread()
    await vi.advanceTimersByTimeAsync(pause)
    await page.type('DE')
    await vi.advanceTimersByTimeAsync(3000)

    expect(page.model.value).toBe('ABCDE')
    expect(page.server.drafts[NEXT_DRAFT]?.title).toBe('ABCDE')
  })

  test.each([0, 100, 200, 300, 400])('a save that finds the draft already live, %i ms after it was, loses nothing typed while it is redirected', async (before) => {
    const page = await editingAScheduledDraft()
    const text = 'bcdefghijklmnopqrstuvwxyz'
    setTimeout(page.goLive, before)
    for (const letter of text) {
      await page.type(letter)
      await vi.advanceTimersByTimeAsync('hpv'.includes(letter) ? 260 : 0)
    }
    await vi.advanceTimersByTimeAsync(3000)

    expect(page.shown).toStrictEqual([...text].map((_, i) => `A${text.slice(0, i + 1)}`))
    expect(page.server.drafts[NEXT_DRAFT]?.title).toBe(`A${text}`)
  })

  test('text the API had stored in its own form is not taken for unsent typing, so a later change to the live version shows', async () => {
    const page = await editingAScheduledDraft()
    await page.type('B ')
    await vi.advanceTimersByTimeAsync(1000)
    expect(page.model.value).toBe('AB ')
    page.goLive()
    void page.reread()
    await vi.advanceTimersByTimeAsync(1000)

    page.changedElsewhere('Theirs')
    await vi.advanceTimersByTimeAsync(1000)
    expect(page.model.value).toBe('Theirs')
  })

  test.each([LIVE, DRAFT])('typing held by a conflict is sent once the draft is live, as its choice is gone, with %s selected', async (selected) => {
    const page = await editingAScheduledDraft({ selected })
    await page.type('B')
    page.server.drafts[DRAFT] = { title: 'Theirs', version: 2 }
    hooks.hub.deliver({ ...page.server.draftBody(DRAFT), _metadata: { ...page.server.draftBody(DRAFT)._metadata, lastWrite: OTHER_TAB } })
    await vi.advanceTimersByTimeAsync(500)
    expect(page.remoteChange.value?.value).toBe('Theirs')

    page.goLive()
    void page.reread()
    await vi.advanceTimersByTimeAsync(2000)

    expect(page.remoteChange.value).toBeUndefined()
    expect(page.model.value).toBe('AB')
    expect(page.server.drafts[NEXT_DRAFT]?.title).toBe('AB')
    expect(page.server.live.title).toBe('Theirs')
  })
})

describe('someone else ends the draft while this admin is typing in it', () => {
  const text = 'bcdefghijklmnopqrstuvwxyz'

  test.each([[10, 0], [90, 30], [170, 60], [250, 30], [330, 0]])('published %i ms in, the draft\'s removal %i ms after the live copy: every letter stays on screen and goes to a new draft', async (before, gap) => {
    const page = await editingAScheduledDraft()
    setTimeout(() => page.publishedElsewhere(gap), before)
    await page.type(text)
    await vi.advanceTimersByTimeAsync(3000)

    expect(page.shown).toStrictEqual([...text].map((_, i) => `A${text.slice(0, i + 1)}`))
    expect(page.server.drafts[NEXT_DRAFT]?.title).toBe(`A${text}`)
  })

  test.each([10, 90, 170, 250, 330])('deleted %i ms in: every letter stays on screen and goes to a new draft', async (before) => {
    const page = await editingAScheduledDraft()
    setTimeout(() => page.deletedElsewhere(), before)
    await page.type(text)
    await vi.advanceTimersByTimeAsync(3000)

    expect(page.shown).toStrictEqual([...text].map((_, i) => `A${text.slice(0, i + 1)}`))
    expect(page.server.drafts[NEXT_DRAFT]?.title).toBe(`A${text}`)
  })

  test.each([
    ['published', (page: Awaited<ReturnType<typeof editingAScheduledDraft>>) => page.publishedElsewhere(30)],
    ['deleted', (page: Awaited<ReturnType<typeof editingAScheduledDraft>>) => page.deletedElsewhere()],
  ])('a draft this window made by typing on the live component is %s: every letter stays on screen and goes to a new draft', async (_, end) => {
    const page = await editingAScheduledDraft({ draftMadeHere: true })
    await page.type('b')
    await vi.advanceTimersByTimeAsync(1000)
    expect(page.server.drafts[DRAFT]?.title).toBe('Ab')

    setTimeout(() => void end(page), 90)
    page.rendered.splice(0)
    await page.type(text)
    await vi.advanceTimersByTimeAsync(3000)

    expect(page.rendered.filter((value, i) => i && !String(value).startsWith(String(page.rendered[i - 1])))).toStrictEqual([])
    expect(page.shown.slice(1)).toStrictEqual([...text].map((_, i) => `Ab${text.slice(0, i + 1)}`))
    expect(page.server.drafts[NEXT_DRAFT]?.title).toBe(`Ab${text}`)
  })

  test('typing straight through someone else\'s delete of the selected draft goes to a new draft of the live version, and the selection follows it', async () => {
    const page = await editingAScheduledDraft({ selected: DRAFT })
    setTimeout(() => page.deletedElsewhere(), 90)
    await page.type(text)
    await vi.advanceTimersByTimeAsync(3000)

    expect(page.shown).toStrictEqual([...text].map((_, i) => `A${text.slice(0, i + 1)}`))
    expect(page.server.drafts[NEXT_DRAFT]?.title).toBe(`A${text}`)
    expect(page.currentIri.value).toBe(NEXT_DRAFT)
    expect(page.showManager.value).toBe(true)
  })

  test('a deleted draft that comes back from the Trash takes its own saves again', async () => {
    const page = await editingAScheduledDraft()
    page.deletedElsewhere()
    await vi.advanceTimersByTimeAsync(500)
    page.restored()
    expect(page.currentIri.value).toBe(DRAFT)

    await page.type('B')
    await vi.advanceTimersByTimeAsync(1000)
    expect(page.saved()).toStrictEqual([[DRAFT, 'AB']])
    expect(page.model.value).toBe('AB')
  })

  test('once the new draft holds what was typed, someone else\'s later change to it shows', async () => {
    const page = await editingAScheduledDraft()
    await page.type('B')
    void page.publishedElsewhere(0)
    await vi.advanceTimersByTimeAsync(1000)
    expect(page.server.drafts[NEXT_DRAFT]?.title).toBe('AB')

    page.changedElsewhere('Theirs')
    await vi.advanceTimersByTimeAsync(1000)
    expect(page.remoteChange.value).toBeUndefined()
    expect(page.model.value).toBe('Theirs')
  })
})
