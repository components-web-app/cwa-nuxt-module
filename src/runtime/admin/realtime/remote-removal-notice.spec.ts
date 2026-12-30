// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, shallowRef } from 'vue'
import type { NuxtApp } from 'nuxt/app'
import type Cwa from '#cwa/cwa'
import { remoteRemovalNotice } from './remote-removal-notice'
import type { RemoteRemoval } from '#cwa/events/event-map'

const cloneMode = vi.hoisted(() => ({
  source: { value: undefined as undefined | { iri: string, move?: { positionIri: string } } },
  end: vi.fn(),
}))
const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => toast }))
vi.mock('#cwa/admin/clone/clone-mode', () => ({ useCloneMode: vi.fn(() => cloneMode) }))

const DRAFT = '/component/titles/draft'
const nuxtApp = { runWithContext: vi.fn((fn: () => unknown) => fn()) } as unknown as NuxtApp & { runWithContext: ReturnType<typeof vi.fn> }

function setup(stackIris: string[] = []) {
  const stack = shallowRef(stackIris.map(iri => ({ iri })))
  const $cwa = {
    admin: {
      resourceStackManager: { resourceStack: stack, currentIri: computed(() => stack.value[0]?.iri), followPublished: vi.fn((draft: string, live: string) => {
        stack.value = stack.value.map(item => (item.iri === draft ? { iri: live } : item))
      }) },
      emptyStack: vi.fn(() => {
        stack.value = []
      }),
    },
    resourcesManager: { addError: vi.fn() },
  }
  return { $cwa: $cwa as unknown as Cwa, mocks: $cwa, notice: (removal: RemoteRemoval) => remoteRemovalNotice($cwa as unknown as Cwa, nuxtApp)(removal)?.() }
}

