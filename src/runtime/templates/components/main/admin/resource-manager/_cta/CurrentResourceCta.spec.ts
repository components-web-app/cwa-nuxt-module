// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import CurrentResourceCta from './CurrentResourceCta.vue'
import * as cwaComposable from '#cwa/composables/cwa'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'
import { NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import { announceKey } from '#cwa/templates/components/core/ui/field-keys'
import { barActionKey } from '#cwa/admin/editing/action-focus'
import { registerInstance } from '#cwa/admin/editing/manageable-instances'
import { CwaServices } from '#cwa/cwa-services'
import { registerBarStatus, registerInlineEditor } from '#cwa/admin/editing/inline-editors'

const confirm = vi.hoisted(() => vi.fn())
const live = vi.hoisted(() => ({ peers: [] as Record<string, unknown>[] }))

vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#app/nuxt', async importOriginal => ({ ...await importOriginal<object>(), tryUseNuxtApp: () => ({ runWithContext: (run: () => unknown) => run() }) }))
vi.mock('#cwa/resources/realtime-view', () => ({ realtimeView: () => ({ load: async () => ({ inOtherVersion: () => live.peers }) }) }))

const ButtonStub = {
  name: 'CwaUiButton',
  props: ['label', 'shortLabel', 'disabled', 'disabledReason', 'options', 'loading', 'largeIcon', 'onBlocked'],
  emits: ['click', 'select'],
  template: '<button type="button" :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
}

const stubs = { Button: ButtonStub }

function flatten(entries: any[]) {
  return entries.flatMap(entry => 'items' in entry ? entry.items : [entry])
}

function stackState() {
  const state = reactive<Record<string, any>>({})
  return {
    getState: vi.fn((key: string) => state[key]),
    setState: vi.fn((key: string, value: any) => {
      state[key] = value
    }),
  }
}

function mountCta(fieldStates?: Record<string, unknown>) {
  const updateResource = vi.fn().mockResolvedValue(undefined)
  const $cwa = {
    services: new CwaServices(),
    resourcesManager: { updateResource },
    resources: {
      getResource: vi.fn((iri: string) => ({ value: fieldStates && iri === '/component/live' ? { fieldStates } : undefined })),
      findAllPublishableIris: vi.fn((iri: string) => [iri, '/component/live']),
    },
    admin: { resourceStackManager: { resourceStack: { value: [] }, showManager: ref(true), ...stackState() } },
  }
  vi.spyOn(cwaComposable, 'useCwa').mockReturnValue($cwa as any)
  const showFirst = vi.fn(() => true)
  registerBarStatus($cwa, { open: vi.fn(() => false), showFirst })
  const wrapper = mount(CurrentResourceCta, {
    props: {
      currentIri: '/component/draft',
      resource: {
        '@id': '/component/draft',
        '@type': 'HtmlContent',
        '_metadata': { persisted: true, publishable: { published: false } },
      } as any,
    },
    global: { stubs },
  })
  return { wrapper, updateResource, showFirst }
}

const cloneModeCwas: any[] = []

describe('CurrentResourceCta', () => {
  afterEach(() => {
    cloneModeCwas.splice(0).forEach($cwa => useCloneMode($cwa).end())
    confirm.mockReset()
    live.peers = []
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  test('a draft that is not being scheduled offers Publish now as the main action (#459)', () => {
    const { wrapper } = mountCta()

    expect(wrapper.findComponent(ButtonStub).props('label')).toBe('Publish now')
    expect(wrapper.findComponent(ButtonStub).props('disabled')).toBe(false)
  })

  test('a field holding a value it refuses to send disables Publish now, and pressing it opens what the bar status opens instead of publishing', async () => {
    const { wrapper, updateResource, showFirst } = mountCta({ title: { status: 'saved', waiting: false, slow: false }, rawPath: { status: 'error', waiting: false, slow: false, error: { kind: 'invalid', message: 'Use a full address' } } })
    const button = wrapper.findComponent(ButtonStub)

    expect(button.props('disabled')).toBe(true)
    expect(button.props('disabledReason')).toBe('Fix the field that can’t be saved first')
    button.props('onBlocked')()

    expect(showFirst).toHaveBeenCalledOnce()
    expect(updateResource).not.toHaveBeenCalled()
  })

  test('a Publish held back by a failed save or a conflict opens what the bar status opens', async () => {
    const { wrapper, updateResource, showFirst } = mountCta()
    updateResource.mockImplementation(async (event: { onHeld?: () => void }) => {
      event.onHeld?.()
      return undefined
    })

    await wrapper.find('button').trigger('click')
    await flushPromises()

    expect(updateResource).toHaveBeenCalledOnce()
    expect(showFirst).toHaveBeenCalledOnce()
  })

  test('a Publish that goes ahead opens nothing', async () => {
    const { wrapper, updateResource, showFirst } = mountCta()
    updateResource.mockResolvedValue({ '@id': '/component/draft', '_metadata': { publishable: { published: true } } })

    await wrapper.find('button').trigger('click')
    await flushPromises()

    expect(updateResource).toHaveBeenCalledOnce()
    expect(showFirst).not.toHaveBeenCalled()
  })

  test('a failed save does not disable Publish now, which sends waiting saves first', () => {
    const { wrapper } = mountCta({ rawPath: { status: 'error', waiting: false, slow: false, error: { kind: 'server', status: 500, message: 'Down' } } })

    expect(wrapper.findComponent(ButtonStub).props('disabled')).toBe(false)
    expect(wrapper.findComponent(ButtonStub).props('onBlocked')).toBeUndefined()
  })

  test('below sm Publish now reads Publish, so the tab strip keeps its room on a phone (#460)', () => {
    const { wrapper } = mountCta()

    expect(wrapper.findComponent(ButtonStub).props('shortLabel')).toBe('Publish')
  })

  test('the bar CTA\'s ⋮ asks for the large icon', () => {
    const { wrapper } = mountCta()
    expect(wrapper.findComponent(ButtonStub).props('largeIcon')).toBe(true)
  })

  test('Publish publishes the draft by the API\'s clock, sending "now" (#381)', async () => {
    vi.useFakeTimers({ now: new Date('2026-09-25T12:00:00Z'), toFake: ['Date'] })
    const { wrapper, updateResource } = mountCta()

    expect(wrapper.text()).toBe('Publish now')
    await wrapper.find('button').trigger('click')
    await flushPromises()

    expect(updateResource).toHaveBeenCalledTimes(1)
    expect(updateResource).toHaveBeenCalledWith({
      endpoint: '/component/draft',
      data: { publishedAt: 'now' },
      retry: expect.any(Function),
      onHeld: expect.any(Function),
    })
  })

  test('Publish asks first while someone has the live version open, and Cancel publishes nothing', async () => {
    live.peers = [{ user: { id: '/users/sam', name: 'Sam' }, isSelf: false, state: 'selected' }]
    confirm.mockResolvedValueOnce(false)
    const { wrapper, updateResource } = mountCta()

    await wrapper.find('button').trigger('click')
    await flushPromises()

    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Publish over Sam\'s changes?', description: 'Sam has the live version open.' }))
    expect(updateResource).not.toHaveBeenCalled()
  })

  describe('publishing a draft from the pinned action (#459)', () => {
    const NOW = new Date('2026-09-25T12:00:00Z')

    function mountDraft(publishedAt?: string) {
      let finish: (saved?: unknown) => void = () => {}
      const updateResource = vi.fn(() => new Promise((resolve) => {
        finish = resolve
      }))
      const stack = { resourceStack: { value: [] }, ...stackState() }
      const $cwa = {
        services: new CwaServices(),
        resourcesManager: { updateResource },
        resources: { getResource: vi.fn(() => ({ value: undefined })), findAllPublishableIris: vi.fn((iri: string) => [iri]) },
        admin: { resourceStackManager: stack },
      }
      vi.spyOn(cwaComposable, 'useCwa').mockReturnValue($cwa as any)
      const wrapper = mount(CurrentResourceCta, {
        props: {
          currentIri: '/component/draft',
          resource: { '@id': '/component/draft', '@type': 'HtmlContent', publishedAt, '_metadata': { persisted: true, publishable: { published: false } } } as any,
        },
        global: { stubs },
      })
      const button = () => wrapper.findComponent(ButtonStub)
      const labels = () => flatten(button().props('options') as any[]).map(option => option.label)
      return { wrapper, button, labels, stack, updateResource, finish: (saved?: unknown) => finish(saved) }
    }

    test('offers Cancel schedule only for a draft that is scheduled, not for one with scheduling on and no date yet', async () => {
      vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
      expect(mountDraft('2026-10-01T08:00:00Z').labels()).toContain('Cancel schedule')

      const unscheduled = mountDraft()
      unscheduled.stack.setState('publishScheduling', true)
      await nextTick()
      expect(unscheduled.button().props('label')).toBe('Schedule')
      expect(unscheduled.labels()).not.toContain('Cancel schedule')
    })

    test('choosing Cancel schedule clears the draft\'s publication date', async () => {
      vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
      const { button, updateResource } = mountDraft('2026-10-01T08:00:00Z')

      button().vm.$emit('select', { label: 'Cancel schedule', value: 'cancel-schedule' })
      await flushPromises()

      expect(updateResource).toHaveBeenCalledTimes(1)
      expect(updateResource).toHaveBeenCalledWith({ endpoint: '/component/draft', data: { publishedAt: null }, retry: expect.any(Function), onHeld: expect.any(Function) })
    })

    test('with scheduling on the main action reads Schedule and is disabled until a date is chosen, saying why', async () => {
      vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
      const { wrapper, button, stack, updateResource } = mountDraft()
      stack.setState('publishScheduling', true)
      await nextTick()

      expect(button().props('label')).toBe('Schedule')
      expect(button().props('disabled')).toBe(true)
      expect(button().props('disabledReason')).toBe('Choose a date first')

      stack.setState('publishScheduleValue', '2026-10-01T08:00:00.000Z')
      await nextTick()
      expect(button().props('disabled')).toBe(false)
      await wrapper.find('button').trigger('click')
      expect(updateResource).toHaveBeenCalledWith({ endpoint: '/component/draft', data: { publishedAt: '2026-10-01T08:00:00.000Z' }, retry: expect.any(Function), onHeld: expect.any(Function) })
    })

    test('shows loading while publishing, and a second press does not publish twice', async () => {
      const { wrapper, button, updateResource, finish } = mountDraft()

      await wrapper.find('button').trigger('click')
      await nextTick()
      expect(button().props('loading')).toBe(true)
      await wrapper.find('button').trigger('click')
      expect(updateResource).toHaveBeenCalledTimes(1)

      finish({ '@id': '/component/draft' })
      await flushPromises()
      expect(button().props('loading')).toBe(false)
    })
  })

  describe('adding into a group with a maximum (#398)', () => {
    const groupIri = '/_/component_groups/g1'

    function mountFor(currentIri: string, group: Record<string, any>) {
      const groups: Record<string, any> = { [groupIri]: { data: { '@id': groupIri, ...group } } }
      const $cwa = {
        services: new CwaServices(),
        resourcesManager: { updateResource: vi.fn(), initAddResource: vi.fn() },
        resources: { getResource: vi.fn((iri: string) => ({ value: groups[iri] })) },
        admin: { resourceStackManager: { resourceStack: { value: [{ iri: '/component/c1' }, { iri: '/_/component_positions/p1' }, { iri: groupIri }, { iri: '/_/layouts/l1' }] }, ...stackState() } },
      }
      vi.spyOn(cwaComposable, 'useCwa').mockReturnValue($cwa as any)
      const wrapper = mount(CurrentResourceCta, {
        props: {
          currentIri,
          resource: { '@id': currentIri, '_metadata': { persisted: true } } as any,
        },
        global: { stubs },
      })
      const options = flatten(wrapper.findComponent(ButtonStub).props('options') as any[])
      return { labels: options.filter(option => !option.disabled).map(option => option.label), disabled: options.filter(option => option.disabled) }
    }

    test('offers Clone and Move when the component\'s own group is full, with one disabled add row that says why (#157, #398, #409, #459)', () => {
      const { labels, disabled } = mountFor('/component/c1', { maxComponents: 1, componentPositions: ['/_/component_positions/p1'], reference: 'Main content' })

      expect(labels).toEqual(['Clone', 'Move'])
      expect(disabled).toEqual([expect.objectContaining({ label: 'Add before or after', disabledReason: 'This group is full: 1 of 1 components.' })])
    })

    test.each([
      [groupIri, ['Add to start', 'Add to end']],
      ['/component/c1', ['Add before', 'Add after', 'Clone', 'Move']],
      ['/_/component_positions/p1', ['Add before', 'Add after']],
    ])('offers adding for %s while its group has room', (currentIri, expected) => {
      const { labels } = mountFor(currentIri, { maxComponents: 2, componentPositions: ['/_/component_positions/p1'] })

      expect(labels).toEqual(expected)
    })

    test.each([
      groupIri,
      '/component/c1',
      '/_/component_positions/p1',
    ])('does not offer adding for %s when its group is full', (currentIri) => {
      const { labels } = mountFor(currentIri, { maxComponents: 1, componentPositions: ['/_/component_positions/p1'] })

      expect(labels.filter(label => label.startsWith('Add'))).toEqual([])
    })
  })

  describe('clone (#157)', () => {
    function textElement(text: string) {
      const element = document.createElement('div')
      element.textContent = text
      return element
    }

    function mountClone(currentIri: string, metadata: Record<string, any> = { persisted: true }, ops: { stack?: string[], byId?: Record<string, any>, isEditingLayout?: boolean, pageDataOf?: Record<string, string>, publishable?: string[][] } = {}) {
      const emptyStack = vi.fn()
      const $cwa = {
        services: new CwaServices(),
        resourcesManager: { updateResource: vi.fn(), initAddResource: vi.fn() },
        resources: {
          getResource: vi.fn((iri: string) => ({ value: ops.byId?.[iri] ? { data: ops.byId[iri] } : undefined })),
          pageDataIriOf: vi.fn((iri: string) => ({ value: ops.pageDataOf?.[iri] })),
          findAllPublishableIris: vi.fn((iri: string) => ops.publishable?.find(set => set.includes(iri)) ?? [iri]),
          displayPageIri: { value: undefined },
        },
        auth: { user: { '@id': '/_/users/1' } },
        admin: {
          isEditing: true,
          emptyStack,
          resourceStackManager: {
            resourceStack: { value: (ops.stack ?? [currentIri]).map(iri => ({ iri })) },
            currentStackItem: { value: { iri: currentIri, displayName: 'Hero Section', domElements: { value: [textElement('  Shared source\n component ')] } } },
            isEditingLayout: { value: ops.isEditingLayout ?? false },
            ...stackState(),
          },
        },
      }
      cloneModeCwas.push($cwa)
      vi.spyOn(cwaComposable, 'useCwa').mockReturnValue($cwa as any)
      const wrapper = mount(CurrentResourceCta, {
        props: {
          currentIri,
          resource: { '@id': currentIri, '@type': 'HtmlContent', '_metadata': metadata } as any,
        },
        global: { stubs },
      })
      const button = wrapper.findComponent(ButtonStub)
      const options = button.exists() ? flatten(button.props('options') as any[]) : []
      return { $cwa, button, options, labels: options.map(option => option.label), emptyStack }
    }

    test('offers Clone for a persisted component', () => {
      const { options } = mountClone('/component/c1')

      expect(options).toContainEqual({ label: 'Clone', value: 'clone', testId: 'component-menu-clone' })
    })

    test.each([
      ['/component/c1', { persisted: false, adding: { instantAdd: false, endpoint: '/component/html_contents', isPublishable: true } }],
      [NEW_RESOURCE_IRI, { persisted: false, adding: { instantAdd: false, endpoint: '/component/html_contents', isPublishable: true } }],
    ])('does not offer Clone for a component being added (%s)', (currentIri, metadata) => {
      const { labels } = mountClone(currentIri, metadata)

      expect(labels).not.toContain('Clone')
    })

    test.each([
      '/_/component_positions/p1',
      '/_/component_groups/g1',
    ])('does not offer Clone for a position or a group (%s)', (currentIri) => {
      const { labels } = mountClone(currentIri)

      expect(labels).not.toContain('Clone')
    })

    test('choosing Clone starts clone mode with the component IRI and name and empties the stack', async () => {
      const { $cwa, button, emptyStack } = mountClone('/component/c1')

      button.vm.$emit('select', { label: 'Clone', value: 'clone' })
      await flushPromises()

      expect(useCloneMode($cwa as any).source.value).toEqual({ iri: '/component/c1', name: 'Hero Section', excerpt: 'Shared source component' })
      expect(emptyStack).toHaveBeenCalledTimes(1)
      expect($cwa.resourcesManager.initAddResource).not.toHaveBeenCalled()
    })

    test('choosing Clone holds the position it was started from, also a page-data slot\'s, so that instance is outlined apart from the others', async () => {
      const { $cwa, button } = mountClone('/component/c1', { persisted: true }, { stack: ['/component/c1', '/_/component_positions/p1', '/_/component_groups/g1'], byId: { '/_/component_positions/p1': { pageDataProperty: 'hero' } } })

      button.vm.$emit('select', { label: 'Clone', value: 'clone' })
      await flushPromises()

      expect(useCloneMode($cwa as any).source.value).toEqual({ iri: '/component/c1', name: 'Hero Section', excerpt: 'Shared source component', positionIri: '/_/component_positions/p1' })
    })

    describe('move (#409)', () => {
      const POSITION = '/_/component_positions/p1'
      const GROUP = '/_/component_groups/g1'
      const stack = ['/component/c1', POSITION, GROUP]

      test('offers Move for a persisted component in a position', () => {
        const { options } = mountClone('/component/c1', { persisted: true }, { stack, byId: { [POSITION]: { componentGroup: GROUP } } })

        expect(options).toContainEqual({ label: 'Move', value: 'move', testId: 'component-menu-move' })
      })

      test.each([
        ['with no position in the stack', { stack: ['/component/c1'] }],
        ['in a dynamic position, as a visitor sees it', { stack, byId: { [POSITION]: { _metadata: { isDynamicPosition: true } } } }],
      ])('does not offer Move %s', (_label, ops) => {
        const { labels } = mountClone('/component/c1', { persisted: true }, ops)

        expect(labels).not.toContain('Move')
      })

      describe('from a page-data slot (#415)', () => {
        const PAGE_DATA = '/page_data/article-1'
        const DRAFT = '/component/c1-draft'
        const slot = { [POSITION]: { pageDataProperty: 'hero', componentGroup: GROUP, _metadata: { isDynamicPosition: true } } }

        test('offers Move when the page data on screen holds the component', () => {
          const { labels } = mountClone('/component/c1', { persisted: true }, { stack, pageDataOf: { [POSITION]: PAGE_DATA }, byId: { ...slot, [PAGE_DATA]: { hero: '/component/c1' } } })

          expect(labels).toContain('Move')
        })

        test('offers Move for the draft of the component the page data holds, as draft and published count as one', () => {
          const { labels } = mountClone(DRAFT, { persisted: true }, { stack: [DRAFT, POSITION, GROUP], pageDataOf: { [POSITION]: PAGE_DATA }, publishable: [['/component/c1', DRAFT]], byId: { ...slot, [PAGE_DATA]: { hero: '/component/c1' } } })

          expect(labels).toContain('Move')
        })

        test.each([
          ['the template\'s fallback, as the page data holds nothing', { hero: null }],
          ['another component than the page data holds', { hero: '/component/other' }],
        ])('does not offer Move from a slot showing %s', (_label, pageData) => {
          const { labels } = mountClone('/component/c1', { persisted: true }, { stack, pageDataOf: { [POSITION]: PAGE_DATA }, byId: { ...slot, [POSITION]: { ...slot[POSITION], component: '/component/c1' }, [PAGE_DATA]: pageData } })

          expect(labels).not.toContain('Move')
        })

        test('does not offer Move from a slot with no page data at its depth', () => {
          const { labels } = mountClone('/component/c1', { persisted: true }, { stack, byId: slot })

          expect(labels).not.toContain('Move')
        })

        test('choosing Move records the page data and property on screen, as the slot\'s position is the same on every page-data page', async () => {
          const { $cwa, button } = mountClone('/component/c1', { persisted: true }, { stack, pageDataOf: { [POSITION]: PAGE_DATA }, byId: { ...slot, [PAGE_DATA]: { hero: '/component/c1' } } })

          button.vm.$emit('select', { label: 'Move', value: 'move' })
          await flushPromises()

          expect($cwa.resources.pageDataIriOf).toHaveBeenCalledWith(POSITION)
          expect(useCloneMode($cwa as any).source.value?.move).toEqual({ positionIri: POSITION, fromLayout: false, from: { pageData: PAGE_DATA, property: 'hero' } })
        })
      })

      test('does not offer Move for a component being added', () => {
        const { labels } = mountClone('/component/c1', { persisted: false, adding: { instantAdd: false, endpoint: '/component/html_contents', isPublishable: true } }, { stack })

        expect(labels).not.toContain('Move')
      })

      test.each([false, true])('choosing Move starts move mode with the selected position and whether it is in the layout (%s), and empties the stack', async (isEditingLayout) => {
        const { $cwa, button, emptyStack } = mountClone('/component/c1', { persisted: true }, { stack, isEditingLayout, byId: { [POSITION]: { componentGroup: GROUP } } })

        button.vm.$emit('select', { label: 'Move', value: 'move' })
        await flushPromises()

        expect(useCloneMode($cwa as any).source.value).toEqual({ iri: '/component/c1', name: 'Hero Section', excerpt: 'Shared source component', positionIri: POSITION, move: { positionIri: POSITION, fromLayout: isEditingLayout, from: { componentPosition: POSITION } } })
        expect(emptyStack).toHaveBeenCalledTimes(1)
      })
    })
  })

  describe('someone who cannot publish (#634)', () => {
    const POSITION = '/_/component_positions/p1'
    const REASON = 'Someone who can publish needs to do this.'

    function mountEditor(resource: Record<string, any>) {
      const updateResource = vi.fn().mockResolvedValue(undefined)
      const $cwa = {
        services: new CwaServices(),
        resourcesManager: { updateResource, initAddResource: vi.fn() },
        resources: {
          getResource: vi.fn(() => ({ value: undefined })),
          pageDataIriOf: vi.fn(() => ({ value: undefined })),
          findAllPublishableIris: vi.fn((iri: string) => [iri]),
        },
        auth: { canPublish: computed(() => false) },
        admin: {
          emptyStack: vi.fn(),
          resourceStackManager: {
            resourceStack: { value: [{ iri: '/component/draft' }, { iri: POSITION }] },
            currentStackItem: { value: undefined },
            isEditingLayout: { value: false },
            ...stackState(),
          },
        },
      }
      vi.spyOn(cwaComposable, 'useCwa').mockReturnValue($cwa as any)
      const wrapper = mount(CurrentResourceCta, {
        props: { currentIri: '/component/draft', resource: { '@id': '/component/draft', '@type': 'HtmlContent', ...resource } as any },
        global: { stubs },
      })
      const button = wrapper.findComponent(ButtonStub)
      return { button, options: flatten(button.props('options') as any[]), updateResource }
    }

    test('Publish now is shown but disabled, saying who can do it, and publishes nothing', async () => {
      const { button, updateResource } = mountEditor({ _metadata: { persisted: true, publishable: { published: false } } })

      expect(button.props('label')).toBe('Publish now')
      expect(button.props('disabled')).toBe(true)
      expect(button.props('disabledReason')).toBe(REASON)
      button.vm.$emit('click')
      await flushPromises()
      expect(updateResource).not.toHaveBeenCalled()
    })

    test('Cancel schedule, Clone and Move are disabled with the reason, while adding stays open', () => {
      const { options } = mountEditor({ publishedAt: '2999-01-01T00:00:00Z', _metadata: { persisted: true, publishable: { published: false } } })

      for (const value of ['cancel-schedule', 'clone', 'move']) {
        expect(options.find(option => option.value === value)).toMatchObject({ disabled: true, disabledReason: REASON })
      }
      expect(options.find(option => option.value === 'add-after')?.disabled).toBeUndefined()
    })

    test('a disabled option chosen anyway does nothing', async () => {
      const { button, updateResource } = mountEditor({ publishedAt: '2999-01-01T00:00:00Z', _metadata: { persisted: true, publishable: { published: false } } })

      button.vm.$emit('select', { label: 'Cancel schedule', value: 'cancel-schedule' })
      button.vm.$emit('select', { label: 'Clone', value: 'clone' })
      await flushPromises()

      expect(updateResource).not.toHaveBeenCalled()
    })
  })
})

