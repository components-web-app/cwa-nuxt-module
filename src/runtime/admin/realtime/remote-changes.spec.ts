// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, shallowRef } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { ResourcesStore } from '../../storage/stores/resources/resources-store'
import type { CwaResourcesStoreInterface } from '../../storage/stores/resources/resources-store'
import type { ModelEditor, RemoteFieldChange } from '../../resources/model-editors'
import { registerModelEditor } from '../../resources/model-editors'
import { CLIENT_ID_HEADER, RemoteChanges, subscribeToRemoteChanges } from './remote-changes'
import { remoteRemovalNotice } from './remote-removal-notice'
import { Presence } from './presence'
import type { Router } from 'vue-router'
import type { NuxtApp } from 'nuxt/app'
import type Cwa from '#cwa/cwa'
import { fakeWriteHeaders } from '../../../../test/utils/fake-write-headers'
import { CwaServices } from '#cwa/cwa-services'
import { CWA_PRIORITY, CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const cloneMode = vi.hoisted(() => ({
  source: { value: undefined as undefined | { iri: string, move?: { positionIri: string } } },
  end: vi.fn(),
}))
const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => toast }))
vi.mock('#cwa/admin/clone/clone-mode', () => ({
  useCloneMode: vi.fn(() => cloneMode),
}))

const nuxtApp = { runWithContext: (fn: () => unknown) => fn() } as unknown as NuxtApp
const DRAFT = '/component/titles/draft'
const LIVE = '/component/titles/live'
const GROUP = '/_/component_groups/top'

function buildCwa() {
  const stack = shallowRef<{ iri: string }[]>([])
  const shownVersion = shallowRef<string>()
  const currentIri = computed(() => shownVersion.value ?? stack.value[0]?.iri)
  const groupWrites = new Map<string, Promise<void>>()
  const $cwa = {
    services: new CwaServices(),
    events: new CwaEvents(CWA_EVENTS),
    cwaFetch: { ...fakeWriteHeaders(), fetch: vi.fn().mockResolvedValue(undefined) },
    apiUrlBase: 'https://api.test',
    auth: { user: { '@id': '/_/users/1' } },
    resources: { displayPageIri: computed(() => '/_/pages/home'), findAllPublishableIris: (_iri: string): string[] => [] },
    admin: {
      resourceStackManager: {
        resourceStack: stack,
        currentIri,
        followPublished: vi.fn((draft: string, live: string) => {
          stack.value = stack.value.map(item => (item.iri === draft ? { ...item, iri: live } : item))
        }),
      },
      emptyStack: vi.fn(() => {
        stack.value = []
      }),
    },
    resourcesManager: {
      groupWritesSettled: (iri: string) => groupWrites.get(iri) ?? Promise.resolve(),
      isUpdating: (iri: string) => groupWrites.has(iri),
      queueComponentGroupWrite: vi.fn((iri: string, write: () => Promise<unknown>) => {
        const next = (groupWrites.get(iri) ?? Promise.resolve()).then(write)
        const settled = next.then(() => undefined, () => undefined)
        groupWrites.set(iri, settled)
        void settled.then(() => groupWrites.get(iri) === settled && groupWrites.delete(iri))
        return next
      }),
      updateResource: vi.fn().mockResolvedValue({ '@id': '/component/titles/new-draft' }),
      addError: vi.fn(),
      onPreconditionFailed: vi.fn(() => vi.fn()),
    },
  }
  return { $cwa: $cwa as unknown as Cwa, mocks: $cwa, stack, shownVersion }
}

function fakeEditor({ iri, field, ...overrides }: Partial<Omit<ModelEditor, 'iri' | 'field'>> & { iri: string, field: string }) {
  const held = shallowRef<{ iri: string, change: RemoteFieldChange } | undefined>()
  const editor = {
    iri: () => iri,
    field: () => field,
    value: (resource: Record<string, unknown>) => resource[field],
    hasLocalChange: () => false,
    hasUnsentChange: () => false,
    localPatch: () => undefined,
    discardLocal: vi.fn(),
    adopt: vi.fn(),
    carryTo: vi.fn(),
    holdAt: vi.fn(),
    moveTo: vi.fn(),
    submit: vi.fn().mockResolvedValue(undefined),
    conflict: vi.fn((next?: { iri: string, change: RemoteFieldChange }) => {
      held.value = next
    }),
    ...overrides,
  } as unknown as ModelEditor & { discardLocal: ReturnType<typeof vi.fn>, submit: ReturnType<typeof vi.fn>, adopt: ReturnType<typeof vi.fn> }
  return { editor, held }
}