describe('remoteRemovalNotice: what an admin is told when another admin removes something (#429)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    cloneMode.source.value = undefined
  })

  test('a selected component is deselected with an error naming what was removed', async () => {
    const { notice, mocks } = setup([DRAFT])
    await notice({ iri: DRAFT, kind: 'component', published: false })
    expect(mocks.admin.emptyStack).toHaveBeenCalledOnce()
    expect(mocks.resourcesManager.addError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ statusCode: 404, detail: 'The component you had selected was removed by someone else.' }))
    expect(toast.show).not.toHaveBeenCalled()
  })

  test.each([
    { source: { iri: DRAFT }, detail: 'The component being cloned was removed by someone else.' },
    { source: { iri: '/component/titles/live', move: { positionIri: DRAFT } }, detail: 'The component being moved was removed by someone else.' },
  ])('the clone or move source ends the mode: $detail', async ({ source, detail }) => {
    cloneMode.source.value = source
    const { notice, mocks } = setup()
    await notice({ iri: DRAFT, kind: 'component', published: false })
    expect(cloneMode.end).toHaveBeenCalledOnce()
    expect(mocks.admin.emptyStack).not.toHaveBeenCalled()
    expect(mocks.resourcesManager.addError).toHaveBeenCalledWith(expect.objectContaining({ detail }))
  })

  test('deselects before the unsaved edits have been moved, and reports once they have', async () => {
    const { notice, mocks } = setup([DRAFT])
    let moved!: (saved: boolean) => void
    const telling = notice({ iri: DRAFT, kind: 'draft', published: false, unsavedMoved: new Promise((resolve) => {
      moved = resolve
    }) })
    expect(mocks.admin.emptyStack).toHaveBeenCalledOnce()
    expect(mocks.resourcesManager.addError).not.toHaveBeenCalled()
    moved(true)
    await telling
    expect(mocks.resourcesManager.addError).toHaveBeenCalledWith(expect.objectContaining({ detail: 'The draft you were editing was removed by someone else. Your unsaved changes were saved to a new draft.' }))
  })

  test.each([
    { saved: true, tone: 'info', description: 'Your unsaved changes were saved to a new draft.' },
    { saved: false, tone: 'error', description: 'Your unsaved changes could not be saved.' },
  ])('a draft someone published, with unsaved edits here, is a toast: $description', async ({ saved, tone, description }) => {
    const { notice, mocks } = setup()
    await notice({ iri: DRAFT, kind: 'draft', published: true, unsavedMoved: Promise.resolve(saved) })
    expect(nuxtApp.runWithContext).toHaveBeenCalledOnce()
    expect(toast.show).toHaveBeenCalledExactlyOnceWith({ tone, title: 'Draft published by someone else', description })
    expect(mocks.resourcesManager.addError).not.toHaveBeenCalled()
  })

  test('a selected draft someone published stays selected as the live component, so the editor typing in it keeps its focus', async () => {
    const { notice, mocks } = setup([DRAFT])
    await notice({ iri: DRAFT, kind: 'draft', published: true, liveIri: '/component/titles/live' })
    expect(mocks.admin.emptyStack).not.toHaveBeenCalled()
    expect(mocks.admin.resourceStackManager.followPublished).toHaveBeenCalledExactlyOnceWith(DRAFT, '/component/titles/live')
    expect(mocks.admin.resourceStackManager.currentIri.value).toBe('/component/titles/live')
  })

  test('a selected draft someone deleted moves the selection to its live component, so the editor typing in it keeps its focus', async () => {
    const { notice, mocks } = setup([DRAFT])
    await notice({ iri: DRAFT, kind: 'draft', published: false, liveIri: '/component/titles/live' })
    expect(mocks.admin.emptyStack).not.toHaveBeenCalled()
    expect(mocks.admin.resourceStackManager.followPublished).toHaveBeenCalledExactlyOnceWith(DRAFT, '/component/titles/live')
    expect(mocks.admin.resourceStackManager.currentIri.value).toBe('/component/titles/live')
  })

  test('a selected draft someone deleted is an info toast saying the live version is now being edited', async () => {
    const { notice, mocks } = setup([DRAFT])
    await notice({ iri: DRAFT, kind: 'draft', published: false, liveIri: '/component/titles/live' })
    expect(toast.show).toHaveBeenCalledExactlyOnceWith({ tone: 'info', title: 'Draft deleted by someone else', description: 'You\'re now editing the live version.' })
    expect(mocks.resourcesManager.addError).not.toHaveBeenCalled()
  })

  test.each([
    { saved: true, tone: 'info', description: 'You\'re now editing the live version. Your unsaved changes were saved to a new draft.' },
    { saved: false, tone: 'error', description: 'You\'re now editing the live version. Your unsaved changes could not be saved.' },
  ])('a selected draft someone deleted, with unsaved edits here, says where they went: $description', async ({ saved, tone, description }) => {
    const { notice, mocks } = setup([DRAFT])
    await notice({ iri: DRAFT, kind: 'draft', published: false, liveIri: '/component/titles/live', unsavedMoved: Promise.resolve(saved) })
    expect(toast.show).toHaveBeenCalledExactlyOnceWith({ tone, title: 'Draft deleted by someone else', description })
    expect(mocks.resourcesManager.addError).not.toHaveBeenCalled()
  })

  test('a selected draft someone published is an info toast with no description', async () => {
    const { notice, mocks } = setup([DRAFT])
    await notice({ iri: DRAFT, kind: 'draft', published: true, liveIri: '/component/titles/live' })
    expect(toast.show).toHaveBeenCalledExactlyOnceWith({ tone: 'info', title: 'Draft published by someone else', description: undefined })
    expect(mocks.resourcesManager.addError).not.toHaveBeenCalled()
  })

  test('what is selected is read when the removal is announced, before the store forgets the draft', async () => {
    const { $cwa, mocks } = setup([DRAFT])
    const afterRemoval = remoteRemovalNotice($cwa, nuxtApp)({ iri: DRAFT, kind: 'draft', published: false })
    mocks.admin.resourceStackManager.resourceStack.value = [{ iri: '/component/titles/live' }]
    await afterRemoval()
    expect(mocks.admin.emptyStack).toHaveBeenCalledOnce()
    expect(mocks.resourcesManager.addError).toHaveBeenCalledWith(expect.objectContaining({ detail: 'The draft you had selected was removed by someone else.' }))
  })

  test('something neither selected, edited nor being cloned says nothing', async () => {
    const { notice, mocks } = setup(['/component/titles/other'])
    await notice({ iri: DRAFT, kind: 'draft', published: true })
    await notice({ iri: DRAFT, kind: 'component', published: false })
    expect(mocks.admin.emptyStack).not.toHaveBeenCalled()
    expect(cloneMode.end).not.toHaveBeenCalled()
    expect(toast.show).not.toHaveBeenCalled()
    expect(mocks.resourcesManager.addError).not.toHaveBeenCalled()
  })
})
