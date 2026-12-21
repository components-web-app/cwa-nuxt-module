import { beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, nextTick, reactive, ref, watch, shallowRef } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { consola as logger } from 'consola'
import { createConfirmDialog } from 'vuejs-confirm-dialog'
import { CwaResourceTypes } from '#cwa/resources/resource-utils'
import ResourceStackManager from './resource-stack-manager'

vi.mock('vue', async () => {
  const mod = await vi.importActual<typeof import('vue')>('vue')
  return {
    ...mod,
    watch: vi.fn(mod.watch),
  }
})

vi.mock('vuejs-confirm-dialog', () => ({ install: vi.fn(), createConfirmDialog: vi.fn() }))
vi.mock('#cwa/templates/components/core/ui/Confirm.vue', () => ({ default: {} }))
const mockComponentFocusRedraw = vi.hoisted(() => vi.fn())
const mockComponentFocusProps = vi.hoisted(() => [] as Array<{ iri: { value: string | undefined } }>)
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/ComponentFocus.vue', () => ({
  default: {
    name: 'ComponentFocus',
    props: ['iri', 'domElements'],
    setup(props: { iri: { value: string | undefined } }) {
      mockComponentFocusProps.push(props)
    },
    render: () => null,
    methods: { redraw: mockComponentFocusRedraw },
  },
}))

const mockVueAppContainer = { value: null as null | HTMLElement }

const fakeVueApp = () => ({
  config: {},
  _context: {},
  get _container() {
    return mockVueAppContainer.value
  },
}) as any

function createResourceManager(mockStore?: any) {
  const mockAdminStore = {
    useStore: () => mockStore || ({
      state: reactive({
        isEditing: false,
      }),
    }),
  }

  const mockResourcesStore = {
    useStore: () => Object.assign(mockStore || { state: reactive({}) }, {
      findDraftComponentIri: mockStore?.findDraftComponentIri ?? ((iri: string) => iri),
    }),
  }

  const manager = new ResourceStackManager(mockAdminStore, mockResourcesStore, {} as any, fakeVueApp())
  return {
    manager,
    store: mockAdminStore,
  }
}

