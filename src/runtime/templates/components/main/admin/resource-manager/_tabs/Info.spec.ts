// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, mount, flushPromises } from '@vue/test-utils'
import { computed, reactive, ref } from 'vue'
import { NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import { axe } from '../../../../../../../../test/utils/axe'
import InfoTab from './Info.vue'
import { CwaResourceTypes } from '#cwa/resources/resource-utils'
import { CwaActionRefused, CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const iri = ref<string>('/component/abc')
const resourceData = ref<Record<string, any>>({})

const mocks = vi.hoisted(() => ({
  vueApp: { name: 'vue-app' },
  confirmChoice: vi.fn(),
  confirmResourceAction: vi.fn(async (_app: unknown, _action: string, _iri?: string, work?: (choice: 'go') => Promise<unknown>) => {
    await work?.('go')
    return true
  }),
  deletingEnded: vi.fn(),
  announceRemoving: vi.fn((_cwa: unknown, _iri: string): () => void => mocks.deletingEnded),
  editingNotice: vi.fn(async (): Promise<string | undefined> => undefined),
  hasTrash: vi.fn(async () => false),
  moveToTrash: vi.fn(async () => true),
}))

const usageResponses = new Map<string, Promise<unknown>>()
const storedResources = new Map<string, Record<string, any>>()
const related = reactive(new Map<string, string>())
const closestStackItems = new Map<string, string>()
const canPublish = ref(true)
const holds = ref(0)

const mockCwa = {
  fetchResource: vi.fn(),
  fetch: vi.fn(({ path }: { path: string }) => ({
    response: usageResponses.get(path) ?? Promise.resolve({ _data: { positionCount: 1, pageDataCount: 0, total: 1 } }),
    headers: {},
  })),
  resources: {
    isDataPage: computed(() => false),
    getRefreshEndpointsForDelete: vi.fn(() => ['/_/component_positions/p1']),
    findAllPublishableIris: (id: string) => related.has(id) ? [id, related.get(id)!] : [id],
    getResource: (id: string) => computed(() => storedResources.has(id) ? { data: storedResources.get(id) } : undefined),
    pageDataIriOf: (id: string) => computed(() => id === '/_/component_positions/dynamic' ? '/page_data/pd1' : undefined),
  },
  auth: { canPublish: computed(() => canPublish.value) },
  events: new CwaEvents(CWA_EVENTS),
  resourcesManager: {
    deleteResource: vi.fn(async () => undefined),
    updateResource: vi.fn(async () => undefined),
    queueComponentGroupWrite: vi.fn(async (_groupIri: string, write: () => Promise<unknown>) => write()),
    settleAll: vi.fn(async (_iri: string) => {}),
    holdEdits: vi.fn((_iri: string, _reason: string) => {
      holds.value++
      let released = false
      return () => {
        released || holds.value--
        released = true
      }
    }),
  },
  admin: {
    emptyStack: vi.fn(),
    resourceStackManager: {
      isEditingLayout: computed(() => false),
      getClosestStackItemByType: vi.fn((type: string) => closestStackItems.get(type)),
      isComponentGroupDisabled: () => false,
      currentIri: iri,
      currentStackItem: computed(() => ({ displayName: 'Text', iri: iri.value })),
      forcePublishedVersion: ref<boolean | undefined>(false),
      followPublished: vi.fn(),
    },
  },
}

vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => mockCwa }))

vi.mock('#app/nuxt', async importOriginal => ({
  ...await importOriginal<typeof import('#app/nuxt')>(),
  useNuxtApp: () => ({ vueApp: mocks.vueApp }),
}))

vi.mock('#cwa/admin/components/component-trash', async importOriginal => ({
  ...await importOriginal<typeof import('#cwa/admin/components/component-trash')>(),
  hasTrash: mocks.hasTrash,
  useComponentTrash: () => ({ moveToTrash: mocks.moveToTrash }),
}))

vi.mock('#cwa/admin/dialogs/resource-confirm', () => ({
  editingNotice: mocks.editingNotice,
  confirmChoice: mocks.confirmChoice,
  confirmResourceAction: mocks.confirmResourceAction,
}))

vi.mock('#cwa/admin/realtime/remote-deleting', () => ({
  announceRemoving: mocks.announceRemoving,
}))

vi.mock('#cwa/composables/cwa-resource-manager-tab', () => ({
  useCwaResourceManagerTab: () => ({
    iri,
    resource: computed(() => ({ data: resourceData.value })),
    $cwa: mockCwa,
    exposeMeta: { disabled: ref(false) },
  }),
}))

enableAutoUnmount(afterEach)

afterEach(() => {
  related.clear()
})

function mountInfoTab() {
  return mount(InfoTab, { attachTo: document.body })
}

function usage(total: number) {
  return Promise.resolve({ _data: { positionCount: total, pageDataCount: 0, total } })
}

function inLocations(total: number) {
  usageResponses.set(`${iri.value}/usage`, usage(total))
}

function inStackPosition(positionIri = '/_/component_positions/p1', groupIri = '/_/component_groups/g1') {
  closestStackItems.set(CwaResourceTypes.COMPONENT_POSITION, positionIri)
  closestStackItems.set(CwaResourceTypes.COMPONENT_GROUP, groupIri)
}

function revealChoosing(choice?: 'go' | 'extra' | 'alternative' | 'all' | 'here') {
  const answer = choice === 'all' ? 'go' : choice === 'here' ? 'extra' : choice
  mocks.confirmChoice.mockImplementation(async (_app: unknown, options: { work?: (chosen: string) => Promise<unknown> }) => {
    answer && await options.work?.(answer)
    return answer
  })
}

function publishable(published: boolean) {
  return { '@id': iri.value, '_metadata': { publishable: { published } } }
}

describe('Info tab — the delete button', () => {
  beforeEach(() => {
    iri.value = '/component/abc'
    resourceData.value = {}
  })

  test.each([
    ['a draft of a live component', { ...publishable(false), publishedResource: '/component/live' }],
    ['a live component', publishable(true)],
    ['a resource that is not publishable', { '@id': '/component/abc', '_metadata': {} }],
  ])('says Delete for %s, never Delete Draft or Delete Live (#461)', (_label, data) => {
    resourceData.value = data
    const wrapper = mountInfoTab()

    expect(wrapper.find('[data-testid="component-delete"] button').text()).toBe('Delete')
  })

  test('adding a new resource says Discard, even when it is publishable', () => {
    iri.value = NEW_RESOURCE_IRI
    resourceData.value = publishable(false)
    const wrapper = mountInfoTab()

    expect(wrapper.find('[data-testid="component-delete"] button').text()).toBe('Discard')
  })
})