describe('RemoteChanges: another admin\'s saved drafts reach a signed-in admin (#429)', () => {
  let store: CwaResourcesStoreInterface
  let cwa: ReturnType<typeof buildCwa>
  let remote: RemoteChanges
  const unregister: (() => unknown)[] = []

  function stored(iri: string) {
    return store.current.byId[iri]?.data
  }

  function seed(resource: Record<string, unknown> & { '@id': string }) {
    store.saveResource({ resource: resource as never })
    store.resetCurrentResources([...store.current.currentIds, resource['@id']])
  }

  function editorOn(overrides: Parameters<typeof fakeEditor>[0]) {
    const created = fakeEditor(overrides)
    unregister.push(registerModelEditor(cwa.$cwa, created.editor))
    return created
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    store = new ResourcesStore('test').useStore()
    cwa = buildCwa()
    cwa.mocks.resources.findAllPublishableIris = iri => store.findAllPublishableIris(iri)
    remote = new RemoteChanges(cwa.$cwa, store)
    unregister.push(cwa.$cwa.events.on('cwa:remote:removed', remoteRemovalNotice(cwa.$cwa, nuxtApp), { priority: CWA_PRIORITY.INNERMOST }))
    cloneMode.source.value = undefined
    vi.clearAllMocks()
  })

  afterEach(() => {
    unregister.splice(0).forEach(fn => fn())
    vi.unstubAllGlobals()
  })

  describe('the client id', () => {
    test('connect() sends this tab\'s client id on writes, and disconnect() stops it', () => {
      remote.connect()
      expect(cwa.mocks.cwaFetch.writeHeaders[CLIENT_ID_HEADER]).toBe(remote.clientId)
      expect(remote.clientId).toMatch(/\S{8,}/)

      remote.disconnect()
      expect(cwa.mocks.cwaFetch.writeHeaders).not.toHaveProperty(CLIENT_ID_HEADER)
    })

    test('connecting again replaces its 412 handler and client id rather than adding a second', () => {
      remote.connect()
      const firstOff = cwa.mocks.resourcesManager.onPreconditionFailed.mock.results[0]!.value
      remote.connect()

      expect(firstOff).toHaveBeenCalledOnce()
      expect(cwa.mocks.resourcesManager.onPreconditionFailed).toHaveBeenCalledTimes(2)
      expect(cwa.mocks.cwaFetch.writeHeaders[CLIENT_ID_HEADER]).toBe(remote.clientId)

      remote.disconnect()
      expect(cwa.mocks.resourcesManager.onPreconditionFailed.mock.results[1]!.value).toHaveBeenCalledOnce()
      expect(cwa.mocks.cwaFetch.writeHeaders).not.toHaveProperty(CLIENT_ID_HEADER)
    })

    test('without crypto.randomUUID (an insecure context) the id is still a v4 UUID, which the bundle requires', () => {
      const { getRandomValues } = globalThis.crypto
      vi.stubGlobal('crypto', { getRandomValues: getRandomValues.bind(globalThis.crypto) })
      const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

      const ids = [buildCwa(), buildCwa(), buildCwa()].map(({ $cwa }) => new RemoteChanges($cwa, store).clientId)

      ids.forEach(id => expect(id).toMatch(v4))
      expect(new Set(ids).size).toBe(3)
    })

    test('the id is kept per Cwa instance, so each tab has its own', () => {
      expect(new RemoteChanges(cwa.$cwa, store).clientId).toBe(remote.clientId)
      expect(new RemoteChanges(buildCwa().$cwa, store).clientId).not.toBe(remote.clientId)
    })

    test('an update carrying this tab\'s client id is its own save coming back', () => {
      expect(remote.isOwnEcho({ '@id': DRAFT, '@type': 'Title', '_metadata': { lastWrite: { clientId: remote.clientId, userId: '/_/users/1' } } })).toBe(true)
      expect(remote.isOwnEcho({ '@id': DRAFT, '@type': 'Title', '_metadata': { lastWrite: { clientId: 'other-tab', userId: '/_/users/1' } } })).toBe(false)
      expect(remote.isOwnEcho({ '@id': DRAFT, '@type': 'Title' })).toBe(false)
    })
  })

  describe('a resource nobody here is editing', () => {
    test('is applied straight to the store, with nothing left for the outdated notice', async () => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old' })

      await remote.receive({ '@id': DRAFT, '@type': 'Title', 'title': 'new' }, '/page')

      expect(stored(DRAFT)?.title).toBe('new')
      expect(store.new.allIds).toStrictEqual([])
    })

    test('onRemoteChange hears it on the draft or its published IRI, with the fields that changed and who saved it', async () => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old', 'publishedResource': LIVE, '_metadata': { publishable: { published: false } } })
      const onDraft = vi.fn()
      const onLive = vi.fn()
      unregister.push(subscribeToRemoteChanges(cwa.$cwa, () => DRAFT, onDraft))
      unregister.push(subscribeToRemoteChanges(cwa.$cwa, () => LIVE, onLive))
      const resource = { '@id': DRAFT, '@type': 'Title', 'title': 'new', 'publishedResource': LIVE, '_metadata': { publishable: { published: false }, lastWrite: { clientId: 'other-tab', userId: '/_/users/2' } } }

      await remote.receive(resource, '/page')

      expect(onDraft).toHaveBeenCalledOnce()
      expect(onDraft).toHaveBeenCalledWith(expect.objectContaining({ resource, user: { id: '/_/users/2', isSelf: false }, changedFields: ['title'] }))
      expect(onLive).toHaveBeenCalledOnce()
    })

    test('is told as cwa:remote:changed once it is stored, with what changed, who saved it and a way to take it', async () => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old', 'body': 'same' })
      const changed = vi.fn(() => expect(stored(DRAFT)?.title).toBe('new'))
      unregister.push(cwa.$cwa.events.on('cwa:remote:changed', changed))
      const resource = { '@id': DRAFT, '@type': 'Title', 'title': 'new', 'body': 'same', '_metadata': { lastWrite: { clientId: 'other-tab', userId: '/_/users/2' } } }

      await remote.receive(resource, '/page')
      await remote.receive({ ...resource }, '/page')

      expect(changed).toHaveBeenCalledExactlyOnceWith({ resource, user: { id: '/_/users/2', isSelf: false }, changedFields: ['title'], accept: expect.any(Function) })
    })

    test('onRemoteChange hears a new draft on its published IRI from the message alone, before the store pairs them, and not on another resource', async () => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old' })
      const onLive = vi.fn()
      const onOther = vi.fn()
      unregister.push(subscribeToRemoteChanges(cwa.$cwa, () => LIVE, onLive))
      unregister.push(subscribeToRemoteChanges(cwa.$cwa, () => '/component/titles/other', onOther))

      await remote.receive({ '@id': DRAFT, '@type': 'Title', 'title': 'new', 'publishedResource': LIVE }, '/page')

      expect([onLive.mock.calls.length, onOther.mock.calls.length]).toEqual([1, 0])
    })

    test('onRemoteChange on the draft hears a change to its live version whose message names no draft, through the pairing the store holds', async () => {
      seed({ '@id': LIVE, '@type': 'Title', 'title': 'old', 'draftResource': DRAFT, '_metadata': { publishable: { published: true } } })
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'draft', 'publishedResource': LIVE, '_metadata': { publishable: { published: false } } })
      const onDraft = vi.fn()
      unregister.push(subscribeToRemoteChanges(cwa.$cwa, () => DRAFT, onDraft))

      await remote.receive({ '@id': LIVE, '@type': 'Title', 'title': 'new', '_metadata': { publishable: { published: true } } }, '/page')

      expect(onDraft).toHaveBeenCalledOnce()
    })

    test('a handler removed by its unsubscribe is not called', async () => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old' })
      const handler = vi.fn()
      subscribeToRemoteChanges(cwa.$cwa, () => DRAFT, handler)()

      await remote.receive({ '@id': DRAFT, '@type': 'Title', 'title': 'new' }, '/page')

      expect(handler).not.toHaveBeenCalled()
    })

    test('a re-fetch that changed nothing does not call onRemoteChange', async () => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old' })
      const handler = vi.fn()
      unregister.push(subscribeToRemoteChanges(cwa.$cwa, () => DRAFT, handler))

      await remote.receive({ '@id': DRAFT, '@type': 'Title', 'title': 'old', '_metadata': { lastWrite: { clientId: 'other-tab', userId: '/_/users/2' } } }, '/page')

      expect(handler).not.toHaveBeenCalled()
    })

    test('this tab\'s own save coming back through a re-fetch does not call onRemoteChange, and is stored', async () => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old' })
      const handler = vi.fn()
      unregister.push(subscribeToRemoteChanges(cwa.$cwa, () => DRAFT, handler))

      await remote.receive({ '@id': DRAFT, '@type': 'Title', 'title': 'mine', '_metadata': { lastWrite: { clientId: remote.clientId, userId: '/_/users/1' } } }, '/page')

      expect(handler).not.toHaveBeenCalled()
      expect(stored(DRAFT)?.title).toBe('mine')
    })
  })

  describe('a field changed here and remotely', () => {
    const theirs = { '@id': DRAFT, '@type': 'Title', 'title': 'theirs', 'subtitle': 'their subtitle', '_metadata': { lastWrite: { clientId: 'other-tab', userId: '/_/users/2' } } }

    beforeEach(() => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old', 'subtitle': 'old subtitle' })
    })

    test('keeps the local field, applies the others and raises the conflict on the model, with no outdated notice', async () => {
      const { editor, held } = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })

      await remote.receive(theirs, '/page')

      expect(stored(DRAFT)?.title).toBe('old')
      expect(stored(DRAFT)?.subtitle).toBe('their subtitle')
      expect(store.hasNewResources).toBe(false)
      expect(editor.conflict).toHaveBeenCalledOnce()
      expect(held.value?.iri).toBe(DRAFT)
      expect(held.value?.change).toMatchObject({ value: 'theirs', user: { id: '/_/users/2' } })
    })

    test.each([
      { name: 'a writer who is a known peer is named', peer: true, writer: '/_/users/2', user: { id: '/_/users/2', name: 'Sam', isSelf: false }, shown: 'Sam' },
      { name: 'a writer who is not a known peer has no name', peer: false, writer: '/_/users/2', user: { id: '/_/users/2', isSelf: false }, shown: 'Someone' },
      { name: 'this admin writing from another window is marked as self', peer: false, writer: '/_/users/1', user: { id: '/_/users/1', isSelf: true }, shown: 'You (other window)' },
    ])('$name in the conflict', async ({ peer, writer, user, shown }) => {
      const presence = new Presence(cwa.$cwa, store, { currentRoute: computed(() => ({ path: '/', meta: {} })) } as unknown as Router, remote.clientId)
      presence.start(true)
      peer && presence.receive({ '@type': 'CwaRealtimeEvent', 'v': 1, 'clientId': '7f1e2d3c-4b5a-4c6d-8e7f-9a0b1c2d3e4f', 'user': { id: '/_/users/2', name: 'Sam' }, 'event': 'presence', 'data': { v: 1, state: 'viewing', page: '/_/pages/home' }, 'sentAt': '2026-10-21T10:00:01Z', 'expiresAt': '2026-10-21T10:00:46Z' })
      const { held } = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })

      await remote.receive({ ...theirs, _metadata: { lastWrite: { clientId: 'other-tab', userId: writer } } }, '/page')
      presence.stop()

      expect(held.value?.change.user).toStrictEqual(user)
      expect(held.value?.change.name).toBe(shown)
    })

    test('a change to the held field alone still stores its version, so Keep mine is sent against it (api-components-bundle#561)', async () => {
      store.saveResource({ resource: { ...stored(DRAFT)!, _metadata: { version: 2 } } as never })
      editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })

      await remote.receive({ '@id': DRAFT, '@type': 'Title', 'title': 'theirs', 'subtitle': 'old subtitle', '_metadata': { version: 3, lastWrite: { clientId: 'other-tab', userId: '/_/users/2' } } }, '/page')

      expect(stored(DRAFT)?.title).toBe('old')
      expect(stored(DRAFT)?._metadata?.version).toBe(3)
    })

    test('the public copy of a save to the live version, which carries no draftResource, keeps the live version paired with its draft', async () => {
      const L = '/component/titles/paired-live'
      const D = '/component/titles/paired-draft'
      seed({ '@id': L, '@type': 'Title', 'title': 'live 2', 'draftResource': D, '_metadata': { version: 2, publishable: { published: true }, lastWrite: { clientId: 'other-tab', userId: '/_/users/2' } } })
      seed({ '@id': D, '@type': 'Title', 'title': 'draft', 'publishedResource': L, '_metadata': { version: 1, publishable: { published: false } } })

      await remote.receive({ '@id': L, '@type': 'Title', 'title': 'live 2', '_metadata': { version: 2, publishable: { published: true } } }, '/page')

      expect(store.findDraftComponentIri(L)).toBe(D)
      expect(stored(L)?.draftResource).toBe(D)
    })

    test('the unchanged public copy of the live version, arriving after this tab published and started a new draft, is no conflict for the draft\'s unsent change', async () => {
      const L = '/component/titles/republished-live'
      const D = '/component/titles/new-draft'
      seed({ '@id': L, '@type': 'Title', 'title': 'B', 'draftResource': D, '_metadata': { version: 2, publishable: { published: true } } })
      seed({ '@id': D, '@type': 'Title', 'title': 'C', 'publishedResource': L, '_metadata': { version: 1, publishable: { published: false } } })
      const { editor } = editorOn({ iri: D, field: 'title', hasUnsentChange: () => true })

      await remote.receive({ '@id': L, '@type': 'Title', 'title': 'B', '_metadata': { version: 2, publishable: { published: true } } }, '/page')

      expect(editor.conflict).not.toHaveBeenCalled()
      expect(stored(D)?.title).toBe('C')
    })

    test('another admin\'s new draft is stored as on screen, with the path it was fetched for, so it is re-fetched on reconnect', async () => {
      const NEW_DRAFT = '/component/titles/new-draft'

      await remote.receive({ '@id': NEW_DRAFT, '@type': 'Title', 'title': 'theirs', 'publishedResource': DRAFT, '_metadata': { version: 1, lastWrite: { clientId: 'other-tab', userId: '/_/users/2' } } }, '/page')

      expect(store.current.currentIds).toContain(NEW_DRAFT)
      expect(store.current.byId[NEW_DRAFT]?.apiState.headers?.path).toBe('/page')
    })

    test('a save already sent, with nothing typed since, is no conflict: the later write settles it', async () => {
      const { editor } = editorOn({ iri: DRAFT, field: 'title', hasLocalChange: () => true })

      await remote.receive(theirs, '/page')

      expect(editor.conflict).not.toHaveBeenCalled()
      expect(stored(DRAFT)?.title).toBe('theirs')
    })

    test('accept() after this tab\'s own earlier save landed sends their value as a save rather than only showing it', async () => {
      const { editor, held } = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })
      await remote.receive(theirs, '/page')
      store.saveResource({ resource: { ...stored(DRAFT)!, title: 'mine, saved' } })

      held.value!.change.accept()

      expect(editor.adopt).toHaveBeenCalledWith('theirs')
      expect(stored(DRAFT)?.title).toBe('mine, saved')
      expect(held.value).toBeUndefined()
    })

    test('this tab\'s own save coming back through a re-fetch is stored and raises no conflict', async () => {
      const { editor } = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })

      await remote.receive({ ...theirs, title: 'mine', _metadata: { lastWrite: { clientId: remote.clientId, userId: '/_/users/1' } } }, '/page')

      expect(editor.conflict).not.toHaveBeenCalled()
      expect(stored(DRAFT)?.title).toBe('mine')
    })

    test('a local change to another field is no conflict', async () => {
      const { editor } = editorOn({ iri: DRAFT, field: 'heading', hasUnsentChange: () => true })

      await remote.receive(theirs, '/page')

      expect(editor.conflict).not.toHaveBeenCalled()
      expect(stored(DRAFT)?.title).toBe('theirs')
    })

    test('a newer remote change that no longer touches the field clears its conflict and sends the save it held', async () => {
      const { editor, held } = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })
      await remote.receive(theirs, '/page')
      expect(editor.submit).not.toHaveBeenCalled()

      await remote.receive({ ...theirs, title: 'old' }, '/page')

      expect(held.value).toBeUndefined()
      expect(store.new.allIds).toStrictEqual([])
      expect(editor.submit).toHaveBeenCalledOnce()
    })

    test('a newer remote change that still conflicts holds the save again rather than sending it', async () => {
      const { editor, held } = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })
      await remote.receive(theirs, '/page')

      await remote.receive({ ...theirs, title: 'theirs again' }, '/page')

      expect(held.value?.change.value).toBe('theirs again')
      expect(editor.submit).not.toHaveBeenCalled()
    })

    test('a cleared conflict whose change has since been sent sends nothing more', async () => {
      let unsent = true
      const { editor } = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => unsent })
      await remote.receive(theirs, '/page')
      unsent = false

      await remote.receive({ ...theirs, title: 'old' }, '/page')

      expect(editor.submit).not.toHaveBeenCalled()
    })

    test('accept() drops the local edit and its waiting save, takes their value without sending a save, and is spent', async () => {
      const { editor, held } = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })
      await remote.receive(theirs, '/page')
      const change = held.value!.change

      change.accept()

      expect(editor.discardLocal).toHaveBeenCalledOnce()
      expect(editor.adopt).not.toHaveBeenCalled()
      expect(stored(DRAFT)?.title).toBe('theirs')
      expect(store.new.allIds).toStrictEqual([])
      expect(held.value).toBeUndefined()
      expect(cwa.mocks.resourcesManager.updateResource).not.toHaveBeenCalled()

      change.accept()
      expect(editor.discardLocal).toHaveBeenCalledOnce()
    })

    test('keep() discards their value for the field and lets the local save go', async () => {
      const { editor, held } = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })
      await remote.receive(theirs, '/page')

      held.value!.change.keep()

      expect(editor.submit).toHaveBeenCalledOnce()
      expect(editor.discardLocal).not.toHaveBeenCalled()
      expect(stored(DRAFT)?.title).toBe('old')
      expect(store.new.allIds).toStrictEqual([])
      expect(held.value).toBeUndefined()
    })

    test('with two conflicting fields, resolving one keeps the other held', async () => {
      const title = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })
      const subtitle = editorOn({ iri: DRAFT, field: 'subtitle', hasUnsentChange: () => true })
      await remote.receive(theirs, '/page')

      title.held.value!.change.accept()

      expect(stored(DRAFT)?.title).toBe('theirs')
      expect(stored(DRAFT)?.subtitle).toBe('old subtitle')
      expect(subtitle.held.value?.change.value).toBe('their subtitle')

      await subtitle.held.value!.change.keep()
      expect(subtitle.editor.submit).toHaveBeenCalledOnce()
      expect(stored(DRAFT)?.subtitle).toBe('old subtitle')
    })

    test('a newer remote change makes the older accept() a no-op', async () => {
      const { editor, held } = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })
      await remote.receive(theirs, '/page')
      const older = held.value!.change
      await remote.receive({ ...theirs, title: 'theirs again' }, '/page')

      older.accept()

      expect(editor.discardLocal).not.toHaveBeenCalled()
      expect(held.value?.change.value).toBe('theirs again')
    })

    test('onRemoteChange gets the conflicting fields and its accept() takes the whole remote resource', async () => {
      const { editor } = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })
      const handler = vi.fn()
      unregister.push(subscribeToRemoteChanges(cwa.$cwa, () => DRAFT, handler))
      await remote.receive(theirs, '/page')

      expect(handler.mock.calls[0]![0].changedFields).toStrictEqual(['title', 'subtitle'])
      handler.mock.calls[0]![0].accept()

      expect(editor.discardLocal).toHaveBeenCalledOnce()
      expect(stored(DRAFT)?.title).toBe('theirs')
      expect(store.new.allIds).toStrictEqual([])
    })
    test('onRemoteChange\'s accept() from an older change does nothing once a newer one arrived', async () => {
      const { editor } = editorOn({ iri: DRAFT, field: 'title', hasUnsentChange: () => true })
      const handler = vi.fn()
      unregister.push(subscribeToRemoteChanges(cwa.$cwa, () => DRAFT, handler))
      await remote.receive(theirs, '/page')
      await remote.receive({ ...theirs, title: 'theirs again' }, '/page')

      handler.mock.calls[0]![0].accept()

      expect(editor.discardLocal).not.toHaveBeenCalled()
      expect(stored(DRAFT)?.title).toBe('old')
    })
  })

  describe('draft and published are one resource for the conflict check', () => {
    const theirDraft = { '@id': DRAFT, '@type': 'Title', 'title': 'theirs', 'subtitle': 'live subtitle', 'publishedResource': LIVE, '_metadata': { publishable: { published: false }, lastWrite: { clientId: 'other-tab', userId: '/_/users/2' } } }

    beforeEach(() => {
      seed({ '@id': LIVE, '@type': 'Title', 'title': 'live', 'subtitle': 'live subtitle', '_metadata': { publishable: { published: true } } })
    })

    test('another admin\'s new draft conflicts with an unsent change made here on its published IRI', async () => {
      const { editor, held } = editorOn({ iri: LIVE, field: 'title', hasUnsentChange: () => true })

      await remote.receive(theirDraft, '/page')

      expect(held.value?.iri).toBe(LIVE)
      expect(held.value?.change).toMatchObject({ value: 'theirs', user: { id: '/_/users/2' } })
      expect(stored(DRAFT)?.title).toBe('theirs')
      expect(stored(LIVE)?.title).toBe('live')

      await held.value!.change.keep()
      expect(editor.submit).toHaveBeenCalledOnce()
    })

    test('use theirs drops the local change on the published IRI and leaves the published resource as it was', async () => {
      const { editor, held } = editorOn({ iri: LIVE, field: 'title', hasUnsentChange: () => true })
      await remote.receive(theirDraft, '/page')

      held.value!.change.accept()

      expect(editor.discardLocal).toHaveBeenCalledOnce()
      expect(editor.adopt).not.toHaveBeenCalled()
      expect(stored(LIVE)?.title).toBe('live')
      expect(held.value).toBeUndefined()
    })

    test('a field the new draft did not change is no conflict for the published IRI\'s editor', async () => {
      const { editor } = editorOn({ iri: LIVE, field: 'subtitle', hasUnsentChange: () => true })

      await remote.receive(theirDraft, '/page')

      expect(editor.conflict).not.toHaveBeenCalled()
    })
  })

  test('a group change waits for the group\'s queued writes', async () => {
    seed({ '@id': GROUP, '@type': 'ComponentGroup', 'componentPositions': ['/_/component_positions/a'] })
    let finishWrite!: () => void
    cwa.mocks.resourcesManager.queueComponentGroupWrite(GROUP, () => new Promise<void>((resolve) => {
      finishWrite = resolve
    }))

    const received = remote.receive({ '@id': GROUP, '@type': 'ComponentGroup', 'componentPositions': ['/_/component_positions/b'] }, '/page')
    await Promise.resolve()
    expect(stored(GROUP)?.componentPositions).toStrictEqual(['/_/component_positions/a'])

    finishWrite()
    await received
    expect(stored(GROUP)?.componentPositions).toStrictEqual(['/_/component_positions/b'])
  })

  test('a group change never joins the group\'s write queue, so it never makes this tab look as if it were editing the group', async () => {
    seed({ '@id': GROUP, '@type': 'ComponentGroup', 'componentPositions': ['/_/component_positions/a'] })

    const received = remote.receive({ '@id': GROUP, '@type': 'ComponentGroup', 'componentPositions': ['/_/component_positions/b'] }, '/page')
    expect(cwa.$cwa.resourcesManager.isUpdating(GROUP)).toBe(false)
    await received

    expect(stored(GROUP)?.componentPositions).toStrictEqual(['/_/component_positions/b'])
    expect(cwa.$cwa.resourcesManager.isUpdating(GROUP)).toBe(false)
  })

  test('a group change is dropped when this tab\'s group write stored a newer copy while it waited', async () => {
    const a = '/_/component_positions/a'
    const x = '/_/component_positions/x'
    const y = '/_/component_positions/y'
    seed({ '@id': GROUP, '@type': 'ComponentGroup', 'componentPositions': [a, x] })
    let finishWrite!: () => void
    cwa.mocks.resourcesManager.queueComponentGroupWrite(GROUP, () => new Promise<void>((resolve) => {
      finishWrite = () => {
        store.saveResource({ resource: { '@id': GROUP, '@type': 'ComponentGroup', 'componentPositions': [a, x, y] } })
        resolve()
      }
    }))

    const received = remote.receive({ '@id': GROUP, '@type': 'ComponentGroup', 'componentPositions': [a, x] }, '/page')
    await Promise.resolve()
    finishWrite()
    await received

    expect(stored(GROUP)?.componentPositions).toStrictEqual([a, x, y])
  })

  describe('a remote delete', () => {
    test('of a resource in the selection deselects it with a notice', async () => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old' })
      cwa.stack.value = [{ iri: DRAFT }, { iri: '/_/component_positions/p' }]

      await remote.receive({ '@id': DRAFT }, '/page')

      expect(stored(DRAFT)).toBeUndefined()
      expect(cwa.mocks.admin.emptyStack).toHaveBeenCalledOnce()
      expect(cwa.mocks.resourcesManager.addError).toHaveBeenCalledWith(expect.objectContaining({ detail: 'The component you had selected was removed by someone else.' }))
    })

    test('of the draft shown for a selected published component deselects it', async () => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old' })
      cwa.stack.value = [{ iri: LIVE }]
      cwa.shownVersion.value = DRAFT

      await remote.receive({ '@id': DRAFT }, '/page')

      expect(cwa.mocks.admin.emptyStack).toHaveBeenCalledOnce()
    })

    test.each([
      { source: { iri: DRAFT }, detail: 'The component being cloned was removed by someone else.' },
      { source: { iri: LIVE, move: { positionIri: DRAFT } }, detail: 'The component being moved was removed by someone else.' },
    ])('of the clone or move source ends the mode with a notice', async ({ source, detail }) => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old' })
      cloneMode.source.value = source

      await remote.receive({ '@id': DRAFT }, '/page')

      expect(cloneMode.end).toHaveBeenCalledOnce()
      expect(cwa.mocks.resourcesManager.addError).toHaveBeenCalledWith(expect.objectContaining({ detail }))
    })

    test('of a draft edited here moves the unsaved edits onto a new draft of the live resource, and the selection to the live resource', async () => {
      seed({ '@id': LIVE, '@type': 'Title', 'title': 'live', 'draftResource': DRAFT, '_metadata': { publishable: { published: true } } })
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old', 'publishedResource': LIVE, '_metadata': { publishable: { published: false } } })
      const { editor } = editorOn({ iri: DRAFT, field: 'title', hasLocalChange: () => true, localPatch: () => 'mine' })
      cwa.stack.value = [{ iri: DRAFT }]

      await remote.receive({ '@id': DRAFT }, '/page')

      expect(editor.discardLocal).toHaveBeenCalledOnce()
      expect(stored(DRAFT)).toBeUndefined()
      expect(cwa.mocks.resourcesManager.updateResource).toHaveBeenCalledWith({ endpoint: `${LIVE}?published=false`, data: { title: 'mine' }, requestCompleteFn: expect.any(Function) })
      expect(cwa.stack.value).toStrictEqual([{ iri: LIVE }])
      expect(toast.show).toHaveBeenCalledExactlyOnceWith({ tone: 'info', title: 'Draft deleted by someone else', description: 'You\'re now editing the live version. Your unsaved changes were saved to a new draft.' })
      expect(cwa.mocks.resourcesManager.addError).not.toHaveBeenCalled()
    })

    describe('of a draft someone else published, after the live update the bundle sends first', () => {
      const draft = { '@id': DRAFT, '@type': 'Title', 'title': 'saved', 'publishedAt': null, 'publishedResource': LIVE, 'componentPositions': [], '_metadata': { publishable: { published: false }, version: 3 } }
      const live = { '@id': LIVE, '@type': 'Title', 'title': 'live', 'publishedAt': '2026-01-01T00:00:00Z', 'draftResource': DRAFT, 'componentPositions': ['/_/component_positions/p'], '_metadata': { publishable: { published: true }, version: 1 } }
      const { draftResource: _, ...published } = { ...live, title: 'saved', publishedAt: '2026-02-01T00:00:00Z', _metadata: { publishable: { published: true }, version: 2, lastWrite: { clientId: 'other-tab', userId: '/_/users/2' } } }

      beforeEach(() => {
        seed(live)
        seed(draft)
      })

      test('says so in a notice, not as a problem, when it was selected', async () => {
        cwa.stack.value = [{ iri: DRAFT }]

        await remote.receive(published, '/page')
        await remote.receive({ '@id': DRAFT }, '/page')

        expect(cwa.mocks.admin.emptyStack).not.toHaveBeenCalled()
        expect(cwa.stack.value).toStrictEqual([{ iri: LIVE }])
        expect(toast.show).toHaveBeenCalledExactlyOnceWith({ tone: 'info', title: 'Draft published by someone else', description: undefined })
        expect(cwa.mocks.resourcesManager.addError).not.toHaveBeenCalled()
      })

      test.each([
        { answer: { '@id': '/component/titles/new-draft' }, tone: 'info', description: 'Your unsaved changes were saved to a new draft.' },
        { answer: undefined, tone: 'error', description: 'Your unsaved changes could not be saved.' },
      ])('moves the unsaved edits onto a new draft and says: $description', async ({ answer, tone, description }) => {
        cwa.mocks.resourcesManager.updateResource.mockResolvedValueOnce(answer)
        const { editor } = editorOn({ iri: DRAFT, field: 'title', hasLocalChange: () => true, hasUnsentChange: () => true, localPatch: () => 'mine' })

        await remote.receive(published, '/page')
        await remote.receive({ '@id': DRAFT }, '/page')

        expect(editor.conflict).not.toHaveBeenCalledWith(expect.objectContaining({ change: expect.anything() }))
        expect(cwa.mocks.resourcesManager.updateResource).toHaveBeenCalledWith({ endpoint: `${LIVE}?published=false`, data: { title: 'mine' }, requestCompleteFn: expect.any(Function) })
        expect(toast.show).toHaveBeenCalledExactlyOnceWith({ tone, title: 'Draft published by someone else', description })
        expect(cwa.mocks.resourcesManager.addError).not.toHaveBeenCalled()
      })

      test('a draft holding a save newer than what went live is still published: the selection follows to the live component, the newer save goes to a new draft, and the notice says so', async () => {
        seed({ ...draft, title: 'newer' })
        cwa.stack.value = [{ iri: DRAFT }]
        cwa.mocks.resourcesManager.updateResource.mockResolvedValueOnce({ '@id': '/component/titles/new-draft' })
        const { editor } = editorOn({ iri: DRAFT, field: 'title', hasLocalChange: () => false })

        await remote.receive(published, '/page')
        await remote.receive({ '@id': DRAFT }, '/page')

        expect(cwa.mocks.admin.emptyStack).not.toHaveBeenCalled()
        expect(cwa.stack.value).toStrictEqual([{ iri: LIVE }])
        expect(cwa.mocks.resourcesManager.updateResource).toHaveBeenCalledWith({ endpoint: `${LIVE}?published=false`, data: { title: 'newer' }, requestCompleteFn: expect.any(Function) })
        expect(editor.moveTo).toHaveBeenCalledWith(LIVE, '/component/titles/new-draft')
        expect(toast.show).toHaveBeenCalledExactlyOnceWith({ tone: 'info', title: 'Draft published by someone else', description: 'Your unsaved changes were saved to a new draft.' })
        expect(cwa.mocks.resourcesManager.addError).not.toHaveBeenCalled()
      })

      test('a newer save in a field no model holds (an app\'s own saver) is left to that saver: the selection still follows, and nothing is sent', async () => {
        seed({ ...draft, title: 'newer' })
        cwa.stack.value = [{ iri: DRAFT }]

        await remote.receive(published, '/page')
        await remote.receive({ '@id': DRAFT }, '/page')

        expect(cwa.stack.value).toStrictEqual([{ iri: LIVE }])
        expect(cwa.mocks.resourcesManager.updateResource).not.toHaveBeenCalled()
        expect(toast.show).toHaveBeenCalledExactlyOnceWith({ tone: 'info', title: 'Draft published by someone else', description: undefined })
      })

      test('a live update that does not publish (its publishedAt unchanged), then the draft deleted, is said to be deleted, and the selection follows to the live version', async () => {
        seed({ ...draft, title: 'newer' })
        cwa.stack.value = [{ iri: DRAFT }]

        await remote.receive({ ...live, _metadata: { publishable: { published: true }, version: 2 } }, '/page')
        await remote.receive({ '@id': DRAFT }, '/page')

        expect(cwa.mocks.admin.emptyStack).not.toHaveBeenCalled()
        expect(cwa.stack.value).toStrictEqual([{ iri: LIVE }])
        expect(toast.show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tone: 'info', title: 'Draft deleted by someone else' }))
        expect(cwa.mocks.resourcesManager.addError).not.toHaveBeenCalled()
      })

      test('a draft deleted instead, which leaves the live version as it was, is said to be deleted, not published', async () => {
        cwa.stack.value = [{ iri: DRAFT }]

        await remote.receive({ '@id': DRAFT }, '/page')

        expect(toast.show).toHaveBeenCalledExactlyOnceWith({ tone: 'info', title: 'Draft deleted by someone else', description: 'You\'re now editing the live version.' })
        expect(cwa.mocks.resourcesManager.addError).not.toHaveBeenCalled()
      })

      test('says nothing when it was neither selected nor being edited', async () => {
        await remote.receive(published, '/page')
        await remote.receive({ '@id': DRAFT }, '/page')

        expect(toast.show).not.toHaveBeenCalled()
      })
    })

    describe('of a draft that went live on its schedule, after the live version it became', () => {
      const draft = { '@id': DRAFT, '@type': 'Title', 'title': 'scheduled', 'publishedAt': '2026-02-01T00:00:00Z', 'publishedResource': LIVE, '_metadata': { publishable: { published: false, publishedAt: '2026-02-01T00:00:00Z' }, version: 3 } }
      const live = { '@id': LIVE, '@type': 'Title', 'title': 'live', 'publishedAt': '2026-01-01T00:00:00Z', 'draftResource': DRAFT, '_metadata': { publishable: { published: true }, version: 1 } }
      const { draftResource: _, ...wentLive } = { ...live, title: 'scheduled', publishedAt: '2026-02-01T00:00:00Z', _metadata: { publishable: { published: true }, version: 2 } }

      beforeEach(() => {
        seed(live)
        seed(draft)
      })

      test('keeps the selection, moving it to the live component, with no toast or error', async () => {
        cwa.stack.value = [{ iri: DRAFT }]

        await remote.receive(wentLive, '/page')
        await remote.receive({ '@id': DRAFT }, '/page', true)

        expect(cwa.mocks.admin.emptyStack).not.toHaveBeenCalled()
        expect(cwa.stack.value).toEqual([{ iri: LIVE }])
        expect(stored(DRAFT)).toBeUndefined()
        expect(stored(LIVE)?.title).toBe('scheduled')
        expect(toast.show).not.toHaveBeenCalled()
        expect(cwa.mocks.resourcesManager.addError).not.toHaveBeenCalled()
      })

      test('leaves unsaved typing in its field for the field\'s own save to send, never discarding or sending it here', async () => {
        const { editor } = editorOn({ iri: DRAFT, field: 'title', hasLocalChange: () => true, hasUnsentChange: () => true, localPatch: () => 'mine' })

        await remote.receive(wentLive, '/page')
        await remote.receive({ '@id': DRAFT }, '/page', true)

        expect(editor.discardLocal).not.toHaveBeenCalled()
        expect(cwa.mocks.resourcesManager.updateResource).not.toHaveBeenCalled()
        expect(toast.show).not.toHaveBeenCalled()
      })
    })

    test('of a draft clears a conflict its live resource\'s update raised on the draft\'s editor', async () => {
      seed({ '@id': LIVE, '@type': 'Title', 'title': 'live', 'draftResource': DRAFT, '_metadata': { publishable: { published: true } } })
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'saved', 'publishedResource': LIVE, '_metadata': { publishable: { published: false } } })
      const { held } = editorOn({ iri: DRAFT, field: 'title', hasLocalChange: () => true, hasUnsentChange: () => true, localPatch: () => 'mine' })
      await remote.receive({ '@id': LIVE, '@type': 'Title', 'title': 'theirs', 'draftResource': DRAFT, '_metadata': { publishable: { published: true }, lastWrite: { clientId: 'other-tab', userId: '/_/users/2' } } }, '/page')
      expect(held.value?.iri).toBe(DRAFT)

      await remote.receive({ '@id': DRAFT }, '/page')

      expect(held.value).toBeUndefined()
    })

    test('of a component edited here with no live version says the unsaved edits are lost', async () => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old' })
      const { editor } = editorOn({ iri: DRAFT, field: 'title', hasLocalChange: () => true, localPatch: () => 'mine' })

      await remote.receive({ '@id': DRAFT }, '/page')

      expect(editor.discardLocal).toHaveBeenCalledOnce()
      expect(cwa.mocks.resourcesManager.updateResource).not.toHaveBeenCalled()
      expect(cwa.mocks.resourcesManager.addError).toHaveBeenCalledWith(expect.objectContaining({ detail: 'The component you were editing was removed by someone else. Your unsaved changes could not be saved.' }))
    })

    test('is asked as cwa:remote:removed while the draft is still stored, and an answer above the module\'s notice runs in its place once the store has dropped it', async () => {
      seed({ '@id': LIVE, '@type': 'Title', 'title': 'live', 'draftResource': DRAFT, '_metadata': { publishable: { published: true } } })
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old', 'publishedResource': LIVE, '_metadata': { publishable: { published: false } } })
      cwa.stack.value = [{ iri: DRAFT }]
      editorOn({ iri: DRAFT, field: 'title', hasLocalChange: () => true, localPatch: () => 'mine' })
      const seen: unknown[] = []
      const after = vi.fn(async () => {
        seen.push(stored(DRAFT))
      })
      const answering = vi.fn(() => {
        seen.push(stored(DRAFT)?.title)
        return after
      })
      const silent = vi.fn()
      const removed = vi.fn()
      unregister.push(cwa.$cwa.events.on('cwa:remote:removed', silent, { priority: CWA_PRIORITY.OUTERMOST }))
      unregister.push(cwa.$cwa.events.on('cwa:remote:removed', answering))
      cwa.$cwa.events.on('cwa:remote:removed', removed)()

      await remote.receive({ '@id': DRAFT }, '/page')

      expect(answering).toHaveBeenCalledExactlyOnceWith({ iri: DRAFT, kind: 'draft', published: false, liveIri: LIVE, unsavedMoved: expect.any(Promise) })
      expect(await answering.mock.calls[0]![0].unsavedMoved).toBe(true)
      expect([silent.mock.calls.length, removed.mock.calls.length, after.mock.calls.length]).toEqual([1, 0, 1])
      expect(seen).toEqual(['old', undefined])
      expect(cwa.mocks.admin.emptyStack).not.toHaveBeenCalled()
      expect(cwa.mocks.resourcesManager.addError).not.toHaveBeenCalled()
    })

    test('a listener that answers with something other than a function still lets the unsaved typing go to a new draft', async () => {
      seed({ '@id': LIVE, '@type': 'Title', 'title': 'live', 'draftResource': DRAFT, '_metadata': { publishable: { published: true } } })
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old', 'publishedResource': LIVE, '_metadata': { publishable: { published: false } } })
      editorOn({ iri: DRAFT, field: 'title', hasLocalChange: () => true, localPatch: () => 'mine' })
      unregister.push(cwa.$cwa.events.on('cwa:remote:removed', (() => true) as never, { priority: CWA_PRIORITY.OUTERMOST }))

      await remote.receive({ '@id': DRAFT }, '/page')

      expect(cwa.mocks.resourcesManager.updateResource).toHaveBeenCalledWith(expect.objectContaining({ endpoint: `${LIVE}?published=false`, data: { title: 'mine' } }))
    })

    test('typing that starts while a listener is answering is carried to the new draft too', async () => {
      seed({ '@id': LIVE, '@type': 'Title', 'title': 'live', 'draftResource': DRAFT, '_metadata': { publishable: { published: true } } })
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old', 'publishedResource': LIVE, '_metadata': { publishable: { published: false } } })
      let typed = false
      const { editor } = editorOn({ iri: DRAFT, field: 'title', hasLocalChange: () => typed, localPatch: () => 'late' })
      unregister.push(cwa.$cwa.events.on('cwa:remote:removed', async () => {
        typed = true
        return undefined
      }, { priority: CWA_PRIORITY.OUTERMOST }))

      await remote.receive({ '@id': DRAFT }, '/page')

      expect(cwa.mocks.resourcesManager.updateResource).toHaveBeenCalledWith(expect.objectContaining({ endpoint: `${LIVE}?published=false`, data: { title: 'late' } }))
      expect(editor.discardLocal).toHaveBeenCalledOnce()
    })

    test('typing that was saved by its own field while a listener answered leaves nothing to carry, and the removal still finishes', async () => {
      seed({ '@id': LIVE, '@type': 'Title', 'title': 'live', 'draftResource': DRAFT, '_metadata': { publishable: { published: true } } })
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old', 'publishedResource': LIVE, '_metadata': { publishable: { published: false } } })
      let typed = true
      editorOn({ iri: DRAFT, field: 'title', hasLocalChange: () => typed, localPatch: () => 'mine' })
      const moved: unknown[] = []
      unregister.push(cwa.$cwa.events.on('cwa:remote:removed', async ({ unsavedMoved }) => {
        typed = false
        return async () => {
          moved.push(await unsavedMoved)
        }
      }, { priority: CWA_PRIORITY.OUTERMOST }))

      await remote.receive({ '@id': DRAFT }, '/page')

      expect(moved).toEqual([true])
      expect(cwa.mocks.resourcesManager.updateResource).not.toHaveBeenCalled()
    })

    test('of anything else only removes it', async () => {
      seed({ '@id': DRAFT, '@type': 'Title', 'title': 'old' })
      cwa.stack.value = [{ iri: '/component/titles/other' }]

      await remote.receive({ '@id': DRAFT }, '/page')

      expect(stored(DRAFT)).toBeUndefined()
      expect(cwa.mocks.admin.emptyStack).not.toHaveBeenCalled()
      expect(cwa.mocks.resourcesManager.addError).not.toHaveBeenCalled()
    })
  })
})
