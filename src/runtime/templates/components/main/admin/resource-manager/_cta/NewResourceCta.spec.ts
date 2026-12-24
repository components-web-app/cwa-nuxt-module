// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, reactive, ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import NewResourceCta from './NewResourceCta.vue'
import Button from '#cwa/templates/components/ui/Button.vue'
import * as cwaComposable from '#cwa/composables/cwa'
import { heldFields, heldUpload, holdUpload } from '#cwa/admin/saving/held-uploads'
import type Cwa from '#cwa/cwa'
import { announceKey } from '#cwa/templates/components/core/ui/field-keys'
import { barActionKey } from '#cwa/admin/editing/action-focus'
import { registerInstance } from '#cwa/admin/editing/manageable-instances'
import { CwaServices } from '#cwa/cwa-services'
import { fakeAdmin } from '../../../../../../../../test/utils/fake-admin'

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => toast }))
vi.mock('#cwa/resources/field-state-writer', () => ({ writeFieldStates: () => undefined }))

enableAutoUnmount(afterEach)

const CREATED = '/component/images/created'
const adding = { endpoint: '/component/images', isPublishable: true }

function setup(opts: { isPublishable?: boolean, uploads?: (boolean | undefined)[], canPublish?: boolean, barAction?: () => HTMLElement | undefined } = {}) {
  const meta = { ...adding, isPublishable: opts.isPublishable ?? true }
  const store = reactive<Record<string, any>>({ __new__: { data: { '@id': '__new__', '_metadata': { persisted: false, adding: meta } } } })
  const answers = [...(opts.uploads ?? [])]
  const { admin, events } = fakeAdmin()
  const $cwa = {
    services: new CwaServices(),
    events,
    resources: { getResource: (iri: string) => computed(() => store[iri]), findAllPublishableIris: () => [] },
    resourcesManager: {
      addResourceAction: vi.fn(async () => ({ '@id': CREATED })),
      updateResource: vi.fn(async (event: { data: unknown }) => {
        if (event.data instanceof FormData) {
          return answers.shift() === false ? undefined : { '@id': CREATED }
        }
        return { '@id': CREATED }
      }),
      confirmDiscardAddingResource: vi.fn(async () => true),
    },
    admin: { ...admin, emptyStack: vi.fn(), resourceStackManager: { showManager: ref(false), currentIri: ref<string | undefined>() } },
    auth: { canPublish: computed(() => opts.canPublish ?? true) },
  }
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => $cwa as unknown as Cwa)
  const announce = vi.fn()
  const wrapper = mount(NewResourceCta, { props: { currentIri: '__new__', resource: store.__new__.data }, global: { provide: { [announceKey as symbol]: announce, [barActionKey as symbol]: opts.barAction ?? (() => undefined) } } })
  const hold = (field: string, name = `${field}.jpg`) => holdUpload($cwa as unknown as Cwa, '__new__', field, new File(['1'], name, { type: 'image/jpeg' }))
  const sent = () => $cwa.resourcesManager.updateResource.mock.calls.map(([event]) => event as { iri?: string, endpoint: string, data: unknown })
  return { wrapper, $cwa, store, hold, sent, announce, button: () => wrapper.findComponent(Button) }
}

