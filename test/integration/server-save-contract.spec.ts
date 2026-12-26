// @vitest-environment happy-dom
import { FetchError } from 'ofetch'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, nextTick, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { findConflictedFieldSaver, findFailedFieldSaver } from '#cwa/resources/field-savers'
import FailedSaveToasts from '#cwa/templates/components/main/admin/header/_parts/FailedSaveToasts.vue'
import type { CwaToastOptions } from '#cwa/admin/toaster'
import TestEditor from '../../playground/app/components/TestEditor.vue'
import { editingCwa, realtimeHooks } from './realtime-harness'
import type { CwaEvents } from '#cwa/events/cwa-events'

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
const SAVE_DELAY = 250
const SAM = '/_/users/sam'

const hooks = realtimeHooks()
const mounted: VueWrapper[] = []

const live = (version = 1, html = '<p>Live</p>'): CwaResource => ({ '@id': LIVE, '@type': 'HtmlContent', html, '_metadata': { persisted: true, version, publishable: { published: true } } })
const draft = (version = 1, html = '<p>Draft</p>', lastWrite?: object): CwaResource => ({ '@id': DRAFT, '@type': 'HtmlContent', html, 'publishedResource': LIVE, '_metadata': { persisted: true, version, publishable: { published: false }, ...(lastWrite && { lastWrite }) } })

type Gate = { hold: Promise<void> | 'never', fail?: boolean }

function contract({ seeded = [live(), draft()], selected = DRAFT, realtime = false }: { seeded?: CwaResource[], selected?: string, realtime?: boolean } = {}) {
  const page = editingCwa({ isAdmin: hooks.editor(true), realtime })
  appCwa.current = page.$cwa
  Object.assign(page.$cwa.resources as object, {
    findPublishedComponentIri: (iri: string) => computed(() => {
      const published = page.store.current.byId[iri]?.data?.publishedResource
      return typeof published === 'string' ? published : iri
    }),
    isNewResource: (iri: string) => iri === '__new__',
    isIriPublishableEquivalent: (a: string, b: string) => page.store.isIriPublishableEquivalent(a, b),
  })
  const calls: string[] = []
  const gates: Gate[] = []
  const versionAt = (iri: string) => page.store.current.byId[iri]?.data?._metadata?.version
  page.api.mockImplementation(async (path: string, { method, body, headers }: { method: string, body: Record<string, unknown>, headers: Record<string, string> }) => {
    const iri = path.split('?')[0] as string
    if (method === 'PATCH' && body.publishedAt) {
      calls.push(`publish ${path} If-Match ${headers['If-Match']} stored v${versionAt(iri)} busy=${page.resourcesManager.isBusy(iri)}`)
      return live((versionAt(LIVE) ?? 0) + 1, page.store.current.byId[iri]?.data?.html)
    }
    if (method === 'DELETE') {
      calls.push(`delete ${path} If-Match ${headers['If-Match']} stored v${versionAt(iri)}`)
      return undefined
    }
    calls.push(`server save ${path} ${body.html} busy=${page.resourcesManager.isBusy(iri)}`)
    const gate = gates.shift()
    if (gate?.hold === 'never') {
      await new Promise(() => {})
    }
    await gate?.hold
    if (gate?.fail) {
      throw new FetchError('The server could not save it.')
    }
    const version = (versionAt(iri) ?? 0) + 1
    const answer = iri === LIVE && !page.store.current.byId[DRAFT] ? draft(version, body.html as string) : { ...draft(version, body.html as string), '@id': iri }
    calls.push(`server answered ${answer['@id']} v${version}`)
    return answer
  })
  seeded.forEach(resource => page.seed(resource))
  page.select(selected)

  function editor(iri = DRAFT) {
    const wrapper = mount(TestEditor, { props: { iri, field: 'html', transport: 'saver', saveDelay: SAVE_DELAY, label: 'Body' }, attachTo: document.body })
    mounted.push(wrapper)
    return wrapper
  }

  async function type(wrapper: VueWrapper, html: string) {
    const element = editorEl(wrapper).element as HTMLElement
    element.innerHTML = html
    element.dispatchEvent(new Event('input'))
    await settle()
  }

  return {
    ...page,
    calls,
    editor,
    type,
    stateAt: (iri: string) => page.store.current.byId[iri]?.fieldStates?.html,
    publish: (iri = DRAFT) => page.resourcesManager.updateResource({ endpoint: iri, data: { publishedAt: 'now' } }),
    holdServer(gate: Partial<Gate> = {}) {
      let open!: () => void
      const hold = new Promise<void>((resolve) => {
        open = resolve
      })
      gates.push({ hold, ...gate })
      return open
    },
    failServer() {
      gates.push({ hold: Promise.resolve(), fail: true })
    },
    neverAnswer() {
      gates.push({ hold: 'never' })
    },
  }
}

