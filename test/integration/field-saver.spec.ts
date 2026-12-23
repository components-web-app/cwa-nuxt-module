// @vitest-environment happy-dom
import { FetchError } from 'ofetch'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, defineComponent, ref } from 'vue'
import type { Ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { useCwaFieldSaver } from '#cwa/composables/cwa-field-saver'
import RemoteChangeConflict from '#cwa/templates/components/ui/RemoteChangeConflict.vue'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { findFailedFieldSaver } from '#cwa/resources/field-savers'
import FailedSaveToasts from '#cwa/templates/components/main/admin/header/_parts/FailedSaveToasts.vue'
import type { CwaToastOptions } from '#cwa/admin/toaster'
import { editingCwa, realtimeHooks } from './realtime-harness'
import { useCwaResourceModel } from '#cwa/composables/cwa-resource-model'
import { RemoteDeleting } from '#cwa/admin/realtime/remote-deleting'
import type Cwa from '#cwa/cwa'

const appCwa = vi.hoisted(() => ({ current: undefined as unknown }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => appCwa.current }))
vi.mock('#app/nuxt', () => ({ useNuxtApp: () => ({ vueApp: { _container: null } }) }))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/ComponentFocus.vue', () => ({
  default: { name: 'ComponentFocus', render: () => null },
}))
vi.mock('#build/cwa-config', () => ({ resourcesConfig: { HtmlContent: { name: 'Text' } } }))
vi.mock('#app/composables/router', () => ({ useRouter: () => ({ currentRoute: ref({ fullPath: '/' }), resolve: vi.fn(), push: vi.fn() }) }))
const toasts = vi.hoisted(() => ({ open: new Map<string, any>(), show: vi.fn(), dismiss: vi.fn() }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => toasts }))

const LIVE = '/component/html_contents/live'
const DRAFT = '/component/html_contents/draft'
const OTHER = '/component/titles/other'

const hooks = realtimeHooks()

async function settle() {
  await import('#cwa/admin/saving/field-states')
  await flushPromises()
}
const mounted: VueWrapper[] = []

const live = (version = 1): CwaResource => ({ '@id': LIVE, '@type': 'HtmlContent', 'html': '<p>Live</p>', '_metadata': { persisted: true, version, publishable: { published: true } } })
const draft = (version = 1, html = '<p>Draft</p>'): CwaResource => ({ '@id': DRAFT, '@type': 'HtmlContent', html, 'publishedResource': LIVE, '_metadata': { persisted: true, version, publishable: { published: false } } })

function editing({ seeded = [live(), draft()], selected = DRAFT }: { seeded?: CwaResource[], selected?: string } = {}) {
  const cwa = editingCwa({ isAdmin: hooks.editor(true) })
  appCwa.current = cwa.$cwa
  const log: string[] = []
  cwa.api.mockImplementation(async (path: string, { body }: { body: Record<string, unknown> }) => {
    log.push(`api ${path}`)
    return body.publishedAt ? { ...live(3), html: '<p>Typed</p>' } : undefined
  })
  seeded.forEach(resource => cwa.seed(resource))
  cwa.select(selected)
  return {
    ...cwa,
    log,
    publish: (iri = DRAFT) => cwa.resourcesManager.updateResource({ endpoint: iri, data: { publishedAt: 'now' } }),
    publishes: () => cwa.sent().filter(({ body }) => body?.publishedAt),
    stateAt: (iri: string) => cwa.store.current.byId[iri]?.fieldStates?.html,
  }
}

function editor(iri: Ref<string | undefined>, flush: () => Promise<CwaResource | false>, label?: string) {
  let saver!: ReturnType<typeof useCwaFieldSaver>
  const wrapper = mount(defineComponent({
    setup() {
      saver = useCwaFieldSaver(iri, 'html', { flush, label })
      return () => null
    },
  }))
  mounted.push(wrapper)
  return { saver, wrapper }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(async () => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  await vi.runOnlyPendingTimersAsync()
  vi.useRealTimers()
})