describe('NewResourceCta: a component not added yet, with files held for it (#461)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:held'), revokeObjectURL: vi.fn() }))
  })

  test('with no files held, Add only creates it, as before', async () => {
    const { $cwa, button } = setup()

    await button().vm.$emit('click')
    await flushPromises()

    expect($cwa.resourcesManager.addResourceAction).toHaveBeenCalledWith(false, expect.any(Function))
    expect($cwa.resourcesManager.updateResource).not.toHaveBeenCalled()
    expect($cwa.admin.emptyStack).toHaveBeenCalled()
  })

  test('Add creates it without its files, then uploads each held file to it, one at a time', async () => {
    const { $cwa, hold, sent, button } = setup()
    hold('image')
    hold('preview')

    await button().vm.$emit('click')
    await flushPromises()

    expect($cwa.resourcesManager.addResourceAction).toHaveBeenCalledWith(false, expect.any(Function))
    expect(sent().map(event => [event.iri, event.endpoint, [...(event.data as FormData).entries()][0]])).toEqual([
      [CREATED, `${CREATED}/upload`, ['image', expect.objectContaining({ name: 'image.jpg' })]],
      [CREATED, `${CREATED}/upload`, ['preview', expect.objectContaining({ name: 'preview.jpg' })]],
    ])
    expect(heldFields($cwa as unknown as Cwa, CREATED)).toEqual([])
    expect(toast.show).not.toHaveBeenCalled()
  })

  test('the held files are still uploaded when creating the component replaces the stored new resource, as the store does', async () => {
    const { $cwa, hold, sent, button, store } = setup()
    hold('image')
    $cwa.resourcesManager.addResourceAction.mockImplementationOnce(async () => {
      store.__new__ = { data: { '@id': '__new__', '_metadata': { persisted: false, adding: { ...adding } } } }
      return { '@id': CREATED }
    })

    await button().vm.$emit('click')
    await flushPromises()

    expect(sent().map(event => [event.iri, event.endpoint, [...(event.data as FormData).entries()][0]])).toEqual([
      [CREATED, `${CREATED}/upload`, ['image', expect.objectContaining({ name: 'image.jpg' })]],
    ])
    expect(heldFields($cwa as unknown as Cwa, CREATED)).toEqual([])
  })

  test('Add and publish creates a draft, uploads its files and only then publishes it', async () => {
    const { $cwa, hold, sent, button } = setup()
    hold('image')

    await button().vm.$emit('select', { value: 'add-publish' })
    await flushPromises()

    expect($cwa.resourcesManager.addResourceAction).toHaveBeenCalledWith(false, expect.any(Function))
    expect(sent().map(event => event.data instanceof FormData ? 'upload' : event)).toEqual(['upload', { endpoint: CREATED, data: { publishedAt: 'now' } }])
  })

  test('a component that is not publishable is created as before and then given its files', async () => {
    const { $cwa, hold, sent, button } = setup({ isPublishable: false })
    hold('image')

    await button().vm.$emit('click')
    await flushPromises()

    expect($cwa.resourcesManager.addResourceAction).toHaveBeenCalledWith(true, expect.any(Function))
    expect(sent()).toHaveLength(1)
  })

  test('a failed upload leaves it a draft, keeps the file held for it, and says so with a Retry that sends it and then publishes', async () => {
    const { $cwa, hold, sent, button } = setup({ uploads: [false] })
    hold('image')

    await button().vm.$emit('select', { value: 'add-publish' })
    await flushPromises()

    expect(sent()).toHaveLength(1)
    expect(heldUpload($cwa as unknown as Cwa, CREATED, 'image')?.file.name).toBe('image.jpg')
    expect(toast.show).toHaveBeenCalledWith(expect.objectContaining({
      tone: 'error',
      title: 'Added as a draft, without its file',
      description: 'The file couldn\'t be uploaded. Retry here, or select the component and use Retry on the file.',
    }))

    toast.show.mock.calls[0]![0].actions[0].onClick()
    await flushPromises()

    expect(sent().map(event => event.data instanceof FormData ? 'upload' : event)).toEqual(['upload', 'upload', { endpoint: CREATED, data: { publishedAt: 'now' } }])
    expect(heldFields($cwa as unknown as Cwa, CREATED)).toEqual([])
  })

  test('a create that fails sends no file and keeps them held for another try', async () => {
    const { $cwa, hold, button } = setup()
    $cwa.resourcesManager.addResourceAction.mockResolvedValueOnce(undefined as never)
    hold('image')

    await button().vm.$emit('click')
    await flushPromises()

    expect($cwa.resourcesManager.updateResource).not.toHaveBeenCalled()
    expect(heldFields($cwa as unknown as Cwa, '__new__')).toEqual(['image'])
  })

  test('a refused Add keeps the component selected, so the bar can show the refusal on its fields, and hands over a retry that adds it the same way (#461)', async () => {
    const { $cwa, button } = setup()
    $cwa.resourcesManager.addResourceAction.mockResolvedValueOnce(undefined as never)

    await button().vm.$emit('select', { label: 'Add and publish', value: 'add-publish' })
    await flushPromises()

    expect($cwa.admin.emptyStack).not.toHaveBeenCalled()
    expect(button().props('loading')).toBe(false)
    const retry = ($cwa.resourcesManager.addResourceAction.mock.calls[0] as unknown as [boolean, () => Promise<void>])[1]
    await retry()
    expect($cwa.resourcesManager.addResourceAction).toHaveBeenLastCalledWith(true, expect.any(Function))
    expect($cwa.admin.emptyStack).toHaveBeenCalledOnce()
  })
})