describe('Info tab — a component in several locations', () => {
  beforeEach(() => {
    iri.value = '/component/abc'
    resourceData.value = { '@id': iri.value, '_metadata': { persisted: true } }
    usageResponses.clear()
    storedResources.clear()
    closestStackItems.clear()
  })

  afterEach(() => {
    mocks.confirmChoice.mockReset()
    mocks.editingNotice.mockReset()
  })

  test('shows Used in X locations for a component in more than one location', async () => {
    inLocations(3)
    const wrapper = mountInfoTab()
    await flushPromises()

    expect(mockCwa.fetch).toHaveBeenCalledWith({ path: '/component/abc/usage', noQuery: true })
    expect(wrapper.text()).toContain('Used in 3 locations')
  })

  test('shows no usage text for a component in one location', async () => {
    inLocations(1)
    const wrapper = mountInfoTab()
    await flushPromises()

    expect(mockCwa.fetch).toHaveBeenCalledWith({ path: '/component/abc/usage', noQuery: true })
    expect(wrapper.text()).not.toContain('Used in')
  })

  test('reads the usage again when the selection changes', async () => {
    inLocations(3)
    const wrapper = mountInfoTab()
    await flushPromises()

    iri.value = '/component/other'
    inLocations(4)
    await flushPromises()

    expect(wrapper.text()).toContain('Used in 4 locations')
  })

  test('a usage response for a previous selection is ignored', async () => {
    let resolveFirst: (value: unknown) => void = () => {}
    usageResponses.set('/component/abc/usage', new Promise((resolve) => {
      resolveFirst = resolve
    }))
    const wrapper = mountInfoTab()
    await flushPromises()

    iri.value = '/component/other'
    inLocations(1)
    await flushPromises()
    resolveFirst({ _data: { positionCount: 5, pageDataCount: 0, total: 5 } })
    await flushPromises()

    expect(wrapper.text()).not.toContain('Used in')
  })

  test.each([
    ['a component not yet persisted', '/component/abc', { _metadata: { persisted: false } }],
    ['a component group', '/_/component_groups/g1', { _metadata: { persisted: true } }],
    ['a new resource being added', NEW_RESOURCE_IRI, { _metadata: { persisted: true } }],
  ])('does not read the usage of %s', async (_label, selectedIri, data) => {
    iri.value = selectedIri
    resourceData.value = { '@id': selectedIri, ...data }
    mountInfoTab()
    await flushPromises()

    expect(mockCwa.fetch).not.toHaveBeenCalled()
  })

  test('Delete for a component in several locations asks which to delete, saying what each action does and that deleting can\'t be undone', async () => {
    inLocations(3)
    inStackPosition()
    revealChoosing()
    const wrapper = mountInfoTab()
    await flushPromises()

    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()

    expect(mocks.confirmChoice).toHaveBeenCalledWith(mocks.vueApp, {
      title: 'Delete this component?',
      description: 'It is used in 3 places.',
      keep: 'Cancel',
      extra: 'Remove from here',
      go: 'Permanently delete',
      work: expect.any(Function),
      lines: [
        { text: 'Remove from here takes it off this location only. It stays in the other 2 places.' },
        { text: 'Permanently delete removes it from all 3 places.' },
        { text: 'Deleting can\'t be undone.', emphasis: 'danger' },
      ],
    })
    expect(mockCwa.resourcesManager.deleteResource).not.toHaveBeenCalled()
    expect(mockCwa.admin.emptyStack).not.toHaveBeenCalled()
  })

  test('the question says who else is editing the component (#429)', async () => {
    inLocations(3)
    inStackPosition()
    revealChoosing()
    mocks.editingNotice.mockResolvedValue('Sam is editing this.')
    const wrapper = mountInfoTab()
    await flushPromises()

    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()

    expect(mocks.editingNotice).toHaveBeenCalledWith(mockCwa, '/component/abc')
    expect(mocks.confirmChoice).toHaveBeenCalledWith(mocks.vueApp, expect.objectContaining({ lines: [
      { text: 'Sam is editing this.' },
      { text: 'Remove from here takes it off this location only. It stays in the other 2 places.' },
      { text: 'Permanently delete removes it from all 3 places.' },
      { text: 'Deleting can\'t be undone.', emphasis: 'danger' },
    ] }))
  })

  test('Delete from all X locations deletes the component without a second confirmation', async () => {
    inLocations(3)
    inStackPosition()
    revealChoosing('all')
    const wrapper = mountInfoTab()
    await flushPromises()

    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()

    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledTimes(1)
    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledWith({
      endpoint: '/component/abc',
      refreshEndpoints: ['/_/component_positions/p1'],
    }, true)
    expect(mockCwa.admin.emptyStack).toHaveBeenCalled()
  })

  test('Remove from here deletes only the closest position', async () => {
    inLocations(3)
    inStackPosition('/_/component_positions/p2', '/_/component_groups/g2')
    revealChoosing('here')
    const wrapper = mountInfoTab()
    await flushPromises()

    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()

    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledTimes(1)
    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledWith({
      endpoint: '/_/component_positions/p2',
      refreshEndpoints: ['/_/component_groups/g2'],
    }, true)
    expect(mockCwa.resourcesManager.updateResource).not.toHaveBeenCalled()
    expect(mockCwa.admin.emptyStack).toHaveBeenCalled()
  })

  test('the delete wrappers surround the chosen delete inside the deleting hold, and cwa:resource:deleted is told once it is done', async () => {
    inLocations(3)
    inStackPosition('/_/component_positions/p2', '/_/component_groups/g2')
    revealChoosing('here')
    const seen: unknown[] = []
    const stopWrapping = mockCwa.events.wrap('delete', async (action, next) => {
      seen.push({ ...action, held: mockCwa.resourcesManager.holdEdits.mock.calls.length, sent: mockCwa.resourcesManager.deleteResource.mock.calls.length })
      await next()
      seen.push('wrapper returned')
    })
    const stopListening = mockCwa.events.on('cwa:resource:deleted', payload => seen.push(['told', payload]))
    const wrapper = mountInfoTab()
    await flushPromises()

    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()
    stopWrapping()
    stopListening()

    expect(seen).toEqual([
      { name: 'delete', iri: '/component/abc', targetIri: '/_/component_positions/p2', recoverable: false, held: 1, sent: 0 },
      'wrapper returned',
      ['told', { iri: '/component/abc', targetIri: '/_/component_positions/p2', recoverable: false }],
    ])
  })

  test('a delete the API refuses rejects the wrapper\'s next with CwaActionRefused and tells nothing', async () => {
    inLocations(3)
    inStackPosition('/_/component_positions/p2', '/_/component_groups/g2')
    revealChoosing('here')
    mockCwa.resourcesManager.deleteResource.mockResolvedValueOnce(false)
    const seen: unknown[] = []
    const told = vi.fn()
    const stopWrapping = mockCwa.events.wrap('delete', async (_action, next) => {
      await next().catch(error => seen.push(error))
    })
    const stopListening = mockCwa.events.on('cwa:resource:deleted', told)
    const wrapper = mountInfoTab()
    await flushPromises()

    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()
    stopWrapping()
    stopListening()

    expect(seen).toEqual([expect.any(CwaActionRefused)])
    expect(told).not.toHaveBeenCalled()
  })

  test('a delete a wrapper stops deletes nothing, tells nothing and keeps the stack', async () => {
    inLocations(3)
    inStackPosition()
    revealChoosing('all')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const told = vi.fn()
    const stopWrapping = mockCwa.events.wrap('delete', async () => undefined)
    const stopListening = mockCwa.events.on('cwa:resource:deleted', told)
    const wrapper = mountInfoTab()
    await flushPromises()

    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()
    stopWrapping()
    stopListening()

    expect([mockCwa.resourcesManager.deleteResource.mock.calls.length, told.mock.calls.length, mockCwa.admin.emptyStack.mock.calls.length]).toEqual([0, 0, 0])
    expect(warn).toHaveBeenCalledExactlyOnceWith('[CWA] A \'delete\' wrapper stopped the action.')
  })

  test('Remove from here deletes the position through its group\'s write queue, so it cannot race an insert or reorder there (#415)', async () => {
    inLocations(3)
    inStackPosition('/_/component_positions/p2', '/_/component_groups/g2')
    revealChoosing('here')
    let deletedInQueue = false
    mockCwa.resourcesManager.queueComponentGroupWrite.mockImplementationOnce(async (_groupIri, write) => {
      const result = await write()
      deletedInQueue = mockCwa.resourcesManager.deleteResource.mock.calls.length === 1
      return result
    })
    const wrapper = mountInfoTab()
    await flushPromises()

    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()

    expect(mockCwa.resourcesManager.queueComponentGroupWrite).toHaveBeenCalledTimes(1)
    expect(mockCwa.resourcesManager.queueComponentGroupWrite).toHaveBeenCalledWith('/_/component_groups/g2', expect.any(Function))
    expect(deletedInQueue).toBe(true)
  })

  test('Remove from here with no group in the stack deletes the position directly', async () => {
    inLocations(3)
    inStackPosition('/_/component_positions/p2')
    closestStackItems.delete(CwaResourceTypes.COMPONENT_GROUP)
    revealChoosing('here')
    const wrapper = mountInfoTab()
    await flushPromises()

    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()

    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledWith({ endpoint: '/_/component_positions/p2', refreshEndpoints: [] }, true)
    expect(mockCwa.resourcesManager.queueComponentGroupWrite).not.toHaveBeenCalled()
  })

  test('Remove from here empties a page-data slot instead of deleting its position', async () => {
    inLocations(3)
    inStackPosition('/_/component_positions/dynamic', '/_/component_groups/g2')
    storedResources.set('/_/component_positions/dynamic', { pageDataProperty: 'heroComponent' })
    revealChoosing('here')
    const wrapper = mountInfoTab()
    await flushPromises()

    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()

    expect(mockCwa.resourcesManager.updateResource).toHaveBeenCalledWith({
      endpoint: '/page_data/pd1',
      data: { heroComponent: null },
      refreshEndpoints: ['/_/component_positions/dynamic'],
    })
    expect(mockCwa.resourcesManager.deleteResource).not.toHaveBeenCalled()
    expect(mockCwa.resourcesManager.queueComponentGroupWrite).not.toHaveBeenCalled()
    expect(mockCwa.admin.emptyStack).toHaveBeenCalled()
  })

  test('the stack is kept when the delete fails', async () => {
    inLocations(3)
    inStackPosition()
    revealChoosing('here')
    mockCwa.resourcesManager.deleteResource.mockResolvedValueOnce(false as any)
    const wrapper = mountInfoTab()
    await flushPromises()

    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()

    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalled()
    expect(mockCwa.admin.emptyStack).not.toHaveBeenCalled()
  })

  async function expectTodaysDelete() {
    const wrapper = mountInfoTab()
    await flushPromises()

    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()

    expect(mocks.confirmChoice).not.toHaveBeenCalled()
    expect(mocks.confirmResourceAction).toHaveBeenCalledWith(mocks.vueApp, 'delete', '/component/abc', expect.any(Function))
    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledWith({
      endpoint: '/component/abc',
      refreshEndpoints: ['/_/component_positions/p1'],
    }, true)
    expect(mockCwa.admin.emptyStack).toHaveBeenCalled()
  }

  test('Delete for a component in one location behaves as today', async () => {
    inLocations(1)
    inStackPosition()
    await expectTodaysDelete()
  })

  test('Delete falls back to today\'s confirmation when the usage request fails', async () => {
    usageResponses.set('/component/abc/usage', Promise.reject(new Error('Server Error')))
    inStackPosition()
    await expectTodaysDelete()
  })

  test('Delete falls back to today\'s confirmation when no position is in the stack', async () => {
    inLocations(3)
    await expectTodaysDelete()
  })

  test('Delete for a component not yet persisted does not read its usage', async () => {
    resourceData.value = { '@id': iri.value, '_metadata': { persisted: false } }
    inLocations(3)
    inStackPosition()
    await expectTodaysDelete()

    expect(mockCwa.fetch).not.toHaveBeenCalled()
  })

  describe('a draft of a live component (#461)', () => {
    const LIVE = '/component/live'
    const positionDelete = { endpoint: '/_/component_positions/p1', refreshEndpoints: ['/_/component_groups/g1'] }

    beforeEach(() => {
      resourceData.value = { ...publishable(false), _metadata: { persisted: true, publishable: { published: false } }, publishedResource: LIVE }
    })

    async function clickDelete() {
      const wrapper = mountInfoTab()
      await flushPromises()
      await wrapper.find('[data-testid="component-delete"] button').trigger('click')
      await flushPromises()
    }

    test('in one place, asks once with Delete draft beside Delete entire component, saying what each destroys and that neither can be undone', async () => {
      inLocations(1)
      inStackPosition()
      revealChoosing()

      await clickDelete()

      expect(mocks.confirmChoice).toHaveBeenCalledTimes(1)
      expect(mocks.confirmChoice).toHaveBeenCalledWith(mocks.vueApp, {
        title: 'Delete this component?',
        description: 'It has unpublished changes.',
        keep: 'Cancel',
        extra: 'Permanently delete draft',
        extraTone: 'danger',
        go: 'Permanently delete',
        work: expect.any(Function),
        lines: [
          { text: 'Permanently delete draft discards the unpublished changes. The live version stays.' },
          { text: 'Permanently delete removes the draft and the live version.' },
          { text: 'Neither can be undone.', emphasis: 'danger' },
        ],
      })
      expect(mockCwa.resourcesManager.deleteResource).not.toHaveBeenCalled()
    })

    test('Delete draft deletes only the draft, and keeps the component selected on its live version (#860)', async () => {
      inLocations(1)
      inStackPosition()
      revealChoosing('extra')

      await clickDelete()

      expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([[{ endpoint: '/component/abc', refreshEndpoints: ['/_/component_positions/p1'] }, true]])
      expect(mockCwa.admin.resourceStackManager.followPublished).toHaveBeenCalledWith('/component/abc', '/component/live')
      expect(mockCwa.admin.resourceStackManager.forcePublishedVersion.value).toBeUndefined()
      expect(mockCwa.admin.emptyStack).not.toHaveBeenCalled()
    })

    test('Delete draft is told as a delete of the draft, naming the live component', async () => {
      inLocations(1)
      inStackPosition()
      revealChoosing('extra')
      const told = vi.fn()
      const stopListening = mockCwa.events.on('cwa:resource:deleted', told)

      await clickDelete()
      stopListening()

      expect(told).toHaveBeenCalledExactlyOnceWith({ iri: LIVE, targetIri: '/component/abc', recoverable: false })
    })

    test('Delete entire component removes the draft and then the live component, so no position is left on either', async () => {
      inLocations(1)
      inStackPosition()
      revealChoosing('go')

      await clickDelete()

      expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([
        [{ endpoint: '/component/abc', refreshEndpoints: [] }, true],
        [{ endpoint: LIVE, refreshEndpoints: ['/_/component_positions/p1'] }, true],
      ])
      expect(mockCwa.admin.emptyStack).toHaveBeenCalled()
    })

    test('Delete stops, keeping the live component and the stack, when the draft is still there after its delete', async () => {
      inLocations(1)
      inStackPosition()
      revealChoosing('go')
      storedResources.set('/component/abc', resourceData.value)

      await clickDelete()

      expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledTimes(1)
      expect(mockCwa.admin.emptyStack).not.toHaveBeenCalled()
    })

    test('in several places, asks once with Remove from here, Delete draft and Delete entire component, which says it goes from all N places', async () => {
      inLocations(3)
      inStackPosition()
      revealChoosing()

      await clickDelete()

      expect(mocks.confirmChoice).toHaveBeenCalledWith(mocks.vueApp, {
        title: 'Delete this component?',
        description: 'It is used in 3 places and has unpublished changes.',
        keep: 'Cancel',
        extra: 'Remove from here',
        alternative: 'Permanently delete draft',
        alternativeTone: 'danger',
        go: 'Permanently delete',
        work: expect.any(Function),
        lines: [
          { text: 'Remove from here takes it off this location only. It stays in the other 2 places.' },
          { text: 'Permanently delete draft discards the unpublished changes. The live version stays.' },
          { text: 'Permanently delete removes the draft and the live version from all 3 places.' },
          { text: 'Neither delete can be undone.', emphasis: 'danger' },
        ],
      })
    })

    test('in several places, Remove from here deletes only this position', async () => {
      inLocations(3)
      inStackPosition()
      revealChoosing('extra')

      await clickDelete()

      expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([[positionDelete, true]])
      expect(mockCwa.resourcesManager.queueComponentGroupWrite).toHaveBeenCalledWith('/_/component_groups/g1', expect.any(Function))
    })

    test('in several places, Delete draft deletes only the draft', async () => {
      inLocations(3)
      inStackPosition()
      revealChoosing('alternative')

      await clickDelete()

      expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([[{ endpoint: '/component/abc', refreshEndpoints: ['/_/component_positions/p1'] }, true]])
    })

    test('in several places, Delete entire component removes the draft and then the live component', async () => {
      inLocations(3)
      inStackPosition()
      revealChoosing('go')

      await clickDelete()

      expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([
        [{ endpoint: '/component/abc', refreshEndpoints: [] }, true],
        [{ endpoint: LIVE, refreshEndpoints: ['/_/component_positions/p1'] }, true],
      ])
    })

    test('with no position in the stack, offers no Remove from here', async () => {
      inLocations(3)
      revealChoosing()

      await clickDelete()

      expect(mocks.confirmChoice).toHaveBeenCalledWith(mocks.vueApp, expect.objectContaining({ extra: 'Permanently delete draft', extraTone: 'danger', go: 'Permanently delete' }))
      expect(mocks.confirmChoice.mock.calls[0]![1]).not.toHaveProperty('alternative')
    })

    test('Cancel sends nothing and keeps the stack', async () => {
      inLocations(3)
      inStackPosition()
      revealChoosing()

      await clickDelete()

      expect(mockCwa.resourcesManager.deleteResource).not.toHaveBeenCalled()
      expect(mockCwa.admin.emptyStack).not.toHaveBeenCalled()
    })
  })

  describe('a draft that has never been published', () => {
    beforeEach(() => {
      resourceData.value = { ...publishable(false), _metadata: { persisted: true, publishable: { published: false } } }
    })

    async function clickDelete() {
      const wrapper = mountInfoTab()
      await flushPromises()
      await wrapper.find('[data-testid="component-delete"] button').trigger('click')
      await flushPromises()
    }

    test('in one place, asks with Delete draft alone, saying it deletes the component as there is no live version', async () => {
      inLocations(1)
      inStackPosition()
      revealChoosing()

      await clickDelete()

      expect(mocks.confirmChoice).toHaveBeenCalledWith(mocks.vueApp, {
        title: 'Delete this component?',
        description: 'It has never been published.',
        keep: 'Cancel',
        go: 'Permanently delete',
        work: expect.any(Function),
        lines: [
          { text: 'Permanently delete removes the component, as there is no live version to keep.' },
          { text: 'This can\'t be undone.', emphasis: 'danger' },
        ],
      })
    })

    test('in several places, offers Remove from here beside Delete draft, which says it goes from all N places', async () => {
      inLocations(3)
      inStackPosition()
      revealChoosing()

      await clickDelete()

      expect(mocks.confirmChoice).toHaveBeenCalledWith(mocks.vueApp, {
        title: 'Delete this component?',
        description: 'It is used in 3 places and has never been published.',
        keep: 'Cancel',
        extra: 'Remove from here',
        go: 'Permanently delete',
        work: expect.any(Function),
        lines: [
          { text: 'Remove from here takes it off this location only. It stays in the other 2 places.' },
          { text: 'Permanently delete removes it from all 3 places, as there is no live version to keep.' },
          { text: 'Deleting can\'t be undone.', emphasis: 'danger' },
        ],
      })
    })

    test('in two places, names the one other place', async () => {
      inLocations(2)
      inStackPosition()
      revealChoosing()

      await clickDelete()

      expect(mocks.confirmChoice.mock.calls[0]![1].lines[0]).toEqual({ text: 'Remove from here takes it off this location only. It stays in the other place.' })
    })

    test('Delete draft deletes the component once, without a second confirmation', async () => {
      inLocations(1)
      inStackPosition()
      revealChoosing('go')

      await clickDelete()

      expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([[{ endpoint: '/component/abc', refreshEndpoints: ['/_/component_positions/p1'] }, true]])
      expect(mockCwa.admin.emptyStack).toHaveBeenCalled()
    })
  })

  test('is one manager-tab row: the ID read-only, the usage, then the delete action after a divider, with no axe violations (#460)', async () => {
    usageResponses.set('/component/abc/usage', usage(3))
    const wrapper = mountInfoTab()
    await flushPromises()

    expect(wrapper.find('[data-testid="manager-tab"]').exists()).toBe(true)
    const id = wrapper.get('[data-testid="resource-id"] input')
    expect(id.attributes('readonly')).toBeDefined()
    expect((id.element as HTMLInputElement).value).toBe('/component/abc')
    expect(wrapper.get('[data-testid="resource-usage"]').text()).toBe('Used in 3 locations')
    const row = wrapper.get('[data-testid="manager-tab"]').html()
    expect(row.indexOf('cwa:bg-line')).toBeGreaterThan(row.indexOf('resource-usage'))
    expect(row.indexOf('cwa:bg-line')).toBeLessThan(row.indexOf('component-delete'))
    expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
  })

  test('the ID has Copy ID beside it, which copies the component\'s IRI for a bug report (#461)', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const wrapper = mountInfoTab()
    await flushPromises()

    const copy = wrapper.get('[data-testid="resource-id-copy"]')
    expect(copy.attributes('aria-label')).toBe('Copy ID')
    expect(copy.element.compareDocumentPosition(wrapper.get('[data-testid="resource-id"]').element) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
    await copy.trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('/component/abc')
    vi.unstubAllGlobals()
  })

  test('a component not added yet has no ID to copy (#461)', async () => {
    iri.value = NEW_RESOURCE_IRI
    const wrapper = mountInfoTab()
    await flushPromises()

    expect(wrapper.find('[data-testid="resource-id-copy"]').exists()).toBe(false)
  })
})