describe('CurrentResourceCta: focus and what is said after an action (#656)', () => {
  const DRAFT = '/component/draft'
  const LIVE = '/component/live'
  const added: Element[] = []

  afterEach(() => {
    added.splice(0).forEach(element => element.remove())
    cloneModeCwas.splice(0).forEach($cwa => useCloneMode($cwa).end())
    vi.restoreAllMocks()
  })

  function append<T extends Element>(element: T) {
    document.body.append(element)
    added.push(element)
    return element
  }

  function barWith(...children: HTMLElement[]) {
    const bar = append(document.createElement('div'))
    bar.setAttribute('data-testid', 'manager-bar')
    bar.append(...children)
    return bar
  }

  function mountPublishing(answer: Record<string, any> | undefined, opts: { showManager?: boolean, barAction?: () => HTMLElement | undefined, attachTo?: HTMLElement, whileSaving?: () => void } = {}) {
    ;(document.activeElement as HTMLElement | null)?.blur()
    const showManager = ref(true)
    const updateResource = vi.fn(async () => {
      showManager.value = opts.showManager ?? true
      opts.whileSaving?.()
      return answer
    })
    const $cwa = {
      services: new CwaServices(),
      resourcesManager: { updateResource, initAddResource: vi.fn() },
      resources: {
        getResource: vi.fn(() => ({ value: undefined })),
        findAllPublishableIris: vi.fn(() => []),
        pageDataIriOf: vi.fn(() => ({ value: undefined })),
        isIriPublishableEquivalent: vi.fn((a: string, b: string) => [a, b].every(iri => iri === DRAFT || iri === LIVE)),
      },
      auth: { user: { '@id': '/_/users/1' } },
      admin: {
        isEditing: true,
        emptyStack: vi.fn(),
        resourceStackManager: {
          resourceStack: { value: [{ iri: DRAFT }, { iri: '/_/component_positions/p1' }] },
          currentStackItem: { value: { iri: DRAFT, displayName: 'Body Text', domElements: { value: [] } } },
          isEditingLayout: { value: false },
          showManager,
          ...stackState(),
        },
      },
    }
    cloneModeCwas.push($cwa)
    vi.spyOn(cwaComposable, 'useCwa').mockReturnValue($cwa as any)
    const announce = vi.fn()
    const wrapper = mount(CurrentResourceCta, {
      props: { currentIri: DRAFT, resource: { '@id': DRAFT, '@type': 'HtmlContent', '_metadata': { persisted: true, publishable: { published: false } } } as any },
      global: { stubs, provide: { [announceKey as symbol]: announce, [barActionKey as symbol]: opts.barAction ?? (() => undefined) } },
      attachTo: opts.attachTo,
    })
    return { $cwa, wrapper, announce }
  }

  test('Publish now over the live component says Published and, as the selection empties, puts focus on the published component', async () => {
    const component = append(document.createElement('div'))
    component.setAttribute('tabindex', '0')
    const { $cwa, wrapper, announce } = mountPublishing({ '@id': LIVE, '_metadata': { publishable: { published: true } } }, { showManager: false, attachTo: barWith() })
    registerInstance($cwa as any, LIVE, ref([component]))
    ;(wrapper.find('button').element as HTMLElement).focus()

    await wrapper.find('button').trigger('click')
    await flushPromises()

    expect(announce).toHaveBeenCalledWith('Published')
    await vi.waitFor(() => expect(document.activeElement).toBe(component))
  })

  test('Publish now that keeps the selection says Published and puts focus on what replaced the button in the bar, as Publish now is gone', async () => {
    const more = append(document.createElement('button'))
    const { wrapper, announce } = mountPublishing({ '@id': DRAFT, '_metadata': { publishable: { published: true } } }, { barAction: () => more, attachTo: barWith(), whileSaving: () => publishNow.remove() })
    const publishNow = wrapper.find('button').element as HTMLElement
    publishNow.focus()

    await wrapper.find('button').trigger('click')
    await flushPromises()

    expect(announce).toHaveBeenCalledWith('Published')
    await vi.waitFor(() => expect(document.activeElement).toBe(more))
  })

  function typingInComponent($cwa: any) {
    const component = append(document.createElement('article'))
    component.setAttribute('tabindex', '0')
    const text = document.createElement('div')
    text.contentEditable = 'true'
    component.append(text)
    registerInstance($cwa, DRAFT, ref([component]))
    text.focus()
    return { component, text }
  }

  function publishNowGoes() {
    document.querySelector('[data-testid="component-menu"]')?.remove()
  }

  async function pressPublishNow(wrapper: ReturnType<typeof mountPublishing>['wrapper']) {
    const button = wrapper.find('button')
    await button.trigger('pointerdown')
    ;(button.element as HTMLElement).focus()
    await button.trigger('click')
    await flushPromises()
  }

  test('Publish now pressed while typing in the component\'s text on the page gives the focus back to that text through its editor when the editor has rebuilt it, so typing straight on reaches it and never presses the bar', async () => {
    const more = append(document.createElement('button'))
    const rebuilt = document.createElement('div')
    rebuilt.contentEditable = 'true'
    const { $cwa, wrapper, announce } = mountPublishing({ '@id': LIVE, '_metadata': { publishable: { published: true } } }, {
      barAction: () => more,
      attachTo: barWith(),
      whileSaving: () => {
        publishNowGoes()
        text.replaceWith(rebuilt)
      },
    })
    const { text } = typingInComponent($cwa)
    const editorIri = ref(DRAFT)
    const editorText = ref<HTMLElement>(text)
    registerInlineEditor($cwa, { key: { iri: () => editorIri.value, field: 'html' }, element: () => editorText.value, enabled: () => true, focus: () => editorText.value.focus() })

    await pressPublishNow(wrapper)
    editorIri.value = LIVE
    editorText.value = rebuilt

    expect(announce).toHaveBeenCalledWith('Published')
    await vi.waitFor(() => expect(document.activeElement).toBe(rebuilt))
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(document.activeElement).toBe(rebuilt)
  })

  test('Publish now pressed while typing mid-word keeps the caret where it was when the same text is still on the page, rather than moving it to the end through its editor', async () => {
    const more = append(document.createElement('button'))
    const { $cwa, wrapper } = mountPublishing({ '@id': LIVE, '_metadata': { publishable: { published: true } } }, { barAction: () => more, attachTo: barWith(), whileSaving: publishNowGoes })
    const { text } = typingInComponent($cwa)
    text.textContent = 'Keep cheese fresh'
    const toEnd = vi.fn(() => {
      text.focus()
      document.getSelection()?.collapse(text.firstChild, 'Keep cheese fresh'.length)
    })
    registerInlineEditor($cwa, { key: { iri: () => LIVE, field: 'html' }, element: () => text, enabled: () => true, focus: toEnd })
    document.getSelection()?.collapse(text.firstChild, 7)

    await pressPublishNow(wrapper)

    await vi.waitFor(() => expect(document.activeElement).toBe(text))
    expect(toEnd).not.toHaveBeenCalled()
    expect(document.getSelection()?.anchorOffset).toBe(7)
  })

  test('Publish now pressed while typing in text the module has no editor for gives the focus to the published component, which an editor rebuilding itself takes back', async () => {
    const more = append(document.createElement('button'))
    const { $cwa, wrapper } = mountPublishing({ '@id': LIVE, '_metadata': { publishable: { published: true } } }, {
      barAction: () => more,
      attachTo: barWith(),
      whileSaving: () => {
        publishNowGoes()
        text.remove()
      },
    })
    const { component, text } = typingInComponent($cwa)
    registerInstance($cwa, LIVE, ref([component]))

    await pressPublishNow(wrapper)

    await vi.waitFor(() => expect(document.activeElement).toBe(component))
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(document.activeElement).toBe(component)
  })

  test('Publish now pressed while the focus was in the bar, not in the text, still puts the focus on the bar\'s button', async () => {
    const more = append(document.createElement('button'))
    const { $cwa, wrapper } = mountPublishing({ '@id': LIVE, '_metadata': { publishable: { published: true } } }, { barAction: () => more, attachTo: barWith(), whileSaving: publishNowGoes })
    const { component } = typingInComponent($cwa)
    registerInstance($cwa, LIVE, ref([component]))
    ;(wrapper.find('button').element as HTMLElement).focus()

    await pressPublishNow(wrapper)

    await vi.waitFor(() => expect(document.activeElement).toBe(more))
  })

  test('Publish now pressed while typing in another component\'s text leaves that text and puts the focus on the bar\'s button', async () => {
    const more = append(document.createElement('button'))
    const { $cwa, wrapper } = mountPublishing({ '@id': LIVE, '_metadata': { publishable: { published: true } } }, { barAction: () => more, attachTo: barWith(), whileSaving: publishNowGoes })
    const { component } = typingInComponent($cwa)
    registerInstance($cwa, LIVE, ref([append(document.createElement('article'))]))
    const other = append(document.createElement('div'))
    other.contentEditable = 'true'
    other.focus()
    expect(component.contains(document.activeElement)).toBe(false)

    await pressPublishNow(wrapper)

    await vi.waitFor(() => expect(document.activeElement).toBe(more))
  })

  test('a publish that fails says nothing and moves no focus', async () => {
    const more = append(document.createElement('button'))
    const { wrapper, announce } = mountPublishing(undefined, { barAction: () => more })

    await wrapper.find('button').trigger('click')
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 50))

    expect(announce).not.toHaveBeenCalled()
    expect(document.activeElement).not.toBe(more)
  })

  test('Schedule closes the bar as Publish now does: it says Scheduled, empties the selection and puts focus on the component', async () => {
    const component = append(document.createElement('div'))
    component.setAttribute('tabindex', '0')
    const { $cwa, wrapper, announce } = mountPublishing({ '@id': DRAFT, 'publishedAt': '2099-01-01T00:00:00Z', '_metadata': { publishable: { published: false } } }, { attachTo: barWith() })
    registerInstance($cwa as any, DRAFT, ref([component]))
    $cwa.admin.resourceStackManager.setState('publishScheduling', true)
    $cwa.admin.resourceStackManager.setState('publishScheduleValue', '2099-01-01T00:00:00.000Z')
    await nextTick()
    ;(wrapper.find('button').element as HTMLElement).focus()

    await wrapper.find('button').trigger('click')
    await flushPromises()

    expect(announce).toHaveBeenCalledWith('Scheduled')
    expect($cwa.admin.emptyStack).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(document.activeElement).toBe(component))
  })

  test('a Schedule the API refused keeps the bar open and says nothing', async () => {
    const { $cwa, wrapper, announce } = mountPublishing(undefined)
    $cwa.admin.resourceStackManager.setState('publishScheduling', true)
    $cwa.admin.resourceStackManager.setState('publishScheduleValue', '2099-01-01T00:00:00.000Z')
    await nextTick()

    await wrapper.find('button').trigger('click')
    await flushPromises()

    expect(announce).not.toHaveBeenCalled()
    expect($cwa.admin.emptyStack).not.toHaveBeenCalled()
  })

  test('a scheduled publication is not announced as Published', async () => {
    const more = append(document.createElement('button'))
    const { wrapper, announce } = mountPublishing({ '@id': DRAFT, 'publishedAt': '2099-01-01T00:00:00Z', '_metadata': { publishable: { published: false } } }, { barAction: () => more })

    await wrapper.find('button').trigger('click')
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 50))

    expect(announce).not.toHaveBeenCalled()
    expect(document.activeElement).not.toBe(more)
  })

  test.each([['Clone', 'clone'], ['Move', 'move']])('choosing %s puts focus on the mode bar\'s Cancel once it shows, out of the bar that is going', async (label, value) => {
    const { $cwa, wrapper } = mountPublishing(undefined)
    ;($cwa.resources.getResource as any).mockImplementation((iri: string) => ({ value: iri === '/_/component_positions/p1' ? { data: {} } : undefined }))
    const more = append(document.createElement('button'))
    barWith(more)
    more.focus()

    wrapper.findComponent(ButtonStub).vm.$emit('select', { label, value })
    await flushPromises()
    expect(useCloneMode($cwa as any).source.value?.iri).toBe(DRAFT)
    const cancel = append(document.createElement('button'))
    cancel.setAttribute('data-testid', 'clone-mode-cancel')

    await vi.waitFor(() => expect(document.activeElement).toBe(cancel))
  })
})
