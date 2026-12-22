// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, defineComponent, ref } from 'vue'
import type { Ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { useCwaFieldSaver } from '#cwa/composables/cwa-field-saver'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { editingCwa, realtimeHooks } from './realtime-harness'

const appCwa = vi.hoisted(() => ({ current: undefined as unknown }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => appCwa.current }))
vi.mock('#app/nuxt', () => ({ useNuxtApp: () => ({ vueApp: { _container: null } }) }))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/ComponentFocus.vue', () => ({
  default: { name: 'ComponentFocus', render: () => null },
}))

const LIVE = '/component/html_contents/live'
const DRAFT = '/component/html_contents/draft'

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