describe('Info tab — where the API has a Trash', () => {
  const P1 = '/_/component_positions/p1'
  const P2 = '/_/component_positions/p2'
  const P3 = '/_/component_positions/p3'

  beforeEach(() => {
    iri.value = '/component/abc'
    resourceData.value = { '@id': iri.value, '_metadata': { persisted: true } }
    storedResources.clear()
    closestStackItems.clear()
    inStackPosition(P1)
    mocks.hasTrash.mockResolvedValue(true)
  })

  afterEach(() => {
    usageResponses.clear()
    mocks.confirmChoice.mockReset()
    mocks.hasTrash.mockReset().mockResolvedValue(false)
    mocks.moveToTrash.mockReset().mockResolvedValue(true)
    mockCwa.resourcesManager.settleAll.mockReset().mockResolvedValue(undefined)
    canPublish.value = true
  })

  function usedIn(positions: string[], { pageData = 0, slot = 0 } = {}) {
    const place = { componentPosition: null, pageDataProperty: null, layout: null, renderedOn: [], renderedOnCount: 0 }
    usageResponses.set(`${iri.value}/usage`, Promise.resolve({ _data: {
      positionCount: positions.length + slot,
      pageDataCount: pageData,
      total: positions.length + slot + pageData,
      locations: [
        ...positions.map(componentPosition => ({ ...place, componentPosition })),
        ...Array.from({ length: slot }, (_, index) => ({ ...place, componentPosition: `/_/component_positions/slot${index}`, pageDataProperty: 'hero' })),
        ...Array.from({ length: pageData }, () => place),
      ],
    } }))
  }

  function draftOf(live?: string) {
    resourceData.value = { '@id': iri.value, '_metadata': { persisted: true, publishable: { published: false } }, ...(live ? { publishedResource: live } : {}) }
  }

  async function clickDelete() {
    const wrapper = mountInfoTab()
    await flushPromises()
    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()
  }

  const asked = () => mocks.confirmChoice.mock.calls[0]![1]

  test.each([
    ['a component', () => {}],
    ['a draft that has never been published', () => draftOf()],
  ])('Delete moves %s in one place to Trash without asking, as Undo is there, and closes the bar', async (_name, given) => {
    given()
    usedIn([P1])
    await clickDelete()
    expect(mocks.confirmChoice).not.toHaveBeenCalled()
    expect(mocks.moveToTrash.mock.calls).toEqual([['/component/abc', 'Text', [P1]]])
    expect(mockCwa.resourcesManager.deleteResource).not.toHaveBeenCalled()
    expect(mockCwa.admin.emptyStack).toHaveBeenCalledTimes(1)
  })

  test('moving to Trash is told as a delete that can be recovered', async () => {
    usedIn([P1])
    const told = vi.fn()
    const stopListening = mockCwa.events.on('cwa:resource:deleted', told)
    await clickDelete()
    stopListening()
    expect(told).toHaveBeenCalledExactlyOnceWith({ iri: '/component/abc', targetIri: '/component/abc', recoverable: true })
  })

  test('moving to Trash tells other windows it can be recovered', async () => {
    usedIn([P1])
    await clickDelete()
    expect(mocks.announceRemoving).toHaveBeenCalledExactlyOnceWith(mockCwa, '/component/abc', true)
  })

  test('the bar stays open when nothing moved', async () => {
    mocks.moveToTrash.mockResolvedValue(false)
    usedIn([P1])
    await clickDelete()
    expect(mocks.moveToTrash).toHaveBeenCalled()
    expect(mockCwa.admin.emptyStack).not.toHaveBeenCalled()
  })

  test('in several places, the question says each place goes to Trash on its own, with nothing said to be permanent', async () => {
    usedIn([P1, P2, P3])
    revealChoosing('all')
    await clickDelete()
    expect(asked()).toMatchObject({
      extra: 'Remove from here',
      go: 'Move to Trash',
      lines: [
        { text: 'Remove from here moves this place to Trash. It stays in the other 2 places.' },
        { text: 'Move to Trash takes it from all 3 places. Each place can be restored on its own.' },
      ],
    })
    expect(mocks.moveToTrash.mock.calls).toEqual([['/component/abc', 'Text', [P1, P2, P3]]])
    expect(mockCwa.resourcesManager.deleteResource).not.toHaveBeenCalled()
  })

  test('Remove from here moves only this place to Trash', async () => {
    usedIn([P1, P2])
    revealChoosing('here')
    const told = vi.fn()
    const stopListening = mockCwa.events.on('cwa:resource:deleted', told)
    await clickDelete()
    stopListening()
    expect(mocks.moveToTrash.mock.calls).toEqual([['/component/abc', 'Text', [P1]]])
    expect(told).toHaveBeenCalledExactlyOnceWith({ iri: '/component/abc', targetIri: P1, recoverable: true })
  })

  test('Delete asks from what was selected when pressed, and settles a save in flight only after the choice (#858)', async () => {
    usedIn([P1, P2])
    const order: string[] = []
    mocks.confirmChoice.mockImplementationOnce(async (_app: unknown, options: { work: (choice: string) => Promise<unknown> }) => {
      order.push(`asked with ${holds.value} held`)
      await options.work('go')
      return 'go'
    })
    mockCwa.resourcesManager.settleAll.mockImplementationOnce(async () => {
      order.push(`settled with ${holds.value} held`)
      iri.value = '/component/draft'
      resourceData.value = { '@id': '/component/draft', '_metadata': { persisted: true, publishable: { published: false } }, 'publishedResource': '/component/abc' }
    })
    mocks.moveToTrash.mockImplementationOnce(async () => {
      order.push('moved to Trash')
      return true
    })
    await clickDelete()
    expect(asked()).toMatchObject({ extra: 'Remove from here', go: 'Move to Trash' })
    expect(asked()).not.toHaveProperty('alternative')
    expect(order).toEqual(['asked with 0 held', 'settled with 1 held', 'moved to Trash'])
    expect(mockCwa.resourcesManager.settleAll).toHaveBeenCalledExactlyOnceWith('/component/abc')
    expect(mocks.moveToTrash.mock.calls).toEqual([['/component/abc', 'Text', [P1, P2]]])
  })

  test('Delete with nothing to ask holds new typing on the component from before it waits for saves until the delete has finished', async () => {
    usedIn([P1])
    const heldWhen: Record<string, number> = {}
    mockCwa.resourcesManager.settleAll.mockImplementationOnce(async () => {
      heldWhen.settling = holds.value
    })
    mocks.moveToTrash.mockImplementationOnce(async () => {
      heldWhen.deleting = holds.value
      return true
    })
    await clickDelete()
    expect(mockCwa.resourcesManager.holdEdits).toHaveBeenCalledExactlyOnceWith('/component/abc', 'deleting')
    expect(heldWhen).toEqual({ settling: 1, deleting: 1 })
    expect(holds.value).toBe(0)
  })

  test('a Delete after a failed save still offers its choices, and Permanently delete draft discards the draft', async () => {
    draftOf('/component/live')
    usedIn([P1])
    usageResponses.set('/component/live/usage', usageResponses.get('/component/abc/usage')!)
    mockCwa.resourcesManager.settleAll.mockResolvedValueOnce(undefined)
    revealChoosing('extra')
    await clickDelete()
    expect(asked()).toMatchObject({ extra: 'Permanently delete draft' })
    expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([[expect.objectContaining({ endpoint: '/component/abc' }), true]])
    expect(holds.value).toBe(0)
  })

  test('a draft of a live component still asks: the draft alone is deleted for good, the entire component goes to Trash', async () => {
    draftOf('/component/live')
    usedIn([P1])
    revealChoosing('go')
    await clickDelete()
    expect(asked()).toMatchObject({
      extra: 'Permanently delete draft',
      go: 'Move to Trash',
      lines: [
        { text: 'Permanently delete draft discards the unpublished changes. The live version stays.' },
        { text: 'Move to Trash takes the draft and the live version.' },
        { text: 'Deleting the draft can\'t be undone.', emphasis: 'danger' },
      ],
    })
    expect(mocks.moveToTrash.mock.calls).toEqual([['/component/abc', 'Text', [P1]]])
    expect(mockCwa.resourcesManager.deleteResource).not.toHaveBeenCalled()
  })

  test.each([
    ['page data holds it too', { pageData: 1 }],
    ['it fills a page data slot', { slot: 1 }],
  ])('when %s, deleting everywhere is still permanent and says so, while this place alone can go to Trash', async (_name, held) => {
    usedIn([P1], held)
    revealChoosing('all')
    await clickDelete()
    expect(asked().lines).toEqual([
      { text: 'Remove from here moves this place to Trash. It stays in the other place.' },
      { text: 'Permanently delete removes it from all 2 places.' },
      { text: 'Deleting can\'t be undone.', emphasis: 'danger' },
    ])
    expect(mocks.moveToTrash).not.toHaveBeenCalled()
    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledWith(expect.objectContaining({ endpoint: '/component/abc' }), true)
  })

  test('a component only page data holds keeps today\'s question and permanent delete', async () => {
    usedIn([], { pageData: 1 })
    await clickDelete()
    expect(mocks.moveToTrash).not.toHaveBeenCalled()
    expect(mocks.confirmResourceAction).toHaveBeenCalledWith(mocks.vueApp, 'delete', '/component/abc', expect.any(Function))
    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledWith({ endpoint: '/component/abc', refreshEndpoints: ['/_/component_positions/p1'] }, true)
  })

  test('where the API has no Trash, Delete asks and deletes for good as before', async () => {
    mocks.hasTrash.mockResolvedValue(false)
    usedIn([P1])
    await clickDelete()
    expect(mocks.hasTrash).toHaveBeenCalled()
    expect(mocks.moveToTrash).not.toHaveBeenCalled()
    expect(mocks.confirmResourceAction).toHaveBeenCalledWith(mocks.vueApp, 'delete', '/component/abc', expect.any(Function))
    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledWith({ endpoint: '/component/abc', refreshEndpoints: ['/_/component_positions/p1'] }, true)
  })

  test('someone who can\'t publish deletes their own draft for good, as Trash is not theirs to use', async () => {
    canPublish.value = false
    draftOf()
    usedIn([P1])
    revealChoosing('all')
    await clickDelete()
    expect(asked().lines.at(-1)).toEqual({ text: 'This can\'t be undone.', emphasis: 'danger' })
    expect(mocks.hasTrash).not.toHaveBeenCalled()
    expect(mocks.moveToTrash).not.toHaveBeenCalled()
    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledTimes(1)
  })
})