describe('Resource Manager', () => {
  describe('adminStore getter', () => {
    test('should return reference to store', () => {
      const mockStore = { state: { isEditing: true } }
      const { manager } = createResourceManager(mockStore)

      expect(manager.adminStore).toEqual(mockStore)
    })
  })

  describe('isEditing getter', () => {
    test('should return current edit status flag', () => {
      const mockStore = { state: { isEditing: true } }
      const { manager } = createResourceManager(mockStore)

      expect(manager.isEditing).toEqual(mockStore.state.isEditing)

      mockStore.state.isEditing = false

      expect(manager.isEditing).toEqual(mockStore.state.isEditing)
    })
  })

  describe('resourceStack getter', () => {
    test.each([
      { currentClickTarget: ref({}), mockStack: ['anything'], expected: [] },
      { currentClickTarget: ref(null), mockStack: [1, 2, 3], expected: [1, 2, 3] },
    ])('If currentClickTarget is $currentClickTarget the stack should return $expected', ({ currentClickTarget, mockStack, expected }) => {
      const { manager } = createResourceManager()

      manager.currentClickTarget = ref(currentClickTarget)
      manager.currentResourceStack = ref(mockStack)

      expect(manager.resourceStack.value).toEqual(expected)
    })
  })

  describe('currentStackItem getter', () => {
    const stackItem = { iri: '/test', domElements: ref([]), childIris: ref([]) }
    test.each([
      {
        stack: [stackItem, null, null],
        showManager: true,
        currentClickTarget: undefined,
        toEqual: stackItem,
      },
      {
        stack: [stackItem, null, null],
        showManager: false,
        currentClickTarget: undefined,
        toEqual: undefined,
      },
      {
        stack: [stackItem, null, null],
        showManager: true,
        currentClickTarget: {},
        toEqual: undefined,
      },
      {
        stack: [],
        showManager: true,
        currentClickTarget: undefined,
        toEqual: undefined,
      },
    ])('should return first item from stack', ({ stack, showManager, currentClickTarget, toEqual }) => {
      const { manager } = createResourceManager()

      manager.showManager.value = showManager
      manager.currentClickTarget.value = currentClickTarget
      manager.currentResourceStack = shallowRef(stack)

      expect(manager.currentStackItem.value).toEqual(toEqual)
    })
  })

  describe('stack operations', () => {
    describe('isItemAlreadyInStack', () => {
      test('should check whether item is in stack or not by iri', () => {
        const { manager } = createResourceManager()
        const mockIri = '/mock/iri'
        const mockStackItem = { iri: mockIri }

        manager.resourceStack.value.push(mockStackItem)

        expect(manager.isResourceInStack(mockIri)).toEqual(true)
        expect(manager.isResourceInStack('/random')).toEqual(false)
      })
    })

    describe('followPublished', () => {
      test('moves the selection from a draft that went live to its live component, keeping the item\'s elements and the rest of the stack', () => {
        const { manager } = createResourceManager()
        const elements = ref([])
        const position = { iri: '/_/component_positions/p', domElements: ref([]) }
        ;(manager as any).currentResourceStack.value = [{ iri: '/component/titles/draft', domElements: elements }, position]

        manager.followPublished('/component/titles/draft', '/component/titles/live')

        const stack = (manager as any).currentResourceStack.value
        expect(stack.map((item: { iri: string }) => item.iri)).toEqual(['/component/titles/live', '/_/component_positions/p'])
        expect(stack[0].domElements).toBe(elements)
        expect(stack[1]).toBe(position)
      })

      test('leaves a stack without that draft as it was', () => {
        const { manager } = createResourceManager()
        const stack = [{ iri: '/component/titles/other', domElements: ref([]) }]
        ;(manager as any).currentResourceStack.value = stack

        manager.followPublished('/component/titles/draft', '/component/titles/live')

        expect((manager as any).currentResourceStack.value).toBe(stack)
      })
    })

    describe('resetStack', () => {
      test('should reset stack and remove last click target', () => {
        const { manager } = createResourceManager()

        manager.currentResourceStack = ref([1, 2, 3])
        manager.currentClickTarget = ref('mock-target')

        manager.resetStack()

        expect(manager.resourceStack.value).toEqual([])
        expect(manager.currentClickTarget.value).toEqual(null)
      })

      test('clears context stack when clearContextStack is true and does not touch currentResourceStack', () => {
        const { manager } = createResourceManager()
        const item = { iri: '/test', domElements: ref([]), childIris: ref([]) }
        ;(manager as any).lastContextTarget.value = 'some-target'
        ;(manager as any).contextResourceStack.value = [item]
        ;(manager as any).currentResourceStack.value = [item]

        manager.resetStack(true)

        expect((manager as any).lastContextTarget.value).toBeNull()
        expect((manager as any).contextResourceStack.value).toEqual([])
        expect((manager as any).currentResourceStack.value).toEqual([item])
      })
    })

    describe('addToStack', () => {
      test('should NOT add item to stack IF edit mode is off', () => {
        const mockStore = { state: { isEditing: false } }
        const { manager } = createResourceManager(mockStore)

        manager.addToStack({})

        expect(manager.resourceStack.value.length).toEqual(0)
      })

      test('should NOT add item to stack IF item with such iri already in stack', () => {
        const mockStore = { state: { isEditing: true } }
        const mockIri = '/mock'
        const { manager } = createResourceManager(mockStore)
        const mockTarget = { value: {} }

        manager.currentClickTarget = mockTarget
        manager.currentResourceStack.value = [{ iri: mockIri, domElements: ref([]), childIris: ref([]) }]

        manager.addToStack({ iri: mockIri })

        expect(manager.resourceStack.value.length).toEqual(0)
        expect(manager.currentResourceStack.value.length).toEqual(1)
      })

      test('should always reset stack on a new click sequence regardless of what iri was previously first', () => {
        const mockStore = { state: { isEditing: true } }
        const mockIri = '/mock'
        const { manager } = createResourceManager(mockStore)
        const resetSpy = vi.spyOn(manager, 'resetStack')
        vi.spyOn(manager, 'insertResourceStackItem').mockImplementationOnce(() => {})
        manager.currentClickTarget = ref(null)
        manager.currentResourceStack = ref([{ iri: mockIri }])

        const event = { iri: mockIri, clickTarget: 'new' }
        manager.addToStack(event)
        expect(resetSpy).toHaveBeenCalled()
        expect(manager.insertResourceStackItem).toHaveBeenCalledTimes(1)
        expect(manager.currentClickTarget.value).toEqual('new')
      })

      test('preserves the current stack and does nothing when a text-selection drag is active (#254)', () => {
        const mockStore = { state: { isEditing: true } }
        const mockIri = '/mock'
        const { manager } = createResourceManager(mockStore)
        const resetSpy = vi.spyOn(manager, 'resetStack')
        const insertSpy = vi.spyOn(manager, 'insertResourceStackItem').mockImplementation(() => {})
        const selectionSpy = vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: false, toString: () => 'highlighted' } as any)
        manager.currentClickTarget = ref(null)
        manager.currentResourceStack = ref([{ iri: mockIri }])

        manager.addToStack({ iri: '/other', clickTarget: 'x' })

        expect(resetSpy).not.toHaveBeenCalled()
        expect(insertSpy).not.toHaveBeenCalled()
        expect(manager.currentResourceStack.value).toEqual([{ iri: mockIri }])
        selectionSpy.mockRestore()
      })

      test('a collapsed selection does not trigger the guard — normal selection proceeds', () => {
        const mockStore = { state: { isEditing: true } }
        const { manager } = createResourceManager(mockStore)
        const insertSpy = vi.spyOn(manager, 'insertResourceStackItem').mockImplementation(() => {})
        const selectionSpy = vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: true, toString: () => '' } as any)
        manager.currentClickTarget = ref(null)
        manager.currentResourceStack = ref([])

        manager.addToStack({ iri: '/mock', clickTarget: 'x' })

        expect(insertSpy).toHaveBeenCalledTimes(1)
        selectionSpy.mockRestore()
      })

      test('context (right-click) is not blocked by an active text selection', () => {
        const mockStore = { state: { isEditing: true } }
        const { manager } = createResourceManager(mockStore)
        const insertSpy = vi.spyOn(manager, 'insertResourceStackItem').mockImplementation(() => {})
        const selectionSpy = vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: false, toString: () => 'x' } as any)
        manager.currentClickTarget = ref(null)
        manager.lastContextTarget = ref(null)
        manager.currentResourceStack = ref([])

        manager.addToStack({ iri: '/mock', clickTarget: 'x' }, true)

        expect(insertSpy).toHaveBeenCalledTimes(1)
        selectionSpy.mockRestore()
      })

      test('should NOT add item to stack IF item has no iri', () => {
        const mockStore = { state: { isEditing: true } }
        const { manager } = createResourceManager(mockStore)
        vi.spyOn(manager, 'insertResourceStackItem').mockImplementationOnce(() => {})

        manager.addToStack({})
        expect(manager.insertResourceStackItem).not.toHaveBeenCalled()
      })

      test('should update last click target IF new click target is passed AND event has iri', () => {
        const mockStore = { state: { isEditing: true } }
        const { manager } = createResourceManager(mockStore)
        vi.spyOn(manager, 'insertResourceStackItem').mockImplementationOnce(() => {})
        const event = { iri: '/mock', clickTarget: { new: 'target' } }

        manager.currentClickTarget = ref({ old: 'target' })

        manager.addToStack(event)

        expect(manager.currentClickTarget.value).toEqual(event.clickTarget)
      })

      test('should clear the last click target IF event has no iri', () => {
        const mockStore = { state: { isEditing: true } }
        const { manager } = createResourceManager(mockStore)
        const resetSpy = vi.spyOn(manager, 'resetStack')
        manager.currentClickTarget = ref({ old: 'target' })
        manager.addToStack({})
        expect(resetSpy).not.toHaveBeenCalled()
        expect(manager.resourceStack.value.length).toEqual(0)
        expect(manager.currentClickTarget.value).toBeNull()
      })
    })

    describe('listenEditModeChange', () => {
      test.each([
        { newEditingState: false, showManager: false },
        { newEditingState: true, showManager: true },
      ])('When edit mode is changed from $initialEditingState to $newEditingState while manager is true, showManager should be $showManager', ({
        newEditingState,
        showManager,
      }) => {
        const { manager } = createResourceManager()
        manager.showManager.value = true
        vi.clearAllMocks()

        manager.listenEditModeChange(newEditingState)
        expect(manager.showManager.value).toEqual(showManager)
      })

      test('resets _isEditingLayout to false and calls resetStack(true) when isEditing becomes false', () => {
        const { manager } = createResourceManager()
        ;(manager as any)._isEditingLayout.value = true
        const resetSpy = vi.spyOn(manager, 'resetStack')

        manager.listenEditModeChange(false)

        expect((manager as any)._isEditingLayout.value).toBe(false)
        expect(resetSpy).toHaveBeenCalledWith(true)
      })
    })
  })

  describe('state management', () => {
    test('getState returns undefined for uninitialised key', () => {
      const { manager } = createResourceManager()
      expect(manager.getState('unknown')).toBeUndefined()
    })

    test('setState stores a value and getState retrieves it', () => {
      const { manager } = createResourceManager()
      manager.setState('myProp', 'hello')
      expect(manager.getState('myProp')).toBe('hello')
    })

    test('setState overwrites existing value', () => {
      const { manager } = createResourceManager()
      manager.setState('myProp', 'first')
      manager.setState('myProp', 'second')
      expect(manager.getState('myProp')).toBe('second')
    })
  })

  describe('simple getters', () => {
    test('isEditingLayout returns false by default', () => {
      const { manager } = createResourceManager()
      expect(manager.isEditingLayout.value).toBe(false)
    })

    test('isPopulating returns false when no click target', () => {
      const { manager } = createResourceManager()
      expect(manager.isPopulating.value).toBe(false)
    })

    test('isContextPopulating returns false when no last context target', () => {
      const { manager } = createResourceManager()
      expect(manager.isContextPopulating.value).toBe(false)
    })

    test('contextStack returns empty array when lastContextTarget is set', () => {
      const { manager } = createResourceManager()
      expect(manager.contextStack.value).toEqual([])
    })

    test('currentIri returns undefined when showManager is false', () => {
      const { manager } = createResourceManager()
      manager.showManager.value = false
      expect(manager.currentIri.value).toBeUndefined()
    })

    test('isPopulating returns true when currentClickTarget is set', () => {
      const { manager } = createResourceManager()
      ;(manager as any).currentClickTarget.value = {}
      expect(manager.isPopulating.value).toBe(true)
    })

    test('isContextPopulating returns true when lastContextTarget is set', () => {
      const { manager } = createResourceManager()
      ;(manager as any).lastContextTarget.value = {}
      expect(manager.isContextPopulating.value).toBe(true)
    })

    test('contextStack returns contextResourceStack items when lastContextTarget is falsy', () => {
      const { manager } = createResourceManager()
      const item = { iri: '/test', domElements: ref([]), childIris: ref([]) }
      ;(manager as any).contextResourceStack.value = [item]
      expect(manager.contextStack.value).toEqual([item])
    })

    test('contextStack returns empty array when lastContextTarget is truthy regardless of contextResourceStack content', () => {
      const { manager } = createResourceManager()
      ;(manager as any).lastContextTarget.value = {}
      ;(manager as any).contextResourceStack.value = [{ iri: '/test', domElements: ref([]), childIris: ref([]) }]
      expect(manager.contextStack.value).toEqual([])
    })
  })

  describe('currentIri - forcePublishedVersion', () => {
    function createManagerWithPublishableFns(draftOf: (iri: string) => string | undefined = iri => `draft:${iri}`) {
      const mockAdminStore = { useStore: () => ({ state: reactive({ isEditing: false }) }) }
      const mockResourcesStore = {
        useStore: () => ({
          state: reactive({}),
          isIriPublishableEquivalent: vi.fn().mockReturnValue(false),
          findPublishedComponentIri: vi.fn((iri: string) => `published:${iri}`),
          findDraftComponentIri: vi.fn(draftOf),
        }),
      }
      const manager = new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, {} as any, fakeVueApp())
      manager.showManager.value = true
      ;(manager as any).currentResourceStack.value = [{ iri: '/component/1', domElements: ref([]), childIris: ref([]) }]
      return manager
    }

    test('follows the clicked component\'s draft when no version was chosen, so a draft another admin made is the one edited', () => {
      const manager = createManagerWithPublishableFns()
      expect(manager.currentIri.value).toBe('draft:/component/1')
    })

    test('returns the clicked IRI when no version was chosen and it has no draft', () => {
      const manager = createManagerWithPublishableFns(() => undefined)
      expect(manager.currentIri.value).toBe('/component/1')
    })

    test('returns findPublishedComponentIri result when forcePublishedVersion is true', () => {
      const manager = createManagerWithPublishableFns()
      manager.forcePublishedVersion.value = true
      expect(manager.currentIri.value).toBe('published:/component/1')
    })

    test('returns findDraftComponentIri result when forcePublishedVersion is false', () => {
      const manager = createManagerWithPublishableFns()
      manager.forcePublishedVersion.value = false
      expect(manager.currentIri.value).toBe('draft:/component/1')
    })
  })

  describe('getClosestStackItemByType', () => {
    test('returns undefined when stack is empty', () => {
      const { manager } = createResourceManager()
      const result = manager.getClosestStackItemByType('/_/component_groups/' as any)
      expect(result).toBeUndefined()
    })

    test('returns the IRI when stack contains an item of the matching type', () => {
      const { manager } = createResourceManager()
      ;(manager as any).currentResourceStack.value = [
        { iri: '/_/component_groups/grp1', domElements: ref([]), childIris: ref([]) },
        { iri: '/_/pages/page1', domElements: ref([]), childIris: ref([]) },
      ]
      expect(manager.getClosestStackItemByType(CwaResourceTypes.COMPONENT_GROUP)).toBe('/_/component_groups/grp1')
    })

    test('returns undefined when stack has items but none match the type', () => {
      const { manager } = createResourceManager()
      ;(manager as any).currentResourceStack.value = [
        { iri: '/_/pages/page1', domElements: ref([]), childIris: ref([]) },
      ]
      expect(manager.getClosestStackItemByType(CwaResourceTypes.COMPONENT_GROUP)).toBeUndefined()
    })
  })

  describe('listenCurrentIri (private, called via watcher)', () => {
    function createManagerWithResourcesStore(isEquivalentFn?: (a: string, b: string) => boolean) {
      const mockAdminStore = {
        useStore: () => ({ state: reactive({ isEditing: false }) }),
      }
      const mockResourcesStore = {
        useStore: () => ({
          state: reactive({}),
          findDraftComponentIri: (iri: string) => iri,
          isIriPublishableEquivalent: isEquivalentFn || vi.fn().mockReturnValue(false),
        }),
      }
      const manager = new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, {} as any, fakeVueApp())
      return manager
    }

    test('resets resourceManagerState when either iri is falsy', () => {
      const manager = createManagerWithResourcesStore()
      manager.setState('key', 'value')
      ;(manager as any).listenCurrentIri(undefined, '/old')
      expect(manager.getState('key')).toBeUndefined()
    })

    test('resets when both iris are truthy but not publishable equivalents', () => {
      const manager = createManagerWithResourcesStore(vi.fn().mockReturnValue(false))
      manager.setState('key', 'value')
      ;(manager as any).listenCurrentIri('/new', '/old')
      expect(manager.getState('key')).toBeUndefined()
    })

    test('does not reset when new and old iri are publishable equivalents', () => {
      const manager = createManagerWithResourcesStore(vi.fn().mockReturnValue(true))
      manager.setState('key', 'value')
      ;(manager as any).listenCurrentIri('/new', '/old')
      expect(manager.getState('key')).toBe('value')
    })
  })

  describe('isComponentGroupDisabled', () => {
    function createManagerForGroupDisabled(opts?: { isDataPage?: boolean, isLayoutStack?: boolean }) {
      const mockAdminStore = {
        useStore: () => ({ state: reactive({ isEditing: false }) }),
      }
      const mockResourcesStore = {
        useStore: () => ({
          state: reactive({}),
          findDraftComponentIri: (iri: string) => iri,
          isIriPublishableEquivalent: vi.fn().mockReturnValue(false),
        }),
      }
      const mockResources = {
        isDataPage: ref(opts?.isDataPage ?? false),
        isPageDataResource: vi.fn((_iri: string) => ref(false)),
      }
      const manager = new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, mockResources as any, fakeVueApp())
      if (opts?.isLayoutStack) {
        ;(manager as any).isLayoutStack.value = true
      }
      return manager
    }

    test('returns false for non-component-group IRI', () => {
      const manager = createManagerForGroupDisabled({ isDataPage: true })
      expect(manager.isComponentGroupDisabled('/component/1')).toBe(false)
    })

    test('returns false when not a data page', () => {
      const manager = createManagerForGroupDisabled({ isDataPage: false })
      expect(manager.isComponentGroupDisabled('/_/component_groups/1')).toBe(false)
    })

    test('returns false when isDataPage and isLayoutStack (editing layout)', () => {
      const manager = createManagerForGroupDisabled({ isDataPage: true, isLayoutStack: true })
      expect(manager.isComponentGroupDisabled('/_/component_groups/1')).toBe(false)
    })

    test('returns true when isDataPage and no location provided', () => {
      const manager = createManagerForGroupDisabled({ isDataPage: true })
      expect(manager.isComponentGroupDisabled('/_/component_groups/1')).toBe(true)
    })

    test('returns false when isDataPage and location is a LAYOUT', () => {
      const manager = createManagerForGroupDisabled({ isDataPage: true })
      expect(manager.isComponentGroupDisabled('/_/component_groups/1', '/_/layouts/1')).toBe(false)
    })

    test('returns true when isDataPage and location is a PAGE', () => {
      const manager = createManagerForGroupDisabled({ isDataPage: true })
      expect(manager.isComponentGroupDisabled('/_/component_groups/1', '/_/pages/1')).toBe(true)
    })

    test('returns true when isDataPage and location is PAGE_DATA', () => {
      const manager = createManagerForGroupDisabled({ isDataPage: true })
      expect(manager.isComponentGroupDisabled('/_/component_groups/1', '/page_data/1')).toBe(true)
    })

    test('returns false when isDataPage and location is not PAGE, PAGE_DATA, or LAYOUT', () => {
      const manager = createManagerForGroupDisabled({ isDataPage: true })
      expect(manager.isComponentGroupDisabled('/_/component_groups/1', '/_/component_positions/1')).toBe(false)
    })
  })

  describe('filterDisabledStackItems (private, via finishStack)', () => {
    function createManagerForFilter(opts?: {
      isDataPage?: boolean
      isPageDataResourceFn?: (iri: string) => boolean
    }) {
      const mockAdminStore = {
        useStore: () => ({ state: reactive({ isEditing: false }) }),
      }
      const mockResourcesStore = {
        useStore: () => ({
          state: reactive({}),
          findDraftComponentIri: (iri: string) => iri,
          isIriPublishableEquivalent: vi.fn().mockReturnValue(false),
        }),
      }
      const mockResources = {
        isDataPage: ref(opts?.isDataPage ?? false),
        isPageDataResource: vi.fn((iri: string) => ref(opts?.isPageDataResourceFn?.(iri) ?? false)),
      }
      return new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, mockResources as any, fakeVueApp())
    }

    function makeItem(iri: string) {
      return { iri, domElements: ref([]), childIris: ref([]) }
    }

    test('preserves all items when isDataPage is false', () => {
      const manager = createManagerForFilter({ isDataPage: false })
      const stack = [
        makeItem('/component/1'),
        makeItem('/_/component_groups/grp1'),
        makeItem('/_/pages/page1'),
      ]
      ;(manager as any).currentResourceStack.value = stack
      ;(manager as any).filterDisabledStackItems(false)
      expect((manager as any).currentResourceStack.value).toHaveLength(3)
    })

    test('removes component and component group when next group is disabled and item is not page data resource', () => {
      const manager = createManagerForFilter({ isDataPage: true })
      const stack = [
        makeItem('/component/1'),
        makeItem('/_/component_groups/grp1'),
        makeItem('/_/pages/page1'),
      ]
      ;(manager as any).currentResourceStack.value = stack
      ;(manager as any).filterDisabledStackItems(false)
      const remaining = (manager as any).currentResourceStack.value
      expect(remaining).toHaveLength(1)
      expect(remaining[0].iri).toBe('/_/pages/page1')
    })

    test('preserves component when it is a page data resource even if group is disabled', () => {
      const manager = createManagerForFilter({
        isDataPage: true,
        isPageDataResourceFn: iri => iri === '/component/1',
      })
      const stack = [
        makeItem('/component/1'),
        makeItem('/_/component_groups/grp1'),
        makeItem('/_/pages/page1'),
      ]
      ;(manager as any).currentResourceStack.value = stack
      ;(manager as any).filterDisabledStackItems(false)
      const remaining = (manager as any).currentResourceStack.value
      expect(remaining).toHaveLength(2)
      expect(remaining[0].iri).toBe('/component/1')
      expect(remaining[1].iri).toBe('/_/pages/page1')
    })

    test('non-component items (route, page, layout) are always preserved', () => {
      const manager = createManagerForFilter({ isDataPage: true })
      const stack = [
        makeItem('/_/routes/r1'),
        makeItem('/_/pages/page1'),
        makeItem('/_/layouts/layout1'),
      ]
      ;(manager as any).currentResourceStack.value = stack
      ;(manager as any).filterDisabledStackItems(false)
      expect((manager as any).currentResourceStack.value).toHaveLength(3)
    })
  })

  describe('completeStack', () => {
    test('sets isLayoutStack to true when type is layout', () => {
      const { manager } = createResourceManager()
      expect((manager as any).isLayoutStack.value).toBe(false)
      manager.completeStack({ clickTarget: null }, false, 'layout')
      expect((manager as any).isLayoutStack.value).toBe(true)
    })

    test('sets isLayoutStack to false when type is page', () => {
      const { manager } = createResourceManager()
      ;(manager as any).isLayoutStack.value = true
      manager.completeStack({ clickTarget: null }, false, 'page')
      expect((manager as any).isLayoutStack.value).toBe(false)
    })

    test('does not modify isLayoutStack when no type provided', () => {
      const { manager } = createResourceManager()
      ;(manager as any).isLayoutStack.value = true
      manager.completeStack({ clickTarget: null })
      expect((manager as any).isLayoutStack.value).toBe(true)
    })
  })

  describe('selectStackIndex', () => {
    beforeEach(() => vi.clearAllMocks())

    function createEditingManager() {
      const mockAdminStore = {
        useStore: () => ({ state: reactive({ isEditing: true }) }),
      }
      const mockResourcesStore = {
        useStore: () => ({
          state: reactive({}),
          findDraftComponentIri: (iri: string) => iri,
          isIriPublishableEquivalent: vi.fn().mockReturnValue(false),
        }),
      }
      return new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, {} as any, fakeVueApp())
    }

    test('returns early when not editing', async () => {
      const mockAdminStore = { useStore: () => ({ state: reactive({ isEditing: false }) }) }
      const mockResourcesStore = {
        useStore: () => ({ state: reactive({}), findDraftComponentIri: (iri: string) => iri, isIriPublishableEquivalent: vi.fn().mockReturnValue(false) }),
      }
      const manager = new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, {} as any, fakeVueApp())
      const item = { iri: '/test', domElements: ref([]), childIris: ref([]) }
      ;(manager as any).currentResourceStack.value = [item]
      manager.showManager.value = false
      await manager.selectStackIndex(0, false)
      expect(manager.showManager.value).toBe(false)
    })

    test('sets showManager false and returns when stack is empty', async () => {
      const manager = createEditingManager()
      ;(manager as any).currentResourceStack.value = []
      manager.showManager.value = true
      await manager.selectStackIndex(0, false)
      expect(manager.showManager.value).toBe(false)
    })

    test('logs error and returns when index is negative', async () => {
      const manager = createEditingManager()
      ;(manager as any).currentResourceStack.value = [{ iri: '/test', domElements: ref([]), childIris: ref([]) }]
      const errorSpy = vi.spyOn(logger, 'error').mockImplementation((() => {}) as any)
      await manager.selectStackIndex(-1, false)
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('-1'))
      expect(manager.showManager.value).toBe(false)
    })

    test('logs error and returns when index is out of range', async () => {
      const manager = createEditingManager()
      ;(manager as any).currentResourceStack.value = [{ iri: '/test', domElements: ref([]), childIris: ref([]) }]
      const errorSpy = vi.spyOn(logger, 'error').mockImplementation((() => {}) as any)
      await manager.selectStackIndex(5, false)
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('5'))
      expect(manager.showManager.value).toBe(false)
    })

    test('when layout context differs and confirmed, updates _isEditingLayout and sets showManager true', async () => {
      const manager = createEditingManager()
      ;(manager as any).currentResourceStack.value = [{ iri: '/test', domElements: ref([]), childIris: ref([]) }]
      ;(manager as any).isLayoutStack.value = true
      vi.mocked(createConfirmDialog).mockReturnValue({ reveal: vi.fn().mockResolvedValue({ isCanceled: false }) } as any)
      await manager.selectStackIndex(0, false)
      expect((manager as any)._isEditingLayout.value).toBe(true)
      expect(manager.showManager.value).toBe(true)
    })

    test.each([
      [true, { title: 'Edit the shared layout?', description: 'Changes appear on every page that uses this layout.', keep: 'Cancel', go: 'Edit layout', tone: 'accent' }],
      [false, { title: 'Edit the page?', description: 'Changes appear on this page only, not on other pages using the layout.', keep: 'Cancel', go: 'Edit page', tone: 'accent' }],
    ])('switching to the layout (%s) asks in the kit confirm, as clone mode does', async (toLayout, options) => {
      const manager = createEditingManager()
      ;(manager as any).currentResourceStack.value = [{ iri: '/test', domElements: ref([]), childIris: ref([]) }]
      ;(manager as any)._isEditingLayout.value = !toLayout
      ;(manager as any).isLayoutStack.value = toLayout
      const reveal = vi.fn().mockResolvedValue({ isCanceled: true })
      vi.mocked(createConfirmDialog).mockReturnValue({ reveal } as any)
      await manager.selectStackIndex(0, false)
      expect(reveal).toHaveBeenCalledWith(options)
    })

    test('when layout context differs and cancelled, restores isLayoutStack and does not proceed', async () => {
      const manager = createEditingManager()
      ;(manager as any).currentResourceStack.value = [{ iri: '/test', domElements: ref([]), childIris: ref([]) }]
      ;(manager as any).isLayoutStack.value = true
      vi.mocked(createConfirmDialog).mockReturnValue({ reveal: vi.fn().mockResolvedValue({ isCanceled: true }) } as any)
      await manager.selectStackIndex(0, false)
      expect((manager as any).isLayoutStack.value).toBe(false)
      expect(manager.showManager.value).toBe(false)
    })

    test('calls resetStack(true) when fromContext is true', async () => {
      const manager = createEditingManager()
      const item = { iri: '/test', domElements: ref([]), childIris: ref([]) }
      ;(manager as any).currentResourceStack.value = [item]
      ;(manager as any).contextResourceStack.value = [item]
      const resetSpy = vi.spyOn(manager, 'resetStack')
      await manager.selectStackIndex(0, true)
      expect(resetSpy).toHaveBeenCalledWith(true)
    })

    test('does not call resetStack when fromContext is false', async () => {
      const manager = createEditingManager()
      const item = { iri: '/test', domElements: ref([]), childIris: ref([]) }
      ;(manager as any).currentResourceStack.value = [item]
      const resetSpy = vi.spyOn(manager, 'resetStack')
      await manager.selectStackIndex(0, false)
      expect(resetSpy).not.toHaveBeenCalled()
    })
  })

  describe('answering whether it selected, for a click replayed into on-page text (#648)', () => {
    function editingManager() {
      const mockAdminStore = { useStore: () => ({ state: reactive({ isEditing: true }) }) }
      const mockResourcesStore = { useStore: () => ({ state: reactive({}), findDraftComponentIri: (iri: string) => iri, isIriPublishableEquivalent: vi.fn().mockReturnValue(false), findAllPublishableIris: (iri: string) => [iri] }) }
      return new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, {} as any, fakeVueApp())
    }

    test('selectStackIndex resolves true once the stack is selected, and false when nothing was selected or the scope confirm was cancelled', async () => {
      const item = { iri: '/test', domElements: ref([]), childIris: ref([]) }
      const selecting = editingManager()
      ;(selecting as any).currentResourceStack.value = [item]
      expect(await selecting.selectStackIndex(0, false)).toBe(true)

      const empty = editingManager()
      ;(empty as any).currentResourceStack.value = []
      expect(await empty.selectStackIndex(0, false)).toBe(false)

      const cancelled = editingManager()
      ;(cancelled as any).currentResourceStack.value = [item]
      ;(cancelled as any).isLayoutStack.value = true
      vi.mocked(createConfirmDialog).mockReturnValue({ reveal: vi.fn().mockResolvedValue({ isCanceled: true }) } as any)
      expect(await cancelled.selectStackIndex(0, false)).toBe(false)
    })

    test('selectStack passes the answer on, as the link menu\'s Edit replays only after selecting', async () => {
      const manager = editingManager()
      const item = { iri: '/test', domElements: ref([]), childIris: ref([]) }

      expect(await manager.selectStack([item], 'page')).toBe(true)
    })

    test('a click dispatched through replayClick adds nothing to the stack, and clicks afterwards do again, even when the dispatch throws', () => {
      const manager = editingManager()
      const selected = [{ iri: '/selected', domElements: ref([]), childIris: ref([]) }]
      ;(manager as any).currentResourceStack.value = selected

      manager.replayClick(() => manager.addToStack({ iri: '/replayed', clickTarget: 'x', domElements: ref([]), childIris: ref([]) } as any))
      expect((manager as any).currentResourceStack.value).toBe(selected)
      expect(manager.isPopulating.value).toBe(false)

      expect(() => manager.replayClick(() => {
        throw new Error('handler')
      })).toThrow('handler')
      manager.addToStack({ iri: '/next', clickTarget: 'y', domElements: ref([]), childIris: ref([]) } as any)
      expect((manager as any).currentResourceStack.value.map((entry: { iri: string }) => entry.iri)).toEqual(['/next'])
    })
  })

  describe('the click being dispatched, read by the resource manager\'s click handlers', () => {
    test.each([
      ['selectFromModule', 'isModuleSelect'],
      ['replayClick', 'isReplay'],
    ] as const)('%s marks %s only while its dispatch runs, even when it throws', (method, flag) => {
      const manager = new ResourceStackManager({ useStore: () => ({ state: reactive({ isEditing: true }) }) } as any, { useStore: () => ({ state: reactive({}), findDraftComponentIri: (iri: string) => iri }) } as any, {} as any, fakeVueApp())
      const seen: boolean[] = []

      manager[method](() => seen.push(manager[flag]))
      expect(() => manager[method](() => {
        seen.push(manager[flag])
        throw new Error('handler')
      })).toThrow('handler')

      expect(seen).toEqual([true, true])
      expect(manager[flag]).toBe(false)
    })

    test('selecting a link from the module selects it and never follows it, even when the site handles the click first', () => {
      const manager = new ResourceStackManager({ useStore: () => ({ state: reactive({ isEditing: true }) }) } as any, { useStore: () => ({ state: reactive({}), findDraftComponentIri: (iri: string) => iri }) } as any, {} as any, fakeVueApp())
      const link = document.createElement('a')
      link.href = '/elsewhere'
      const heard = vi.fn()
      link.addEventListener('click', (event) => {
        heard()
        event.stopPropagation()
      })
      document.body.append(link)
      const click = () => new MouseEvent('click', { bubbles: true, cancelable: true })

      const fromModule = click()
      manager.selectFromModule(() => link.dispatchEvent(fromModule))
      expect(heard).toHaveBeenCalledOnce()
      expect(fromModule.defaultPrevented).toBe(true)

      const refused = click()
      expect(() => manager.selectFromModule(() => {
        throw new Error('handler')
      })).toThrow('handler')
      link.addEventListener('click', event => heard(event.defaultPrevented), { once: true })
      link.dispatchEvent(refused)
      expect(heard).toHaveBeenLastCalledWith(false)
      link.remove()
    })
  })

  describe('insertResourceStackItem', () => {
    function createManagerWithFindAll() {
      const mockAdminStore = {
        useStore: () => ({ state: reactive({ isEditing: true }) }),
      }
      const mockResourcesStore = {
        useStore: () => ({
          state: reactive({}),
          findDraftComponentIri: (iri: string) => iri,
          isIriPublishableEquivalent: vi.fn().mockReturnValue(false),
          findAllPublishableIris: vi.fn((iri: string) => [iri]),
        }),
      }
      return new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, {} as any, fakeVueApp())
    }

    function makeStackItem(iri: string, childIris: string[] = []) {
      return { iri, domElements: ref([]), childIris: ref(childIris) }
    }

    test('appends item to empty stack', () => {
      const manager = createManagerWithFindAll()
      const item = makeStackItem('/component/1')
      ;(manager as any).insertResourceStackItem(item, false)
      expect((manager as any).currentResourceStack.value).toContain(item)
    })

    test('inserts before existing item whose childIris include the new item', () => {
      const manager = createManagerWithFindAll()
      const parent = makeStackItem('/_/component_groups/grp1', ['/component/child1'])
      ;(manager as any).currentResourceStack.value = [parent]
      const child = makeStackItem('/component/child1')
      ;(manager as any).insertResourceStackItem(child, false)
      const stack = (manager as any).currentResourceStack.value
      expect(stack[0]).toBe(child)
      expect(stack[1]).toBe(parent)
    })
  })

  describe('redrawFocus', () => {
    test('does nothing when focusProxy is not set', () => {
      const { manager } = createResourceManager()
      expect(() => manager.redrawFocus()).not.toThrow()
    })

    test('calls redraw on focusProxy when set', () => {
      const { manager } = createResourceManager()
      const redrawFn = vi.fn()
      ;(manager as any).focusProxy = { redraw: redrawFn }
      manager.redrawFocus()
      expect(redrawFn).toHaveBeenCalledOnce()
    })
  })

  describe('removeFocusComponent (private)', () => {
    test('unmounts focusComponent and removes focusWrapper when both set', () => {
      const { manager } = createResourceManager()
      const unmount = vi.fn()
      const remove = vi.fn()
      ;(manager as any).focusComponent = { unmount }
      ;(manager as any).focusWrapper = { remove }
      ;(manager as any).focusProxy = {}
      ;(manager as any).removeFocusComponent()
      expect(unmount).toHaveBeenCalledOnce()
      expect(remove).toHaveBeenCalledOnce()
      expect((manager as any).focusComponent).toBeUndefined()
      expect((manager as any).focusProxy).toBeUndefined()
      expect((manager as any).focusWrapper).toBeUndefined()
    })

    test('handles when neither focusComponent nor focusWrapper is set', () => {
      const { manager } = createResourceManager()
      expect(() => (manager as any).removeFocusComponent()).not.toThrow()
    })
  })

  describe('showManager watcher → removeFocusComponent', () => {
    test('the showManager watcher callback removes the focus component when showManager becomes false', () => {
      const { manager } = createResourceManager()
      const removeSpy = vi.spyOn(manager as any, 'removeFocusComponent')

      const watchCalls = vi.mocked(watch).mock.calls
      const showManagerWatchCall = watchCalls.find(call => call[0] === manager.showManager)
      expect(showManagerWatchCall).toBeDefined()
      const callback = showManagerWatchCall![1] as (v: boolean) => void

      callback(false)
      expect(removeSpy).toHaveBeenCalledOnce()

      removeSpy.mockClear()
      callback(true)
      expect(removeSpy).not.toHaveBeenCalled()
    })
  })

  describe('handleCurrentStackItemChange (private)', () => {
    test('caches the stack item, then calls scrollIntoView and createFocusComponent', async () => {
      const { manager } = createResourceManager()
      const scrollSpy = vi.spyOn(manager as any, 'scrollIntoView').mockImplementation(() => {})
      const createFocusSpy = vi.spyOn(manager as any, 'createFocusComponent').mockImplementation(() => {})
      const item = { iri: '/component/1', domElements: ref([]), childIris: ref([]) }

      await (manager as any).handleCurrentStackItemChange(item)

      expect((manager as any).cachedCurrentStackItem.value).toBe(item)
      expect(scrollSpy).toHaveBeenCalledOnce()
      expect(createFocusSpy).toHaveBeenCalledOnce()
    })

    test('a selection made by a click on the page does not scroll it into view, as it is under the pointer', async () => {
      const { manager } = createResourceManager({ state: { isEditing: true } })
      const scrollSpy = vi.spyOn(manager as any, 'scrollIntoView').mockImplementation(() => {})
      vi.spyOn(manager as any, 'createFocusComponent').mockImplementation(() => {})
      vi.spyOn(manager as any, 'insertResourceStackItem').mockImplementation(() => {})
      ;(manager as any).currentClickTarget = ref(null)

      manager.addToStack({ iri: '/component/1', clickTarget: document.body } as any)
      await (manager as any).handleCurrentStackItemChange({ iri: '/component/1', domElements: ref([]), childIris: ref([]) })

      expect(scrollSpy).not.toHaveBeenCalled()
    })

    test('a selection a module makes still scrolls it into view, and so does the next change after a click', async () => {
      const { manager } = createResourceManager({ state: { isEditing: true } })
      const scrollSpy = vi.spyOn(manager as any, 'scrollIntoView').mockImplementation(() => {})
      vi.spyOn(manager as any, 'createFocusComponent').mockImplementation(() => {})
      vi.spyOn(manager as any, 'insertResourceStackItem').mockImplementation(() => {})
      const item = { iri: '/component/1', domElements: ref([]), childIris: ref([]) }

      ;(manager as any).currentClickTarget = ref(null)
      manager.selectFromModule(() => manager.addToStack({ iri: '/component/1', clickTarget: document.body } as any))
      await (manager as any).handleCurrentStackItemChange(item)
      expect(scrollSpy).toHaveBeenCalledOnce()

      ;(manager as any).currentClickTarget = ref(null)
      manager.addToStack({ iri: '/component/2', clickTarget: document.body } as any)
      await (manager as any).handleCurrentStackItemChange(item)
      await (manager as any).handleCurrentStackItemChange(item)
      expect(scrollSpy).toHaveBeenCalledTimes(2)
    })

    test('caches undefined when stack item is undefined', async () => {
      const { manager } = createResourceManager()
      vi.spyOn(manager as any, 'scrollIntoView').mockImplementation(() => {})
      vi.spyOn(manager as any, 'createFocusComponent').mockImplementation(() => {})
      ;(manager as any).cachedCurrentStackItem.value = { iri: '/old' }

      await (manager as any).handleCurrentStackItemChange(undefined)

      expect((manager as any).cachedCurrentStackItem.value).toBeUndefined()
    })
  })

  describe('confirmStackChange (private) - fromContext cancel branch', () => {
    test('calls resetStack(true) and returns false when cancelled from context', async () => {
      const { manager } = createResourceManager()
      const resetSpy = vi.spyOn(manager, 'resetStack')
      vi.mocked(createConfirmDialog).mockReturnValue({
        reveal: vi.fn().mockResolvedValue({ isCanceled: true }),
      } as any)

      const result = await (manager as any).confirmStackChange({ title: 't', content: 'c' }, true)

      expect(result).toBe(false)
      expect(resetSpy).toHaveBeenCalledWith(true)
    })

    test('restores cached new stack and returns true when confirmed (not from context)', async () => {
      const { manager } = createResourceManager()
      const newStack = [{ iri: '/new', domElements: ref([]), childIris: ref([]) }]
      const prevStack = [{ iri: '/prev', domElements: ref([]), childIris: ref([]) }]
      ;(manager as any).currentResourceStack.value = newStack
      ;(manager as any).previousResourceStack.value = prevStack
      vi.mocked(createConfirmDialog).mockReturnValue({
        reveal: vi.fn().mockResolvedValue({ isCanceled: false }),
      } as any)

      const result = await (manager as any).confirmStackChange({ title: 't', content: 'c' }, false)

      expect(result).toBe(true)
      expect((manager as any).currentResourceStack.value).toBe(newStack)
    })
  })

  describe('insertResourceStackItem - existing item without childIris', () => {
    test('appends when an existing item has falsy childIris value', () => {
      const mockAdminStore = { useStore: () => ({ state: reactive({ isEditing: true }) }) }
      const mockResourcesStore = {
        useStore: () => ({
          state: reactive({}),
          findDraftComponentIri: (iri: string) => iri,
          isIriPublishableEquivalent: vi.fn().mockReturnValue(false),
          findAllPublishableIris: vi.fn((iri: string) => [iri]),
        }),
      }
      const manager = new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, {} as any, fakeVueApp())
      const existing = { iri: '/_/component_groups/grp1', domElements: ref([]), childIris: { value: undefined } as any }
      ;(manager as any).currentResourceStack.value = [existing]
      const child = { iri: '/component/child1', domElements: ref([]), childIris: ref([]) }

      ;(manager as any).insertResourceStackItem(child, false)

      const stack = (manager as any).currentResourceStack.value
      expect(stack[stack.length - 1]).toBe(child)
    })
  })

  describe('refreshFocusForIri', () => {
    test('updates domElements for the matching stack item and recreates the focus component', () => {
      const { manager } = createResourceManager()
      const createFocusSpy = vi.spyOn(manager as any, 'createFocusComponent').mockImplementation(() => {})
      const oldEls = ref<HTMLElement[]>([])
      const item = { iri: '/component/1', domElements: oldEls, childIris: ref([]) }
      const other = { iri: '/component/2', domElements: ref([]), childIris: ref([]) }
      ;(manager as any).currentResourceStack.value = [other, item]

      const newEls = ref<HTMLElement[]>([])
      manager.refreshFocusForIri('/component/1', newEls)

      expect(item.domElements).toBe(newEls)
      expect(createFocusSpy).toHaveBeenCalledOnce()
    })

    test('does not change any item when iri is not in stack but still recreates focus component', () => {
      const { manager } = createResourceManager()
      const createFocusSpy = vi.spyOn(manager as any, 'createFocusComponent').mockImplementation(() => {})
      const original = ref<HTMLElement[]>([])
      const item = { iri: '/component/1', domElements: original, childIris: ref([]) }
      ;(manager as any).currentResourceStack.value = [item]

      manager.refreshFocusForIri('/component/does-not-exist', ref<HTMLElement[]>([]))

      expect(item.domElements).toBe(original)
      expect(createFocusSpy).toHaveBeenCalledOnce()
    })
  })

  describe('createFocusComponent (private)', () => {
    function createManagerForFocus() {
      const mockAdminStore = { useStore: () => ({ state: reactive({ isEditing: true }) }) }
      const mockResourcesStore = {
        useStore: () => ({
          state: reactive({}),
          isIriPublishableEquivalent: vi.fn().mockReturnValue(false),
          findDraftComponentIri: vi.fn((iri: string) => iri),
        }),
      }
      return new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, {} as any, fakeVueApp())
    }

    beforeEach(() => {
      mockVueAppContainer.value = document.createElement('div')
      document.body.appendChild(mockVueAppContainer.value)
    })

    test('returns early without mounting when there is no current iri / stack item', async () => {
      const manager = createManagerForFocus()
      manager.showManager.value = false
      const removeSpy = vi.spyOn(manager as any, 'removeFocusComponent')

      await (manager as any).createFocusComponent()

      expect(removeSpy).toHaveBeenCalledOnce()
      expect((manager as any).focusComponent).toBeUndefined()
      expect((manager as any).focusWrapper).toBeUndefined()
    })

    test('mounts a focus component into the vue app container when an iri and stack item exist', async () => {
      const manager = createManagerForFocus()
      manager.showManager.value = true
      ;(manager as any).currentResourceStack.value = [{ iri: '/component/1', domElements: ref([]), childIris: ref([]) }]

      await (manager as any).createFocusComponent()

      expect((manager as any).focusComponent).toBeDefined()
      expect((manager as any).focusProxy).toBeDefined()
      const wrapper: HTMLElement = (manager as any).focusWrapper
      expect(wrapper).toBeDefined()
      expect(wrapper.className).toContain('cwa:focus-wrapper')
      expect(mockVueAppContainer.value!.contains(wrapper)).toBe(true)

      ;(manager as any).removeFocusComponent()
    })

    test('mounts nothing when the selection is emptied while the focus is still loading', async () => {
      const manager = createManagerForFocus()
      manager.showManager.value = true
      ;(manager as any).currentResourceStack.value = [{ iri: '/component/1', domElements: ref([]), childIris: ref([]) }]
      await nextTick()

      const pending = (manager as any).createFocusComponent()
      ;(manager as any).currentResourceStack.value = []
      await pending
      await flushPromises()

      expect((manager as any).focusComponent).toBeUndefined()
      expect((manager as any).focusWrapper).toBeUndefined()
      expect(mockVueAppContainer.value!.children).toHaveLength(0)
    })

    test('the focus drawn for a stack item keeps that item\'s IRI once another is selected, so for the frame before it is replaced it draws no outline or cut-out for the new selection\'s instances, and follows its own item\'s draft', async () => {
      const draftOf = ref<Record<string, string>>({})
      const manager = new ResourceStackManager(
        { useStore: () => ({ state: reactive({ isEditing: true }) }) } as any,
        { useStore: () => ({ state: reactive({}), isIriPublishableEquivalent: vi.fn().mockReturnValue(false), findDraftComponentIri: (iri: string) => draftOf.value[iri] }) } as any,
        {} as any,
        {} as any,
      )
      manager.showManager.value = true
      const first = { iri: '/component/1', domElements: ref([]), childIris: ref([]) }
      ;(manager as any).currentResourceStack.value = [first]
      mockComponentFocusProps.length = 0
      await (manager as any).createFocusComponent()
      const [focus] = mockComponentFocusProps
      expect(focus!.iri.value).toBe('/component/1')

      draftOf.value = { '/component/1': '/component/1-draft' }
      ;(manager as any).currentResourceStack.value = [{ ...first }]
      expect(focus!.iri.value).toBe('/component/1-draft')

      ;(manager as any).currentResourceStack.value = [{ iri: '/component/2', domElements: ref([]), childIris: ref([]) }]
      expect(manager.currentIri.value).toBe('/component/2')
      expect(focus!.iri.value).toBe('/component/1-draft')

      ;(manager as any).removeFocusComponent()
    })

    test('mounts the component itself so redrawFocus reaches its exposed redraw', async () => {
      const manager = createManagerForFocus()
      manager.showManager.value = true
      ;(manager as any).currentResourceStack.value = [{ iri: '/component/1', domElements: ref([]), childIris: ref([]) }]

      await (manager as any).createFocusComponent()
      manager.redrawFocus()

      expect(mockComponentFocusRedraw).toHaveBeenCalledOnce()

      ;(manager as any).removeFocusComponent()
    })
  })

  describe('scrollIntoView (private)', () => {
    function createManagerForScroll() {
      const mockAdminStore = { useStore: () => ({ state: reactive({ isEditing: true }) }) }
      const mockResourcesStore = {
        useStore: () => ({
          state: reactive({}),
          findDraftComponentIri: (iri: string) => iri,
          isIriPublishableEquivalent: vi.fn().mockReturnValue(false),
        }),
      }
      const manager = new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, {} as any, fakeVueApp())
      manager.showManager.value = true
      return manager
    }

    beforeEach(() => vi.restoreAllMocks())

    test('returns early when there is no current stack item', () => {
      const manager = createManagerForScroll()
      manager.showManager.value = false
      const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
      ;(manager as any).scrollIntoView()
      expect(scrollToSpy).not.toHaveBeenCalled()
    })

    test('does not scroll when element is inside the viewport', () => {
      const manager = createManagerForScroll()
      const el = document.createElement('div')
      el.getBoundingClientRect = () => ({ top: 200, left: 10, bottom: 300, right: 100 }) as DOMRect
      ;(manager as any).currentResourceStack.value = [{ iri: '/component/1', domElements: ref([el]), childIris: ref([]) }]
      const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})

      ;(manager as any).scrollIntoView()

      expect(scrollToSpy).not.toHaveBeenCalled()
    })

    test('scrolls to the first element when it is outside the viewport', () => {
      const manager = createManagerForScroll()
      const el = document.createElement('div')
      el.getBoundingClientRect = () => ({ top: 10, left: 10, bottom: 50, right: 100 }) as DOMRect
      ;(manager as any).currentResourceStack.value = [{ iri: '/component/1', domElements: ref([el]), childIris: ref([]) }]
      const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})

      ;(manager as any).scrollIntoView()

      expect(scrollToSpy).toHaveBeenCalledOnce()
      const arg = scrollToSpy.mock.calls[0][0] as ScrollToOptions
      expect(arg.behavior).toBe('smooth')
      expect(arg.top).toBe(10 + window.scrollY - 100)
    })

    test('ignores non-element nodes and uses the first element node', () => {
      const manager = createManagerForScroll()
      const textNode = document.createTextNode('text') as unknown as HTMLElement
      const el = document.createElement('div')
      el.getBoundingClientRect = () => ({ top: 5, left: 0, bottom: 20, right: 50 }) as DOMRect
      ;(manager as any).currentResourceStack.value = [{ iri: '/component/1', domElements: ref([textNode, el]), childIris: ref([]) }]
      const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})

      ;(manager as any).scrollIntoView()

      expect(scrollToSpy).toHaveBeenCalledOnce()
    })

    test('does not scroll a large component whose bottom is already in view (#253)', () => {
      const manager = createManagerForScroll()
      const el = document.createElement('div')
      el.getBoundingClientRect = () => ({ top: -2000, left: 0, bottom: 400, right: 100 }) as DOMRect
      ;(manager as any).currentResourceStack.value = [{ iri: '/component/1', domElements: ref([el]), childIris: ref([]) }]
      const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})

      ;(manager as any).scrollIntoView()

      expect(scrollToSpy).not.toHaveBeenCalled()
    })
  })

  describe('isElementOutsideViewport (private)', () => {
    function createBareManager() {
      const mockAdminStore = { useStore: () => ({ state: reactive({ isEditing: false }) }) }
      const mockResourcesStore = {
        useStore: () => ({ state: reactive({}), findDraftComponentIri: (iri: string) => iri, isIriPublishableEquivalent: vi.fn().mockReturnValue(false) }),
      }
      return new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, {} as any, fakeVueApp())
    }

    test('returns true when element top is above the yOffset', () => {
      const manager = createBareManager()
      const el = document.createElement('div')
      el.getBoundingClientRect = () => ({ top: 10, left: 10, bottom: 50, right: 50 }) as DOMRect
      expect((manager as any).isElementOutsideViewport(el)).toBe(true)
    })

    test('returns false when element is fully within viewport', () => {
      const manager = createBareManager()
      const el = document.createElement('div')
      el.getBoundingClientRect = () => ({ top: 150, left: 10, bottom: 200, right: 50 }) as DOMRect
      expect((manager as any).isElementOutsideViewport(el)).toBe(false)
    })

    test('reduces the visible area by the manager spacer height when present', () => {
      const manager = createBareManager()
      const spacer = document.createElement('div')
      spacer.id = 'cwa-manager-spacer'
      Object.defineProperty(spacer, 'offsetHeight', { value: 400, configurable: true })
      document.body.appendChild(spacer)

      const el = document.createElement('div')
      el.getBoundingClientRect = () => ({ top: window.innerHeight - 300, left: 10, bottom: window.innerHeight - 250, right: 50 }) as DOMRect

      expect((manager as any).isElementOutsideViewport(el)).toBe(true)
      spacer.remove()
      expect((manager as any).isElementOutsideViewport(el)).toBe(false)
    })

    test('returns false for a large element straddling the viewport (top above the fold, bottom below) — #253', () => {
      const manager = createBareManager()
      const el = document.createElement('div')
      el.getBoundingClientRect = () => ({ top: -2000, left: 0, bottom: window.innerHeight + 500, right: 50 }) as DOMRect
      expect((manager as any).isElementOutsideViewport(el)).toBe(false)
    })

    test('returns true when the element is entirely below the visible area', () => {
      const manager = createBareManager()
      const el = document.createElement('div')
      el.getBoundingClientRect = () => ({ top: window.innerHeight + 50, left: 10, bottom: window.innerHeight + 200, right: 50 }) as DOMRect
      expect((manager as any).isElementOutsideViewport(el)).toBe(true)
    })
  })
  describe('clone mode clicks (#157)', () => {
    test('restorePreviousStack puts back the selection from before the click and ends populating', () => {
      const { manager } = createResourceManager()
      const previous = [{ iri: '/component/selected', domElements: ref([]), childIris: ref([]) }]
      const clicked = [{ iri: '/component/clicked', domElements: ref([]), childIris: ref([]) }]
      ;(manager as any).previousResourceStack.value = previous
      ;(manager as any).currentResourceStack.value = clicked
      ;(manager as any).currentClickTarget.value = document.createElement('div')

      manager.restorePreviousStack()

      expect((manager as any).currentResourceStack.value).toBe(previous)
      expect(manager.isPopulating.value).toBe(false)
    })

    test('restorePreviousStack keeps the selection after a click that hits no resource (empty space, or a link outside any resource)', () => {
      const { manager } = createResourceManager({ state: reactive({ isEditing: true }) })
      const selected = [{ iri: '/component/selected', domElements: ref([]), childIris: ref([]) }]
      ;(manager as any).currentResourceStack.value = selected

      manager.completeStack({ clickTarget: document.createElement('div') }, false, 'page')
      expect(manager.resourceStack.value).toEqual([])

      manager.restorePreviousStack()

      expect(manager.resourceStack.value).toBe(selected)
    })
  })

  describe('selectStack, the link menu\'s Edit', () => {
    function createEditingManager() {
      const mockAdminStore = { useStore: () => ({ state: reactive({ isEditing: true }) }) }
      const mockResourcesStore = {
        useStore: () => ({ state: reactive({}), findDraftComponentIri: (iri: string) => iri, isIriPublishableEquivalent: vi.fn().mockReturnValue(false) }),
      }
      return new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, {} as any, fakeVueApp())
    }

    test('selects the stack a link click built after the menu put the previous selection back', async () => {
      const manager = createEditingManager()
      const selected = [{ iri: '/component/selected', domElements: ref([]), childIris: ref([]) }]
      const clicked = [{ iri: '/component/link', domElements: ref([]), childIris: ref([]) }]
      ;(manager as any).currentResourceStack.value = selected
      manager.showManager.value = true

      await manager.selectStack(clicked, 'page')

      expect(manager.currentStackItem.value).toBe(clicked[0])
      expect(manager.showManager.value).toBe(true)
    })

    test('a link in the other scope asks only now, and Cancel keeps the selection from before the click', async () => {
      const manager = createEditingManager()
      const selected = [{ iri: '/component/selected', domElements: ref([]), childIris: ref([]) }]
      const clicked = [{ iri: '/component/layout-link', domElements: ref([]), childIris: ref([]) }]
      ;(manager as any).currentResourceStack.value = selected
      manager.showManager.value = true
      const reveal = vi.fn().mockResolvedValue({ isCanceled: true })
      vi.mocked(createConfirmDialog).mockReturnValue({ reveal } as any)

      await manager.selectStack(clicked, 'layout')

      expect(reveal).toHaveBeenCalledWith(expect.objectContaining({ title: 'Edit the shared layout?' }))
      expect(manager.currentStackItem.value).toBe(selected[0])
      expect(manager.isEditingLayout.value).toBe(false)
    })
  })

  describe('switchScope, asked before a link menu in the other scope', () => {
    function createEditingManager() {
      const mockAdminStore = { useStore: () => ({ state: reactive({ isEditing: true }) }) }
      const mockResourcesStore = {
        useStore: () => ({ state: reactive({}), findDraftComponentIri: (iri: string) => iri, isIriPublishableEquivalent: vi.fn().mockReturnValue(false) }),
      }
      return new ResourceStackManager(mockAdminStore as any, mockResourcesStore as any, {} as any, fakeVueApp())
    }

    test('someone who cannot publish still switches scope, since typing in a layout component goes to its draft (#634)', async () => {
      const vueApp = { _context: {}, config: { globalProperties: { $cwa: { auth: { canPublish: computed(() => false) } } } } }
      const manager = new ResourceStackManager({ useStore: () => ({ state: reactive({ isEditing: true }) }) } as any, { useStore: () => ({ state: reactive({}), findDraftComponentIri: (iri: string) => iri, isIriPublishableEquivalent: vi.fn().mockReturnValue(false) }) } as any, {} as any, vueApp as any)
      const reveal = vi.fn().mockResolvedValue({ isCanceled: false })
      vi.mocked(createConfirmDialog).mockReturnValue({ reveal } as any)

      expect(await manager.switchScope('layout')).toBe(true)

      expect(reveal.mock.calls[0]![0]).not.toHaveProperty('blocked')
      expect(manager.isEditingLayout.value).toBe(true)
    })

    test('in the scope being edited it asks nothing and answers true', async () => {
      const manager = createEditingManager()
      const reveal = vi.fn()
      vi.mocked(createConfirmDialog).mockReturnValue({ reveal } as any)

      expect(await manager.switchScope('page')).toBe(true)

      expect(reveal).not.toHaveBeenCalled()
      expect(manager.isEditingLayout.value).toBe(false)
    })

    test('in the other scope it asks, and Edit layout switches and empties the selection, which nothing brings back, so Edit then selects the clicked component with no second confirm', async () => {
      const manager = createEditingManager()
      const selected = [{ iri: '/component/selected', domElements: ref([]), childIris: ref([]) }]
      const clicked = [{ iri: '/component/layout-link', domElements: ref([]), childIris: ref([]) }]
      ;(manager as any).currentResourceStack.value = selected
      ;(manager as any).previousResourceStack.value = selected
      manager.showManager.value = true
      const reveal = vi.fn().mockResolvedValue({ isCanceled: false })
      vi.mocked(createConfirmDialog).mockReturnValue({ reveal } as any)

      expect(await manager.switchScope('layout')).toBe(true)

      expect(reveal).toHaveBeenCalledTimes(1)
      expect(reveal).toHaveBeenCalledWith(expect.objectContaining({ title: 'Edit the shared layout?' }))
      expect(manager.isEditingLayout.value).toBe(true)
      expect(manager.currentStackItem.value).toBeUndefined()
      expect(manager.resourceStack.value).toEqual([])
      expect(manager.showManager.value).toBe(false)
      manager.restorePreviousStack()
      expect(manager.resourceStack.value).toEqual([])

      await manager.selectStack(clicked, 'layout')

      expect(reveal).toHaveBeenCalledTimes(1)
      expect(manager.currentStackItem.value).toBe(clicked[0])
    })

    test('Cancel answers false and keeps the scope and the selection', async () => {
      const manager = createEditingManager()
      const selected = [{ iri: '/component/selected', domElements: ref([]), childIris: ref([]) }]
      ;(manager as any).currentResourceStack.value = selected
      manager.showManager.value = true
      vi.mocked(createConfirmDialog).mockReturnValue({ reveal: vi.fn().mockResolvedValue({ isCanceled: true }) } as any)

      expect(await manager.switchScope('layout')).toBe(false)

      expect(manager.isEditingLayout.value).toBe(false)
      expect(manager.currentStackItem.value).toBe(selected[0])
    })

    test('from the layout, a page link asks Edit the page?, switches back and empties the layout selection', async () => {
      const manager = createEditingManager()
      ;(manager as any)._isEditingLayout.value = true
      ;(manager as any).currentResourceStack.value = [{ iri: '/component/in-layout', domElements: ref([]), childIris: ref([]) }]
      manager.showManager.value = true
      const reveal = vi.fn().mockResolvedValue({ isCanceled: false })
      vi.mocked(createConfirmDialog).mockReturnValue({ reveal } as any)

      expect(await manager.switchScope('page')).toBe(true)

      expect(reveal).toHaveBeenCalledWith(expect.objectContaining({ title: 'Edit the page?' }))
      expect(manager.isEditingLayout.value).toBe(false)
      expect(manager.currentStackItem.value).toBeUndefined()
      expect(manager.resourceStack.value).toEqual([])
    })
  })
})