describe('useCwaFieldSaver, for an editor whose text the site\'s server saves to the API', () => {
  describe('busy, which an editor reads to stop new typing while the component is published', () => {
    test('is publishing from before the flush until the publish\'s answer is stored, then free', async () => {
      const page = editing()
      const seen: unknown[] = []
      const { saver } = editor(ref(DRAFT), async () => {
        seen.push(saver.busy.value)
        return draft(2, '<p>Typed</p>')
      })
      saver.pending()
      expect(saver.busy.value).toBe(false)
      const publishing = page.publish()
      expect(saver.busy.value).toBe('publishing')
      await publishing
      await settle()
      expect(seen).toEqual(['publishing'])
      expect(page.publishes()).toHaveLength(1)
      expect(saver.busy.value).toBe(false)
    })

    test('is free again when a flush that fails holds the publish, so the editor can answer Retry', async () => {
      const page = editing()
      const { saver } = editor(ref(DRAFT), async () => false)
      saver.pending()
      await page.publish()
      await settle()
      expect(page.publishes()).toHaveLength(0)
      expect(saver.busy.value).toBe(false)
    })
  })

  describe('Publish with typing the server has not saved yet', () => {
    test('asks the server to save first, then publishes with the version that save answered with', async () => {
      const page = editing()
      const flush = vi.fn(async () => {
        page.log.push('flush')
        return draft(2, '<p>Typed</p>')
      })
      const { saver } = editor(ref(DRAFT), flush)
      saver.pending()

      expect(await page.publish()).toMatchObject({ '@id': LIVE })
      expect(page.log).toEqual(['flush', `api ${DRAFT}`])
      expect(page.publishes()).toMatchObject([{ path: DRAFT, ifMatch: '"2"' }])
    })

    test('a flush answering false sends no publish', async () => {
      const page = editing()
      const { saver } = editor(ref(DRAFT), async () => false)
      saver.pending()

      expect(await page.publish()).toBeUndefined()
      expect(page.publishes()).toEqual([])
    })

    test('a flush that does not answer within 10 seconds sends no publish', async () => {
      const page = editing()
      const flush = vi.fn(() => new Promise<CwaResource | false>(() => {}))
      const { saver } = editor(ref(DRAFT), flush)
      saver.pending()

      const publishing = page.publish()
      await vi.advanceTimersByTimeAsync(9_999)
      expect(page.publishes()).toEqual([])
      await vi.advanceTimersByTimeAsync(1)

      expect(await publishing).toBeUndefined()
      expect(flush).toHaveBeenCalledOnce()
      expect(page.publishes()).toEqual([])
    })

    test('Delete\'s wait for a flush that does not answer ends after 10 seconds, so the editor is free again (#858)', async () => {
      const page = editing()
      const { saver } = editor(ref(DRAFT), () => new Promise<CwaResource | false>(() => {}))
      saver.pending()

      const release = page.resourcesManager.holdEdits(DRAFT, 'deleting')
      const deleting = page.resourcesManager.settleAll(DRAFT).then(release)
      await vi.advanceTimersByTimeAsync(9_999)
      expect(saver.busy.value).toBe('deleting')
      await vi.advanceTimersByTimeAsync(1)
      await deleting

      expect(saver.busy.value).toBe(false)
    })

    test('another window deleting the component never reaches a server-saved editor, whose server already holds every window through that window\'s own deleting hold, while a model field says so (#858)', async () => {
      const page = editing()
      const { saver } = editor(ref(DRAFT), async () => draft())
      let model!: ReturnType<typeof useCwaResourceModel<string>>
      mounted.push(mount(defineComponent({
        setup() {
          model = useCwaResourceModel<string>(ref(DRAFT), 'html')
          return () => null
        },
      })))

      new RemoteDeleting(page.$cwa as unknown as Cwa).receive(LIVE, {})

      expect(model.busy.value).toBe('beingDeleted')
      expect(saver.busy.value).toBe(false)
    })

    test('this window\'s own Publish taken after another window\'s delete is what both a server-saved editor and a model field see, and the delete shows again once it is released (#858)', async () => {
      const page = editing()
      const { saver } = editor(ref(DRAFT), async () => draft())
      let model!: ReturnType<typeof useCwaResourceModel<string>>
      mounted.push(mount(defineComponent({
        setup() {
          model = useCwaResourceModel<string>(ref(DRAFT), 'html')
          return () => null
        },
      })))
      new RemoteDeleting(page.$cwa as unknown as Cwa).receive(LIVE, {})

      const release = page.resourcesManager.holdEdits(DRAFT, 'publishing')
      const held = [saver.busy.value, model.busy.value]
      release()

      expect([held, saver.busy.value, model.busy.value]).toEqual([['publishing', 'publishing'], false, 'beingDeleted'])
    })

    test('a flush that throws sends no publish', async () => {
      const page = editing()
      const { saver } = editor(ref(DRAFT), async () => {
        throw new Error('Hocuspocus is unreachable')
      })
      saver.pending()

      expect(await page.publish()).toBeUndefined()
      expect(page.publishes()).toEqual([])
    })

    test('is not flushed once saved, and publishes straight away', async () => {
      const page = editing()
      const flush = vi.fn(async () => draft(2))
      const { saver } = editor(ref(DRAFT), flush)
      saver.pending()
      saver.saved(draft(2))

      expect(await page.publish()).toMatchObject({ '@id': LIVE })
      expect(flush).not.toHaveBeenCalled()
      expect(page.publishes()).toMatchObject([{ ifMatch: '"2"' }])
    })

    test('a save that failed stops a later Publish until it is saved, and is not flushed', async () => {
      const page = editing()
      const flush = vi.fn(async () => draft(2))
      const { saver } = editor(ref(DRAFT), flush)
      saver.pending()
      saver.failed('The server could not save it.')
      await settle()

      expect(await page.publish()).toBeUndefined()
      expect(flush).not.toHaveBeenCalled()
      expect(page.publishes()).toEqual([])

      saver.saved(draft(2))
      await settle()
      expect(await page.publish()).toMatchObject({ '@id': LIVE })
    })
  })

  describe('leaving the page and the admin header\'s links, which send every waiting save', () => {
    test('ask the server to save while it is pending', async () => {
      const page = editing()
      const flush = vi.fn(async () => draft(2))
      const { saver } = editor(ref(DRAFT), flush)
      saver.pending()

      await page.resourcesManager.flushPendingUpdates()

      expect(flush).toHaveBeenCalledOnce()
      expect(page.store.current.byId[DRAFT]?.data?._metadata?.version).toBe(2)
    })

    test.each([
      ['before anything is typed', () => {}],
      ['once saved', (saver: ReturnType<typeof useCwaFieldSaver>) => {
        saver.pending()
        saver.saved()
      }],
      ['once failed', (saver: ReturnType<typeof useCwaFieldSaver>) => {
        saver.pending()
        saver.failed('Not saved')
      }],
    ])('ask nothing %s', async (_name, act) => {
      const page = editing()
      const flush = vi.fn(async () => draft(2))
      const { saver } = editor(ref(DRAFT), flush)
      act(saver)

      await page.resourcesManager.flushPendingUpdates()

      expect(flush).not.toHaveBeenCalled()
    })
  })

  describe('its save state, which the bar status, tab badge and outline read', () => {
    test('is pending, then saving, then saved', async () => {
      const page = editing()
      const { saver } = editor(ref(DRAFT), async () => false)
      saver.pending()
      await settle()
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'pending', waiting: true })

      saver.saving()
      await settle()
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'saving' })

      saver.saved()
      await settle()
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'saved', waiting: false })
    })

    test('a failure is an error with its message', async () => {
      const page = editing()
      const { saver } = editor(ref(DRAFT), async () => false)
      saver.pending()
      saver.saving()
      saver.failed('Hocuspocus could not reach the API.')
      await settle()

      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'error', waiting: false, error: { message: 'Hocuspocus could not reach the API.' } })
    })

    test('saving reported again while it saves is the same save, so one saved ends it', async () => {
      const page = editing()
      const { saver } = editor(ref(DRAFT), async () => false)
      saver.pending()
      saver.saving()
      saver.saving()
      saver.saved()
      await settle()

      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'saved' })
    })
  })

  describe('before its IRI is known', () => {
    test('writes no save state and holds no Publish, and typing reported then is flushed once the IRI arrives', async () => {
      const page = editing()
      const iri = ref<string | undefined>(undefined)
      const flush = vi.fn(async () => draft(2))
      const { saver } = editor(iri, flush)
      saver.pending()
      saver.saving()
      await settle()

      expect(Object.values(page.store.current.byId).some(resource => resource?.fieldStates)).toBe(false)
      await page.resourcesManager.flushPendingUpdates()
      expect(flush).not.toHaveBeenCalled()

      iri.value = DRAFT
      expect(await page.publish()).toMatchObject({ '@id': LIVE })
      expect(flush).toHaveBeenCalledOnce()
    })
  })

  describe('a draft the server made', () => {
    test('saved(resource) stores it, so the selection moves to it with no Mercure message', async () => {
      const page = editing({ seeded: [live()], selected: LIVE })
      const { saver } = editor(ref(LIVE), async () => false)
      saver.pending()
      saver.saving()
      saver.saved(draft(1, '<p>Typed</p>'))
      await settle()

      expect(page.store.current.byId[DRAFT]?.data?.html).toBe('<p>Typed</p>')
      expect(page.resourceStackManager.currentIri.value).toBe(DRAFT)
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'saved' })
      expect(page.stateAt(LIVE)).toBeUndefined()
    })

    test('a flush\'s answer is stored before the publish, so the draft it made is published', async () => {
      const page = editing({ seeded: [live()], selected: LIVE })
      const { saver } = editor(ref(LIVE), async () => draft(1, '<p>Typed</p>'))
      saver.pending()

      await page.resourcesManager.flushPendingUpdates()

      expect(page.resourceStackManager.currentIri.value).toBe(DRAFT)
    })
  })

  describe('an editor that has no IRI for a moment while its first save\'s draft is stored', () => {
    function besideTheDraft(page: ReturnType<typeof editing>, propsIri: { value: string }) {
      return computed(() => {
        const draftIri = page.store.findDraftComponentIri(propsIri.value) ?? propsIri.value
        return draftIri === propsIri.value ? propsIri.value : undefined
      })
    }

    test('records the save as saved, so no field shows Saving… for good', async () => {
      const page = editing({ seeded: [live()], selected: LIVE })
      const propsIri = ref(LIVE)
      const { saver } = editor(besideTheDraft(page, propsIri), async () => false)
      saver.pending()
      saver.saving()
      await settle()
      saver.saved(draft(1, '<p>A</p>'))
      await settle()
      propsIri.value = DRAFT
      await settle()
      saver.pending()
      saver.saving()
      saver.saved(draft(2, '<p>AB</p>'))
      await vi.advanceTimersByTimeAsync(5000)

      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'saved' })
      expect(page.stateAt(LIVE)).not.toMatchObject({ status: 'saving' })
    })

    test('a save in flight when the IRI goes leaves no Saving… behind, and the IRI it comes back as shows its save', async () => {
      const page = editing({ seeded: [live(), draft(1, '<p>A</p>')], selected: LIVE })
      const iri = ref<string | undefined>(LIVE)
      const { saver } = editor(iri, async () => false)
      saver.pending()
      saver.saving()
      await settle()
      iri.value = undefined
      await settle()

      expect(page.stateAt(LIVE)).toBeUndefined()

      iri.value = DRAFT
      saver.saved(draft(2, '<p>AB</p>'))
      await vi.advanceTimersByTimeAsync(5000)

      expect(page.stateAt(LIVE)).toBeUndefined()
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'saved' })
    })
  })

  describe('a save the server made into the live version, which the API answered with a new draft', () => {
    test('moves the selection off the published version onto the new draft, so the field can be edited again', async () => {
      const page = editing({ seeded: [live()], selected: LIVE })
      await settle()
      page.resourceStackManager.forcePublishedVersion.value = true
      await settle()
      const { saver } = editor(ref(LIVE), async () => false)
      saver.pending()
      saver.saving()
      saver.saved(draft(2, '<p>Typed by someone else</p>'))
      await settle()

      expect(page.resourceStackManager.currentIri.value).toBe(DRAFT)
    })

    test('leaves a selection of another component as it is', async () => {
      const OTHER = '/component/html_contents/other'
      const page = editing({ seeded: [live(), { ...live(), '@id': OTHER }], selected: OTHER })
      await settle()
      page.resourceStackManager.forcePublishedVersion.value = true
      await settle()
      const { saver } = editor(ref(LIVE), async () => false)
      saver.pending()
      saver.saving()
      saver.saved(draft(2, '<p>Typed by someone else</p>'))
      await settle()

      expect(page.resourceStackManager.forcePublishedVersion.value).toBe(true)
    })
  })

  describe('when its IRI changes', () => {
    test('the pending registration and the save state move to the new IRI', async () => {
      const page = editing()
      const iri = ref<string | undefined>(LIVE)
      const flush = vi.fn(async () => draft(2))
      const { saver } = editor(iri, flush)
      saver.pending()
      await settle()
      expect(page.stateAt(LIVE)).toMatchObject({ status: 'pending' })

      iri.value = DRAFT
      await settle()

      expect(page.stateAt(LIVE)).toBeUndefined()
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'pending', waiting: true })
      expect(await page.publish()).toMatchObject({ '@id': LIVE })
      expect(flush).toHaveBeenCalledOnce()
      expect(page.publishes()).toMatchObject([{ ifMatch: '"2"' }])
    })

    test('a saving state still ends as saved at the new IRI', async () => {
      const page = editing()
      const iri = ref<string | undefined>(LIVE)
      const { saver } = editor(iri, async () => false)
      saver.pending()
      saver.saving()
      iri.value = DRAFT
      saver.saved()
      await settle()

      expect(page.stateAt(LIVE)).toBeUndefined()
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'saved' })
    })

    test('Publish of a draft never waits for a saver on the published version\'s IRI', async () => {
      const page = editing()
      const flush = vi.fn(async () => live(2))
      const { saver } = editor(ref(LIVE), flush)
      saver.pending()

      expect(await page.publish(DRAFT)).toMatchObject({ '@id': LIVE })
      expect(flush).not.toHaveBeenCalled()
    })
  })

  describe('a stored version changed from outside while this admin has typing the server has not saved (conflict)', () => {
    const SAM = { id: '/_/users/sam', name: 'Sam', isSelf: false }

    function inConflict(iri: Ref<string | undefined> = ref(DRAFT)) {
      const page = editing()
      const flush = vi.fn(async () => draft(2))
      const keepMine = vi.fn()
      const loadNew = vi.fn()
      const { saver, wrapper } = editor(iri, flush, 'Body')
      saver.pending()
      saver.conflict({ user: SAM, value: '<p>Restored</p>', keepMine, loadNew })
      return { page, flush, keepMine, loadNew, saver, wrapper }
    }

    test('shows the field as in conflict, holding who changed it and their version', async () => {
      const { page, saver } = inConflict()
      await settle()

      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'conflict', held: { user: { id: SAM.id, name: 'Sam' }, value: '<p>Restored</p>' } })
      expect(saver.remoteChange.value).toMatchObject({ user: SAM, name: 'Sam', value: '<p>Restored</p>' })
    })

    test('Use theirs runs loadNew and clears the conflict', async () => {
      const { page, saver, keepMine, loadNew } = inConflict()
      await settle()
      saver.remoteChange.value!.accept()
      await settle()

      expect(loadNew).toHaveBeenCalledOnce()
      expect(keepMine).not.toHaveBeenCalled()
      expect(saver.remoteChange.value).toBeUndefined()
      expect(page.stateAt(DRAFT)).not.toMatchObject({ status: 'conflict' })
    })

    test('Keep mine runs keepMine and clears the conflict, so the typing is flushed again', async () => {
      const { page, saver, keepMine, loadNew, flush } = inConflict()
      await settle()
      await saver.remoteChange.value!.keep()
      await settle()

      expect(keepMine).toHaveBeenCalledOnce()
      expect(loadNew).not.toHaveBeenCalled()
      expect(saver.remoteChange.value).toBeUndefined()
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'pending' })
      await page.resourcesManager.flushPendingUpdates()
      expect(flush).toHaveBeenCalledOnce()
    })

    test('a Keep mine that fails shows the field as not saved, with Retry running keepMine again, and raises no unhandled rejection', async () => {
      vi.useRealTimers()
      const unhandled = vi.fn()
      process.on('unhandledRejection', unhandled)
      try {
        const { page, saver, keepMine } = inConflict()
        keepMine.mockRejectedValueOnce(new Error('The server refused your version.'))
        await settle()
        void saver.remoteChange.value!.keep()
        await settle()
        await new Promise(resolve => setTimeout(resolve))

        expect(unhandled).not.toHaveBeenCalled()
        expect(saver.remoteChange.value).toBeUndefined()
        expect(page.stateAt(DRAFT)).toMatchObject({ status: 'error', error: { message: 'The server refused your version.' } })
        const failure = findFailedFieldSaver(page.$cwa as never, DRAFT, 'html')?.failure
        expect(failure?.retry).toBeTypeOf('function')

        failure!.retry!()
        await settle()
        expect(keepMine).toHaveBeenCalledTimes(2)
      }
      finally {
        process.off('unhandledRejection', unhandled)
        vi.useFakeTimers()
      }
    })

    test('a Keep mine that fails with a request error says the version could not be saved, never the request\'s method and address', async () => {
      vi.useRealTimers()
      try {
        const { page, saver, keepMine } = inConflict()
        keepMine.mockRejectedValueOnce(new FetchError('[PATCH] "https://api.test/_api/component/html_contents/1": 500 Internal Server Error'))
        await settle()
        void saver.remoteChange.value!.keep()
        await settle()
        await new Promise(resolve => setTimeout(resolve))

        expect(page.stateAt(DRAFT)).toMatchObject({ status: 'error', error: { message: 'Your version could not be saved.' } })
      }
      finally {
        vi.useFakeTimers()
      }
    })

    test('resolved() clears it from the editor\'s side', async () => {
      const { page, saver, keepMine, loadNew } = inConflict()
      await settle()
      saver.resolved()
      await settle()

      expect(saver.remoteChange.value).toBeUndefined()
      expect(page.stateAt(DRAFT)).not.toMatchObject({ status: 'conflict' })
      expect(keepMine).not.toHaveBeenCalled()
      expect(loadNew).not.toHaveBeenCalled()
    })

    test('a second conflict replaces the first, whose answers then do nothing', async () => {
      const { page, saver, keepMine, loadNew } = inConflict()
      const first = saver.remoteChange.value!
      const loadSecond = vi.fn()
      saver.conflict({ value: '<p>Edited by the API</p>', keepMine: vi.fn(), loadNew: loadSecond })
      await settle()

      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'conflict', held: { value: '<p>Edited by the API</p>' } })
      expect(saver.remoteChange.value).toMatchObject({ name: 'Someone', value: '<p>Edited by the API</p>' })
      first.accept()
      await first.keep()
      await settle()
      expect(loadNew).not.toHaveBeenCalled()
      expect(keepMine).not.toHaveBeenCalled()
      expect(saver.remoteChange.value).toMatchObject({ value: '<p>Edited by the API</p>' })
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'conflict' })

      saver.remoteChange.value!.accept()
      expect(loadSecond).toHaveBeenCalledOnce()
    })

    test('Publish is not sent and the editor is not flushed until it is answered', async () => {
      const { page, saver, flush } = inConflict()
      await settle()

      expect(await page.publish()).toBeUndefined()
      expect(flush).not.toHaveBeenCalled()
      expect(page.publishes()).toEqual([])

      saver.remoteChange.value!.accept()
      saver.saved(draft(2))
      await settle()
      expect(await page.publish()).toMatchObject({ '@id': LIVE })
    })

    test('leaving the page and the header\'s links do not flush it', async () => {
      const { page, flush } = inConflict()
      await settle()

      await page.resourcesManager.flushPendingUpdates()

      expect(flush).not.toHaveBeenCalled()
    })

    test('the server\'s saves of everyone\'s typing go on: saving and saved store the answer and leave the conflict open', async () => {
      const { page, saver } = inConflict()
      await settle()
      saver.saving()
      await settle()
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'conflict', held: { value: '<p>Restored</p>' } })

      saver.saved(draft(3, '<p>Restored, and typed by Sam</p>'))
      await settle()

      expect(page.store.current.byId[DRAFT]?.data?.html).toBe('<p>Restored, and typed by Sam</p>')
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'conflict', held: { user: { id: SAM.id, name: 'Sam' }, value: '<p>Restored</p>' } })
      expect(saver.remoteChange.value).toMatchObject({ value: '<p>Restored</p>' })
      expect(await page.publish()).toBeUndefined()
    })

    test('typing reported during it keeps the conflict and registers no flush until it is answered', async () => {
      const { page, saver, flush } = inConflict()
      saver.saved(draft(2))
      saver.pending()
      await settle()

      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'conflict' })
      await page.resourcesManager.flushPendingUpdates()
      expect(flush).not.toHaveBeenCalled()

      saver.resolved()
      await page.resourcesManager.flushPendingUpdates()
      expect(flush).toHaveBeenCalledOnce()
    })

    test('renders in CwaUiRemoteChangeConflict, whose buttons answer it the same way', async () => {
      const { saver, keepMine, loadNew } = inConflict()
      const shown = mount(RemoteChangeConflict, { props: { change: saver.remoteChange.value! } })
      mounted.push(shown)

      expect(shown.text()).toContain('Sam changed this')
      await shown.get('[data-testid="remote-change-keep"]').trigger('click')
      await settle()
      expect(keepMine).toHaveBeenCalledOnce()
      expect(saver.remoteChange.value).toBeUndefined()

      saver.conflict({ user: SAM, value: '<p>Again</p>', keepMine, loadNew })
      await shown.setProps({ change: saver.remoteChange.value! })
      await shown.get('[data-testid="remote-change-accept"]').trigger('click')
      expect(loadNew).toHaveBeenCalledOnce()
      expect(saver.remoteChange.value).toBeUndefined()
    })

    test('moves with its IRI', async () => {
      const iri = ref<string | undefined>(LIVE)
      const { page, saver, loadNew } = inConflict(iri)
      await settle()
      iri.value = DRAFT
      await settle()

      expect(page.stateAt(LIVE)).toBeUndefined()
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'conflict', held: { value: '<p>Restored</p>' } })
      saver.remoteChange.value!.accept()
      await settle()
      expect(loadNew).toHaveBeenCalledOnce()
      expect(page.stateAt(DRAFT)).not.toMatchObject({ status: 'conflict' })
    })

    test('is released when the editor unmounts, so Publish is no longer held', async () => {
      const { page, wrapper, flush, saver } = inConflict()
      await settle()
      wrapper.unmount()
      mounted.splice(mounted.indexOf(wrapper), 1)
      await settle()

      expect(page.stateAt(DRAFT)).toBeUndefined()
      expect(saver.remoteChange.value).toBeUndefined()
      expect(await page.publish()).toMatchObject({ '@id': LIVE })
      expect(flush).not.toHaveBeenCalled()
    })
  })

  describe('a failure while the bar shows another resource raises the failed-save toast, as a field model\'s does', () => {
    const toastOf = () => toasts.open.get(`cwa-save-failed-${DRAFT}`) as CwaToastOptions | undefined
    const action = (label: string) => toastOf()?.actions?.find(each => each.label === label)

    function withToasts(page: ReturnType<typeof editing>) {
      Object.assign(page.$cwa.resources as object, { isIriPublishableEquivalent: (a: string, b: string) => page.store.isIriPublishableEquivalent(a, b) })
      toasts.show.mockImplementation((options: CwaToastOptions) => toasts.open.set(options.id!, options))
      toasts.dismiss.mockImplementation((id: string) => toasts.open.delete(id))
      mounted.push(mount(FailedSaveToasts))
    }

    beforeEach(() => {
      toasts.open.clear()
    })

    test('a failure while another component is selected raises one toast naming the saver\'s label, whose Retry runs the saver\'s retry', async () => {
      const page = editing({ selected: OTHER })
      withToasts(page)
      const retry = vi.fn()
      const { saver } = editor(ref(DRAFT), async () => false, 'Body')
      saver.pending()
      saver.saving()
      saver.failed('Hocuspocus could not reach the API.', retry)
      await settle()

      expect(toastOf()).toMatchObject({ tone: 'error', description: 'Your last edit to Body wasn\'t saved.' })
      action('Retry')!.onClick()
      expect(retry).toHaveBeenCalledOnce()
    })

    test('a saver with no label is named by its field', async () => {
      const page = editing({ selected: OTHER })
      withToasts(page)
      const { saver } = editor(ref(DRAFT), async () => false)
      saver.failed('Not saved')
      await settle()

      expect(toastOf()?.description).toBe('Your last edit to html wasn\'t saved.')
    })

    test('a failure with no retry offers Reset but no Retry, and Reset clears the error', async () => {
      const page = editing({ selected: OTHER })
      withToasts(page)
      const { saver } = editor(ref(DRAFT), async () => false, 'Body')
      saver.failed('Not saved')
      await settle()

      expect(toastOf()?.actions?.map(each => each.label)).not.toContain('Retry')
      action('Reset')!.onClick()
      await settle()
      expect(page.stateAt(DRAFT)).toBeUndefined()
      expect(toastOf()).toBeUndefined()
    })

    test('the toast goes once a later save of the field succeeds', async () => {
      const page = editing({ selected: OTHER })
      withToasts(page)
      const { saver } = editor(ref(DRAFT), async () => false, 'Body')
      saver.failed('Not saved', vi.fn())
      await settle()
      expect(toastOf()).toBeDefined()

      saver.pending()
      saver.saving()
      saver.saved()
      await settle()

      expect(toastOf()).toBeUndefined()
    })

    test('no toast while the bar shows the resource, its live version included, and deselecting it raises one', async () => {
      const page = editing({ selected: LIVE })
      withToasts(page)
      const { saver } = editor(ref(DRAFT), async () => false, 'Body')
      saver.failed('Not saved', vi.fn())
      await settle()
      expect(toastOf()).toBeUndefined()

      page.select(OTHER)
      await settle()

      expect(toastOf()).toMatchObject({ description: 'Your last edit to Body wasn\'t saved.' })
    })

    test('a failure still shown when its editor unmounts, as Done unmounts it, stays not saved with its toast, whose Retry and Reset still work', async () => {
      const page = editing({ selected: OTHER })
      withToasts(page)
      const retry = vi.fn()
      const { saver, wrapper } = editor(ref(DRAFT), async () => false, 'Body')
      saver.pending()
      saver.saving()
      saver.failed('Not saved', retry)
      await settle()

      wrapper.unmount()
      mounted.splice(mounted.indexOf(wrapper), 1)
      await settle()

      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'error' })
      expect(toastOf()).toMatchObject({ description: 'Your last edit to Body wasn\'t saved.' })
      action('Retry')!.onClick()
      expect(retry).toHaveBeenCalledOnce()
      action('Reset')!.onClick()
      await settle()
      expect(page.stateAt(DRAFT)).toBeUndefined()
      expect(toastOf()).toBeUndefined()
    })

    test('after its editor unmounts, a Retry that answers with the saved resource stores it and ends the failure and its toast, and one that answers false keeps both', async () => {
      const page = editing({ selected: OTHER })
      withToasts(page)
      const answers: (CwaResource | false)[] = [false, draft(2, '<p>Saved</p>')]
      const { saver, wrapper } = editor(ref(DRAFT), async () => false, 'Body')
      saver.failed('Not saved', async () => answers.shift()!)
      await settle()
      wrapper.unmount()
      mounted.splice(mounted.indexOf(wrapper), 1)
      await settle()

      action('Retry')!.onClick()
      await settle()
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'error' })
      expect(toastOf()).toBeDefined()

      action('Retry')!.onClick()
      await settle()
      expect(page.stateAt(DRAFT)).toBeUndefined()
      expect(toastOf()).toBeUndefined()
      expect(page.store.current.byId[DRAFT]?.data).toMatchObject({ html: '<p>Saved</p>', _metadata: { version: 2 } })
    })

    test('after its editor unmounts, the saver ignores pending, saving, saved and failed, so only Retry\'s answer ends the failure', async () => {
      const page = editing({ selected: OTHER })
      withToasts(page)
      let answer: CwaResource | false = false
      const { saver, wrapper } = editor(ref(DRAFT), async () => false, 'Body')
      saver.failed('Not saved', async () => answer)
      await settle()
      wrapper.unmount()
      mounted.splice(mounted.indexOf(wrapper), 1)
      await settle()

      saver.pending()
      saver.saving()
      saver.failed('Still not saved', vi.fn())
      action('Retry')!.onClick()
      await settle()
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'error' })
      expect(toastOf()).toBeDefined()

      answer = draft(2, '<p>Saved</p>')
      saver.saved(answer)
      action('Retry')!.onClick()
      await settle()
      expect(page.stateAt(DRAFT)).toBeUndefined()
      expect(toastOf()).toBeUndefined()
    })
  })

  describe('once its editor unmounts', () => {
    test('it is never flushed, never holds Publish and leaves no state', async () => {
      const page = editing()
      const flush = vi.fn(async () => false as const)
      const { saver, wrapper } = editor(ref(DRAFT), flush)
      saver.pending()
      saver.saving()
      saver.failed('Not saved')
      saver.pending()
      await settle()
      expect(page.stateAt(DRAFT)).toBeDefined()

      wrapper.unmount()
      mounted.splice(0)
      await settle()

      expect(page.stateAt(DRAFT)).toBeUndefined()
      await page.resourcesManager.flushPendingUpdates()
      expect(await page.publish()).toMatchObject({ '@id': LIVE })
      expect(flush).not.toHaveBeenCalled()
    })

    test('mid-save, the editor that mounts in its place ends its own save as saved', async () => {
      const page = editing()
      const first = editor(ref(DRAFT), async () => false)
      first.saver.pending()
      first.saver.saving()
      first.wrapper.unmount()
      mounted.splice(mounted.indexOf(first.wrapper), 1)

      const { saver } = editor(ref(DRAFT), async () => false)
      saver.pending()
      saver.saving()
      saver.saved()
      await settle()

      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'saved' })
    })
  })
})