describe('Info tab — someone who cannot publish (#634)', () => {
  const REASON = 'Someone who can publish needs to do this.'

  beforeEach(() => {
    canPublish.value = false
    iri.value = '/component/abc'
    usageResponses.clear()
    storedResources.clear()
    closestStackItems.clear()
    mocks.confirmChoice.mockReset()
    mockCwa.resourcesManager.deleteResource.mockClear()
  })

  afterEach(() => {
    canPublish.value = true
  })

  async function clickDelete() {
    const wrapper = mountInfoTab()
    await flushPromises()
    const button = wrapper.find('[data-testid="component-delete"] button')
    await button.trigger('click')
    await flushPromises()
    return button
  }

  test.each([
    ['a live component', '/component/abc', publishable(true)],
    ['a component with no drafts', '/component/abc', { '@id': '/component/abc', '_metadata': { persisted: true } }],
    ['a scheduled draft', '/component/abc', { ...publishable(false), publishedAt: '2026-01-01T00:00:00Z' }],
    ['a position', '/_/component_positions/p1', { '@id': '/_/component_positions/p1' }],
    ['a group', '/_/component_groups/g1', { '@id': '/_/component_groups/g1' }],
  ])('Delete is shown, disabled, saying who can do it, for %s, and deletes nothing', async (_label, at, data) => {
    iri.value = at
    resourceData.value = data

    const button = await clickDelete()

    expect(button.attributes('aria-disabled')).toBe('true')
    expect(button.attributes('title')).toBe(REASON)
    expect(mocks.confirmChoice).not.toHaveBeenCalled()
    expect(mockCwa.resourcesManager.deleteResource).not.toHaveBeenCalled()
  })

  test('a draft of a live component in several places can delete its draft alone: Remove from here and Delete entire component are disabled', async () => {
    resourceData.value = { ...publishable(false), _metadata: { persisted: true, publishable: { published: false } }, publishedResource: '/component/live' }
    inLocations(3)
    inStackPosition()
    revealChoosing('alternative')

    await clickDelete()

    expect(mocks.confirmChoice.mock.calls[0]![1]).toMatchObject({ extra: 'Remove from here', alternative: 'Permanently delete draft', go: 'Permanently delete', blocked: { extra: REASON, go: REASON } })
    expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([[{ endpoint: '/component/abc', refreshEndpoints: ['/_/component_positions/p1'] }, true]])
  })

  test('a draft never published can still be deleted, and only Remove from here is disabled', async () => {
    resourceData.value = { ...publishable(false), _metadata: { persisted: true, publishable: { published: false } } }
    inLocations(3)
    inStackPosition()
    revealChoosing('go')

    await clickDelete()

    expect(mocks.confirmChoice.mock.calls[0]![1]).toMatchObject({ extra: 'Remove from here', go: 'Permanently delete', blocked: { extra: REASON } })
    expect(mocks.confirmChoice.mock.calls[0]![1].blocked.go).toBeUndefined()
    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledTimes(1)
  })
})