describe('NewResourceCta: someone who cannot publish (#634)', () => {
  const REASON = 'Someone who can publish needs to do this.'

  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('adds a draft, never publishing it', async () => {
    const { $cwa, button } = setup({ canPublish: false })

    expect(button().props('disabled')).toBe(false)
    await button().vm.$emit('click')
    await flushPromises()

    expect($cwa.resourcesManager.addResourceAction).toHaveBeenCalledWith(false, expect.any(Function))
  })

  test('Add and publish is disabled with the reason, and choosing it adds nothing', async () => {
    const { $cwa, button } = setup({ canPublish: false })

    const items = (button().props('options') as any[]).flatMap(entry => entry.items)
    expect(items.find(item => item.value === 'add-publish')).toMatchObject({ disabled: true, disabledReason: REASON })
    await button().vm.$emit('select', { label: 'Add and publish', value: 'add-publish' })
    await flushPromises()

    expect($cwa.resourcesManager.addResourceAction).not.toHaveBeenCalled()
  })

  test('a component with no drafts goes live when added, so Add is disabled with the reason', async () => {
    const { $cwa, button } = setup({ canPublish: false, isPublishable: false })

    expect(button().props('disabled')).toBe(true)
    expect(button().props('disabledReason')).toBe(REASON)
    await button().vm.$emit('click')
    await flushPromises()

    expect($cwa.resourcesManager.addResourceAction).not.toHaveBeenCalled()
  })
})

describe('NewResourceCta: focus and what is said once it is added (#656)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const added: Element[] = []

  afterEach(() => {
    added.splice(0).forEach(element => element.remove())
  })

  function append(element: Element) {
    document.body.append(element)
    added.push(element)
  }

  test('+ Draft says Draft added, selects the added component once it is on screen, and puts focus on what replaces + Draft in the bar', async () => {
    const publishNow = document.createElement('button')
    const { $cwa, announce, button } = setup({ barAction: () => publishNow })
    const stack = $cwa.admin.resourceStackManager
    $cwa.admin.onSelectResource((iri) => {
      stack.currentIri.value = iri
      stack.showManager.value = true
      append(publishNow)
    })

    await button().vm.$emit('click')
    await flushPromises()
    const element = document.createElement('div')
    append(element)
    registerInstance($cwa as unknown as Cwa, CREATED, ref([element]))
    await vi.waitFor(() => expect(document.activeElement).toBe(publishNow))

    expect($cwa.admin.emptyStack).toHaveBeenCalled()
    expect($cwa.admin.selectResource).toHaveBeenCalledWith(CREATED)
    expect(announce).toHaveBeenCalledWith('Draft added')
  })

  test('focus waits for the added component\'s own bar, never what the old bar still shows while it slides away', async () => {
    const oldBar = document.createElement('div')
    oldBar.setAttribute('data-testid', 'manager-bar')
    const plusDraft = document.createElement('button')
    const oldStatus = document.createElement('button')
    oldBar.append(oldStatus, plusDraft)
    append(oldBar)
    plusDraft.focus()
    const { $cwa, button } = setup({ barAction: () => oldStatus })
    $cwa.admin.resourceStackManager.showManager.value = true
    $cwa.admin.resourceStackManager.currentIri.value = '__new__'

    await button().vm.$emit('click')
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 50))

    expect($cwa.admin.selectResource).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(plusDraft)
  })

  test('Add and publish says Published', async () => {
    const { announce, button } = setup()

    await button().vm.$emit('select', { label: 'Add and publish', value: 'add-publish' })
    await flushPromises()

    expect(announce).toHaveBeenCalledWith('Published')
  })

  test('+ Add on a component with no drafts says Added', async () => {
    const { announce, button } = setup({ isPublishable: false })

    await button().vm.$emit('click')
    await flushPromises()

    expect(announce).toHaveBeenCalledWith('Added')
  })

  test('says nothing when a held file could not be uploaded, as its toast says what happened', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:held'), revokeObjectURL: vi.fn() }))
    const { announce, hold, button } = setup({ uploads: [false] })
    hold('image')

    await button().vm.$emit('click')
    await flushPromises()

    expect(toast.show).toHaveBeenCalled()
    expect(announce).not.toHaveBeenCalled()
  })

  test('says nothing and moves no focus when the create is refused', async () => {
    const { $cwa, announce, button } = setup()
    $cwa.resourcesManager.addResourceAction.mockResolvedValueOnce(undefined as never)

    await button().vm.$emit('click')
    await flushPromises()

    expect(announce).not.toHaveBeenCalled()
    expect($cwa.admin.selectResource).not.toHaveBeenCalled()
  })
})