async function settle() {
  await import('#cwa/admin/saving/field-states')
  await flushPromises()
  await nextTick()
}

function editorEl(wrapper: VueWrapper) {
  return wrapper.get<HTMLElement>('[data-testid="test-editor"]')
}

function refusedInput(wrapper: VueWrapper) {
  const event = new InputEvent('beforeinput', { cancelable: true, inputType: 'insertText', data: 'x' })
  editorEl(wrapper).element.dispatchEvent(event)
  return event.defaultPrevented
}

beforeEach(() => {
  vi.useFakeTimers()
  toasts.open.clear()
})

afterEach(async () => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  await vi.runOnlyPendingTimersAsync()
  vi.useRealTimers()
})

describe('the server-save contract: an editor whose saves the site\'s server makes, driven through the playground\'s test editor', () => {
  describe('typing and the server\'s save', () => {
    test('typing is pending at once, the server saves it after the editor\'s delay, and its answer is stored as saved', async () => {
      const page = contract()
      const wrapper = page.editor()
      const states: unknown[] = []
      await page.type(wrapper, '<p>Typed</p>')
      states.push(page.stateAt(DRAFT)?.status)
      expect(page.calls).toEqual([])

      const open = page.holdServer()
      await vi.advanceTimersByTimeAsync(SAVE_DELAY)
      await settle()
      states.push(page.stateAt(DRAFT)?.status)
      open()
      await settle()
      states.push(page.stateAt(DRAFT)?.status)

      expect(states).toEqual(['pending', 'saving', 'saved'])
      expect(page.calls).toEqual(['server save /component/html_contents/draft <p>Typed</p> busy=false', 'server answered /component/html_contents/draft v2'])
      expect(page.store.current.byId[DRAFT]?.data).toMatchObject({ html: '<p>Typed</p>', _metadata: { version: 2 } })
    })
  })

  describe('Publish', () => {
    test('holds the editor before the flush, asks the server to save the waiting typing, stores its answer, then publishes with that version and frees the editor', async () => {
      const page = contract()
      const wrapper = page.editor()
      await page.type(wrapper, '<p>Typed</p>')
      const open = page.holdServer()

      const publishing = page.publish()
      await settle()
      expect(editorEl(wrapper).attributes('aria-readonly')).toBe('true')
      expect(refusedInput(wrapper)).toBe(true)
      open()
      await publishing
      await settle()

      expect(page.calls).toEqual([
        'server save /component/html_contents/draft <p>Typed</p> busy=publishing',
        'server answered /component/html_contents/draft v2',
        'publish /component/html_contents/draft If-Match "2" stored v2 busy=publishing',
      ])
      expect(editorEl(wrapper).attributes('aria-readonly')).toBeUndefined()
      expect(refusedInput(wrapper)).toBe(false)
      expect(page.resourcesManager.isBusy(LIVE)).toBe(false)
    })

    test('publishes nothing when the server refuses the save, and leaves the field in error, free to Retry', async () => {
      const page = contract()
      const wrapper = page.editor()
      await page.type(wrapper, '<p>Typed</p>')
      page.failServer()

      expect(await page.publish()).toBeUndefined()
      await settle()

      expect(page.calls).toEqual(['server save /component/html_contents/draft <p>Typed</p> busy=publishing'])
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'error', error: { message: 'The text could not be saved.' } })
      expect(page.resourcesManager.isBusy(DRAFT)).toBe(false)
    })

    test('publishes nothing when the server does not answer within 10 seconds, and frees the editor then', async () => {
      const page = contract()
      const wrapper = page.editor()
      await page.type(wrapper, '<p>Typed</p>')
      page.neverAnswer()

      const publishing = page.publish()
      await vi.advanceTimersByTimeAsync(9_999)
      expect(page.resourcesManager.isBusy(DRAFT)).toBe('publishing')
      await vi.advanceTimersByTimeAsync(1)

      expect(await publishing).toBeUndefined()
      expect(page.calls).toEqual(['server save /component/html_contents/draft <p>Typed</p> busy=publishing'])
      expect(page.resourcesManager.isBusy(DRAFT)).toBe(false)
    })

    test('after a failed save, Publish neither flushes nor publishes until Retry has saved it', async () => {
      const page = contract()
      const wrapper = page.editor()
      await page.type(wrapper, '<p>Typed</p>')
      page.failServer()
      await vi.advanceTimersByTimeAsync(SAVE_DELAY)
      await settle()
      page.calls.length = 0

      expect(await page.publish()).toBeUndefined()
      expect(page.calls).toEqual([])

      await findFailedFieldSaver(page.$cwa as never, DRAFT, 'html')!.failure!.retry!()
      await settle()
      expect(await page.publish()).toMatchObject({ '@id': LIVE })
      expect(page.calls).toEqual([
        'server save /component/html_contents/draft <p>Typed</p> busy=false',
        'server answered /component/html_contents/draft v2',
        'publish /component/html_contents/draft If-Match "2" stored v2 busy=publishing',
      ])
    })
  })

  describe('Delete, which settles every version before it deletes', () => {
    test('sends the waiting typing through the server and deletes only once its answer is stored', async () => {
      const page = contract()
      const wrapper = page.editor()
      await page.type(wrapper, '<p>Typed</p>')
      const release = page.resourcesManager.holdEdits(DRAFT, 'deleting')
      let readOnly: string | undefined
      await (page.$cwa as { events: CwaEvents }).events.run({ name: 'delete', iri: LIVE, targetIri: DRAFT, recoverable: false }, async () => {
        await settle()
        readOnly = editorEl(wrapper).attributes('aria-readonly')
        await page.resourcesManager.settleAll(DRAFT)
        await page.resourcesManager.deleteResource({ endpoint: DRAFT }, true)
      })
      release()
      await settle()
      expect(readOnly).toBe('true')

      expect(page.calls).toEqual([
        'server save /component/html_contents/draft <p>Typed</p> busy=deleting',
        'server answered /component/html_contents/draft v2',
        'delete /component/html_contents/draft?published=false If-Match "2" stored v2',
      ])
    })

    test('never waits more than 10 seconds for a server that does not answer', async () => {
      const page = contract()
      const wrapper = page.editor()
      await page.type(wrapper, '<p>Typed</p>')
      page.neverAnswer()
      let settled = false
      const settling = page.resourcesManager.settleAll(DRAFT).then(() => {
        settled = true
      })

      await vi.advanceTimersByTimeAsync(9_999)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await settling
      expect(settled).toBe(true)
    })
  })

  describe('signing out, which settles every waiting save first', () => {
    test('sends the waiting typing through the server and waits for its answer', async () => {
      const page = contract()
      const wrapper = page.editor()
      await page.type(wrapper, '<p>Typed</p>')
      const open = page.holdServer()
      let settled = false
      const settling = page.resourcesManager.settleEverything().then(() => {
        settled = true
      })
      await settle()
      expect(settled).toBe(false)
      open()
      await settling

      expect(page.calls).toEqual(['server save /component/html_contents/draft <p>Typed</p> busy=false', 'server answered /component/html_contents/draft v2'])
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'saved' })
    })

    test('leaves a held conflict unanswered and sends nothing for it', async () => {
      const page = contract()
      const wrapper = page.editor()
      await page.type(wrapper, '<p>Mine</p>')
      page.seed(draft(3, '<p>Theirs</p>', { userId: SAM }))
      await settle()

      await page.resourcesManager.settleEverything()
      expect(page.calls).toEqual([])
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'conflict' })
    })
  })

  describe('a version changed from outside while this window has typing the server has not saved', () => {
    async function inConflict() {
      const page = contract()
      const wrapper = page.editor()
      await page.type(wrapper, '<p>Mine</p>')
      page.seed(draft(3, '<p>Theirs</p>', { userId: SAM }))
      await settle()
      return { page, wrapper, change: () => findConflictedFieldSaver(page.$cwa as never, DRAFT, 'html')?.conflict }
    }

    test('holds this window: the field is in conflict, the editor read-only, and Publish sends nothing', async () => {
      const { page, wrapper } = await inConflict()

      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'conflict', held: { value: '<p>Theirs</p>' } })
      expect(editorEl(wrapper).attributes('aria-readonly')).toBe('true')
      expect(refusedInput(wrapper)).toBe(true)
      expect(await page.publish()).toBeUndefined()
      expect(page.calls).toEqual([])
    })

    test('the server\'s own saves go on during it, store their answer and leave the conflict open', async () => {
      const { page } = await inConflict()
      await vi.advanceTimersByTimeAsync(SAVE_DELAY)
      await settle()

      expect(page.calls).toEqual(['server save /component/html_contents/draft <p>Mine</p> busy=false', 'server answered /component/html_contents/draft v4'])
      expect(page.store.current.byId[DRAFT]?.data?.html).toBe('<p>Mine</p>')
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'conflict' })
    })

    test('Use theirs shows their version, sends nothing and frees the editor and Publish', async () => {
      const { page, wrapper, change } = await inConflict()
      change()!.accept()
      await settle()

      expect(editorEl(wrapper).element.innerHTML).toBe('<p>Theirs</p>')
      expect(page.stateAt(DRAFT)?.status).not.toBe('conflict')
      expect(editorEl(wrapper).attributes('aria-readonly')).toBeUndefined()
      await vi.advanceTimersByTimeAsync(SAVE_DELAY)
      expect(page.calls).toEqual([])
      expect(await page.publish()).toMatchObject({ '@id': LIVE })
      expect(page.calls).toEqual(['publish /component/html_contents/draft If-Match "3" stored v3 busy=publishing'])
    })

    test('Keep mine sends this window\'s text through the server, then frees Publish', async () => {
      const { page, change } = await inConflict()
      await change()!.keep()
      await settle()

      expect(page.stateAt(DRAFT)).toBeUndefined()
      expect(await page.publish()).toMatchObject({ '@id': LIVE })
      expect(page.calls).toEqual([
        'server save /component/html_contents/draft <p>Mine</p> busy=false',
        'server answered /component/html_contents/draft v4',
        'publish /component/html_contents/draft If-Match "4" stored v4 busy=publishing',
      ])
    })
  })

  describe('after its editor unmounts, as Done unmounts it', () => {
    const toastOf = () => toasts.open.get(`cwa-save-failed-${DRAFT}`) as CwaToastOptions | undefined
    const action = (label: string) => toastOf()?.actions?.find(each => each.label === label)

    function withToasts() {
      toasts.show.mockImplementation((options: CwaToastOptions) => toasts.open.set(options.id!, options))
      toasts.dismiss.mockImplementation((id: string) => toasts.open.delete(id))
      mounted.push(mount(FailedSaveToasts))
    }

    test('a failed save keeps its toast, and only Retry\'s answer ends it: a refusal keeps it, a save ends it', async () => {
      const page = contract({ selected: OTHER })
      withToasts()
      const wrapper = page.editor()
      await page.type(wrapper, '<p>Typed</p>')
      page.failServer()
      await vi.advanceTimersByTimeAsync(SAVE_DELAY)
      await settle()
      wrapper.unmount()
      mounted.splice(mounted.indexOf(wrapper), 1)
      await settle()

      expect(toastOf()).toMatchObject({ tone: 'error', description: 'Your last edit to Body wasn\'t saved.' })
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'error' })

      page.failServer()
      await action('Retry')!.onClick()
      await settle()
      expect(toastOf()).toBeDefined()
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'error' })

      await action('Retry')!.onClick()
      await settle()
      expect(toastOf()).toBeUndefined()
      expect(page.stateAt(DRAFT)?.status).not.toBe('error')
      expect(page.calls.filter(call => call.startsWith('server save'))).toHaveLength(3)
    })

    test('is never flushed and holds no Publish', async () => {
      const page = contract()
      const wrapper = page.editor()
      await page.type(wrapper, '<p>Typed</p>')
      wrapper.unmount()
      mounted.splice(mounted.indexOf(wrapper), 1)
      await settle()

      expect(await page.publish()).toMatchObject({ '@id': LIVE })
      expect(page.calls).toEqual(['publish /component/html_contents/draft If-Match "1" stored v1 busy=publishing'])
    })
  })

  describe('a save into the live version, which the API answers with a new draft', () => {
    test('moves the selection and the field\'s state to the draft, and the editor\'s next save goes to the draft', async () => {
      const page = contract({ seeded: [live()], selected: LIVE })
      const wrapper = page.editor(LIVE)
      await page.type(wrapper, '<p>First</p>')
      await vi.advanceTimersByTimeAsync(SAVE_DELAY)
      await settle()

      expect(page.resourceStackManager.currentIri.value).toBe(DRAFT)
      await wrapper.setProps({ iri: DRAFT })
      await page.type(wrapper, '<p>Second</p>')
      await vi.advanceTimersByTimeAsync(SAVE_DELAY)
      await settle()

      expect(page.calls).toEqual([
        'server save /component/html_contents/live <p>First</p> busy=false',
        'server answered /component/html_contents/draft v2',
        'server save /component/html_contents/draft <p>Second</p> busy=false',
        'server answered /component/html_contents/draft v3',
      ])
      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'saved' })
      expect(page.stateAt(LIVE)?.status ?? 'idle').not.toBe('saving')
    })

    test('typing waiting when the editor moves to the draft is flushed at the draft before a Publish of it', async () => {
      const page = contract()
      const wrapper = page.editor(LIVE)
      await page.type(wrapper, '<p>Typed</p>')
      await wrapper.setProps({ iri: DRAFT })
      await settle()

      expect(page.stateAt(DRAFT)).toMatchObject({ status: 'pending' })
      expect(await page.publish()).toMatchObject({ '@id': LIVE })
      expect(page.calls).toEqual([
        'server save /component/html_contents/draft <p>Typed</p> busy=publishing',
        'server answered /component/html_contents/draft v2',
        'publish /component/html_contents/draft If-Match "2" stored v2 busy=publishing',
      ])
    })
  })

  describe('another admin publishes the draft this editor is on', () => {
    test('the selection follows to the live component, the module writes nothing for the gone draft, and the editor\'s waiting typing is saved by its server to the live version once it moves there', async () => {
      const OTHER_TAB = { clientId: 'other-tab', userId: SAM }
      const page = contract({ seeded: [{ ...live(1), draftResource: DRAFT, publishedAt: '2026-01-01T00:00:00Z' }, draft()], realtime: true })
      page.connect()
      await vi.waitFor(() => expect(page.cwaFetch.writeHeaders['X-CWA-Client-Id']).toBeDefined())
      const wrapper = page.editor()
      await page.type(wrapper, '<p>Typed</p>')

      await hooks.deliver({ ...live(2, '<p>Draft</p>'), publishedAt: '2026-12-23T00:00:00Z', _metadata: { ...live(2)._metadata, lastWrite: OTHER_TAB } })
      await hooks.deliver({ '@id': DRAFT, '_metadata': { deleted: true, lastWrite: OTHER_TAB } })
      await settle()

      expect(page.resourceStackManager.currentIri.value).toBe(LIVE)
      expect(page.calls).toEqual([])
      await wrapper.setProps({ iri: LIVE })
      await vi.advanceTimersByTimeAsync(SAVE_DELAY)
      await settle()

      expect(page.calls).toEqual([
        'server save /component/html_contents/live <p>Typed</p> busy=false',
        'server answered /component/html_contents/draft v3',
      ])
      expect(Object.values(page.store.current.byId).map(entry => entry?.fieldStates?.html?.status).filter(status => status === 'error' || status === 'conflict')).toEqual([])
    })
  })
})