describe('Info tab — Delete holds the component only once a choice is made (#858)', () => {
  const LIVE = '/component/abc'
  const DRAFT = '/component/draft'
  const P1 = '/_/component_positions/p1'

  beforeEach(() => {
    iri.value = LIVE
    resourceData.value = { '@id': LIVE, '_metadata': { persisted: true } }
    usageResponses.clear()
    storedResources.clear()
    closestStackItems.clear()
    inStackPosition(P1)
  })

  afterEach(() => {
    mocks.confirmChoice.mockReset()
    mocks.confirmResourceAction.mockReset()
    mockCwa.resourcesManager.settleAll.mockReset().mockResolvedValue(undefined)
    mockCwa.resourcesManager.deleteResource.mockReset().mockResolvedValue(undefined)
  })

  async function clickDelete() {
    const wrapper = mountInfoTab()
    await flushPromises()
    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()
  }

  function answering(choice: 'go' | 'extra' | 'alternative' | undefined, seen: Record<string, unknown>) {
    return async (_app: unknown, options: { work?: (chosen: string) => Promise<unknown> }) => {
      seen.heldWhileAsked = holds.value
      seen.settledWhileAsked = mockCwa.resourcesManager.settleAll.mock.calls.length
      seen.announcedWhileAsked = mocks.announceRemoving.mock.calls.length
      choice && await options.work?.(choice)
      return choice
    }
  }

  test.each([
    ['the question with choices', 3, mocks.confirmChoice],
    ['the simple question', 1, mocks.confirmResourceAction],
  ])('while %s is open nothing is held, settled or told to others, so typing goes on', async (_name, total, confirm) => {
    inLocations(total)
    const seen: Record<string, unknown> = {}
    confirm.mockImplementationOnce(answering(undefined, seen) as never)

    await clickDelete()

    expect(seen).toEqual({ heldWhileAsked: 0, settledWhileAsked: 0, announcedWhileAsked: 0 })
    expect(mockCwa.resourcesManager.holdEdits).not.toHaveBeenCalled()
    expect(mockCwa.resourcesManager.settleAll).not.toHaveBeenCalled()
    expect(mocks.announceRemoving).not.toHaveBeenCalled()
  })

  test('on the choice it holds typing, settles a save on its way, then deletes, all inside the confirm\'s work, and lets go after', async () => {
    inLocations(3)
    const order: string[] = []
    mocks.confirmChoice.mockImplementationOnce(async (_app: unknown, options: { work: (chosen: string) => Promise<unknown> }) => {
      order.push('asked')
      await options.work('go')
      order.push(`work done with ${holds.value} held`)
      return 'go'
    })
    mockCwa.resourcesManager.settleAll.mockImplementationOnce(async () => {
      order.push(`settled with ${holds.value} held`)
    })
    mockCwa.resourcesManager.deleteResource.mockImplementationOnce(async () => {
      order.push(`deleted with ${holds.value} held`)
      return undefined
    })

    await clickDelete()

    expect(order).toEqual(['asked', 'settled with 1 held', 'deleted with 1 held', 'work done with 0 held'])
    expect(mockCwa.resourcesManager.holdEdits).toHaveBeenCalledExactlyOnceWith(LIVE, 'deleting')
  })

  test('a save that fails while it settles never stops the delete', async () => {
    inLocations(1)
    mockCwa.resourcesManager.settleAll.mockRejectedValueOnce(new Error('The save failed'))

    await clickDelete()

    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledWith({ endpoint: LIVE, refreshEndpoints: [P1] }, true)
    expect(holds.value).toBe(0)
    expect(mockCwa.admin.emptyStack).toHaveBeenCalled()
  })

  test.each([
    ['Permanently delete', 'go'],
    ['Permanently delete draft', 'alternative'],
  ] as const)('%s tells other windows the component is being deleted once chosen, and that it ended once done', async (_label, choice) => {
    resourceData.value = { '@id': LIVE, '_metadata': { persisted: true, publishable: { published: false } }, 'publishedResource': '/component/live' }
    inLocations(3)
    const order: string[] = []
    mocks.announceRemoving.mockImplementationOnce(() => {
      order.push('announced')
      return () => order.push('ended')
    })
    mockCwa.resourcesManager.deleteResource.mockImplementation(async () => {
      order.push('deleted')
      return undefined
    })
    revealChoosing(choice)

    await clickDelete()

    expect(mocks.announceRemoving).toHaveBeenCalledExactlyOnceWith(mockCwa, LIVE, false)
    expect(order[0]).toBe('announced')
    expect(order.at(-1)).toBe('ended')
  })

  test('Remove from here tells no one, as the component stays', async () => {
    inLocations(3)
    revealChoosing('here')

    await clickDelete()

    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalled()
    expect(mocks.announceRemoving).not.toHaveBeenCalled()
  })

  test('deleting a group tells no one, as it is not a component', async () => {
    iri.value = '/_/component_groups/g1'
    resourceData.value = { '@id': iri.value }

    await clickDelete()

    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledWith(expect.objectContaining({ endpoint: '/_/component_groups/g1' }), true)
    expect(mocks.announceRemoving).not.toHaveBeenCalled()
  })

  test('a draft made by a save settled after the choice is deleted first, so the live component\'s delete leaves nothing behind', async () => {
    inLocations(1)
    mockCwa.resourcesManager.settleAll.mockImplementationOnce(async () => {
      related.set(LIVE, DRAFT)
      related.set(DRAFT, LIVE)
    })

    await clickDelete()

    expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([
      [{ endpoint: DRAFT, refreshEndpoints: [] }, true],
      [{ endpoint: LIVE, refreshEndpoints: [P1] }, true],
    ])
    expect(mockCwa.admin.emptyStack).toHaveBeenCalled()
  })

  const LATE = '/component/late'

  function movedOnto(component: Record<string, any>) {
    storedResources.set(LIVE, { '@id': LIVE, '@type': 'Text', '_metadata': { persisted: true, publishable: { published: true } } })
    storedResources.set(P1, { '@id': P1, 'component': LIVE })
    mockCwa.resourcesManager.deleteResource.mockImplementation(async ({ endpoint }: { endpoint: string }) => {
      if (endpoint === LIVE) {
        storedResources.delete(LIVE)
        storedResources.set(P1, { '@id': P1, 'component': LATE })
        storedResources.set(LATE, { '@id': LATE, ...component })
      }
      return undefined
    })
  }

  const deletedLive = [{ endpoint: LIVE, refreshEndpoints: [P1] }, true]

  test('a draft someone else made while it was deleted, which the API moved its place onto, is deleted too when the store links it to the deleted live version', async () => {
    inLocations(1)
    movedOnto({ '@type': 'Text', 'publishedResource': LIVE, '_metadata': { publishable: { published: false } } })

    await clickDelete()

    expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([deletedLive, [{ endpoint: LATE, refreshEndpoints: [P1] }, true]])
  })

  test('a draft the store linked to the live version while it was deleted is deleted too, though the API cleared that link before it was read again', async () => {
    inLocations(1)
    movedOnto({ '@type': 'Text', '_metadata': { publishable: { published: false } } })
    const deleteLive = mockCwa.resourcesManager.deleteResource.getMockImplementation()!
    mockCwa.resourcesManager.deleteResource.mockImplementation(async (event: { endpoint: string }) => {
      if (event.endpoint === LIVE) {
        related.set(LIVE, LATE)
        related.delete(LIVE)
      }
      return deleteLive(event)
    })

    await clickDelete()

    expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([deletedLive, [{ endpoint: LATE, refreshEndpoints: [P1] }, true]])
  })

  test.each([
    ['an unpublished component of the same type someone pointed it at meanwhile (Use here, a restore from Trash)', { '@type': 'Text', '_metadata': { publishable: { published: false } } }],
    ['a live component', { '@type': 'Text', '_metadata': { publishable: { published: true } } }],
    ['a draft of another live component', { '@type': 'Text', 'publishedResource': '/component/elsewhere', '_metadata': { publishable: { published: false } } }],
  ])('a component its place holds afterwards is left on the page, where the admin can see it, unless it is provably the deleted live\'s draft: %s', async (_name, component) => {
    inLocations(1)
    movedOnto(component)

    await clickDelete()

    expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([deletedLive])
  })

  test('a component its place holds afterwards that this window has not loaded is left alone, and not read', async () => {
    inLocations(1)
    movedOnto({})
    mockCwa.resourcesManager.deleteResource.mockImplementation(async ({ endpoint }: { endpoint: string }) => {
      endpoint === LIVE && storedResources.set(P1, { '@id': P1, 'component': LATE })
      return undefined
    })

    await clickDelete()

    expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([deletedLive])
    expect(mockCwa.fetchResource).not.toHaveBeenCalled()
  })

  test.each([
    ['still holds the deleted component, as its refresh failed', { '@id': P1, 'component': LIVE }],
    ['is a page data slot, whose component is the page data\'s', { '@id': P1, 'component': '/component/other', 'pageDataProperty': 'hero' }],
  ])('nothing else is deleted when its place %s', async (_name, position) => {
    inLocations(1)
    storedResources.set(P1, position)

    await clickDelete()

    expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([[{ endpoint: LIVE, refreshEndpoints: [P1] }, true]])
  })

  test('a failed delete deletes no late draft and keeps the stack', async () => {
    inLocations(1)
    storedResources.set(P1, { '@id': P1, 'component': '/component/other' })
    mockCwa.resourcesManager.deleteResource.mockResolvedValueOnce(false as never)

    await clickDelete()

    expect(mockCwa.resourcesManager.deleteResource).toHaveBeenCalledOnce()
    expect(mockCwa.admin.emptyStack).not.toHaveBeenCalled()
  })
})

describe('Info tab — the live version selected while a draft exists (#858)', () => {
  const LIVE = '/component/abc'
  const DRAFT = '/component/draft'
  const P1 = '/_/component_positions/p1'

  beforeEach(() => {
    iri.value = LIVE
    resourceData.value = { '@id': LIVE, '_metadata': { persisted: true, publishable: { published: true } } }
    usageResponses.clear()
    storedResources.clear()
    closestStackItems.clear()
    inStackPosition(P1)
    inLocations(1)
    related.set(LIVE, DRAFT)
    related.set(DRAFT, LIVE)
    mockCwa.admin.resourceStackManager.forcePublishedVersion.value = true
  })

  afterEach(() => {
    mocks.confirmChoice.mockReset()
    mocks.confirmResourceAction.mockReset()
    mockCwa.resourcesManager.deleteResource.mockReset().mockResolvedValue(undefined)
  })

  async function clickDelete() {
    const wrapper = mountInfoTab()
    await flushPromises()
    await wrapper.find('[data-testid="component-delete"] button').trigger('click')
    await flushPromises()
  }

  test('Permanently delete draft is told as a delete of the draft, with the live version selected', async () => {
    revealChoosing('extra')
    const told = vi.fn()
    const stopListening = mockCwa.events.on('cwa:resource:deleted', told)

    await clickDelete()
    stopListening()

    expect(told).toHaveBeenCalledExactlyOnceWith({ iri: LIVE, targetIri: DRAFT, recoverable: false })
  })

  test('asks with the choice that names the draft, never the simple question', async () => {
    await clickDelete()

    expect(mocks.confirmResourceAction).not.toHaveBeenCalled()
    expect(mocks.confirmChoice.mock.calls[0]![1]).toMatchObject({
      description: 'It has unpublished changes.',
      extra: 'Permanently delete draft',
      go: 'Permanently delete',
      lines: [
        { text: 'Permanently delete draft discards the unpublished changes. The live version stays.' },
        { text: 'Permanently delete removes the draft and the live version.' },
        { text: 'Neither can be undone.', emphasis: 'danger' },
      ],
    })
  })

  test('where the API has a Trash it still asks, rather than moving it there unasked', async () => {
    mocks.hasTrash.mockResolvedValueOnce(true)
    usageResponses.set(`${LIVE}/usage`, Promise.resolve({ _data: { positionCount: 1, pageDataCount: 0, total: 1, locations: [{ componentPosition: P1, pageDataProperty: null, layout: null, renderedOn: [], renderedOnCount: 0 }] } }))

    await clickDelete()

    expect(mocks.confirmChoice.mock.calls[0]![1]).toMatchObject({ extra: 'Permanently delete draft', go: 'Move to Trash' })
    expect(mocks.moveToTrash).not.toHaveBeenCalled()
  })

  test('Permanently delete draft deletes the draft and keeps the live version selected', async () => {
    revealChoosing('extra')

    await clickDelete()

    expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([[{ endpoint: DRAFT, refreshEndpoints: [P1] }, true]])
    expect(mockCwa.admin.emptyStack).not.toHaveBeenCalled()
    expect(mockCwa.admin.resourceStackManager.followPublished).not.toHaveBeenCalled()
    expect(mockCwa.admin.resourceStackManager.forcePublishedVersion.value).toBeUndefined()
  })

  test('Permanently delete removes the draft and then the live version', async () => {
    revealChoosing('go')

    await clickDelete()

    expect(mockCwa.resourcesManager.deleteResource.mock.calls).toEqual([
      [{ endpoint: DRAFT, refreshEndpoints: [] }, true],
      [{ endpoint: LIVE, refreshEndpoints: [P1] }, true],
    ])
    expect(mockCwa.admin.emptyStack).toHaveBeenCalled()
  })
})
