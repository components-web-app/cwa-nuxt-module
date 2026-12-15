// @vitest-environment nuxt
import { describe, expect, test, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import * as vue from 'vue'
import { computed, reactive, ref } from 'vue'
import ComponentPosition from '../core/ComponentPosition.vue'
import ComponentGroup from './ComponentGroup.vue'
import { CwaResourceApiStatuses, NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import { ComponentGroupUtilSynchronizer } from '#cwa/templates/components/main/_parts/component-group-synchronizer'
import * as cwaComposables from '#cwa/composables/public/cwa'
import * as cwaResourceManageableComposables from '#cwa/composables/cwa-resource-manageable'
import { useComponentGroupPositions } from '#cwa/templates/components/main/_parts/component-group-positions'

vi.mock('./_parts/component-group-synchronizer', () => {
  return {
    ComponentGroupUtilSynchronizer: vi.fn(function () {
      return {
        createSyncWatcher: vi.fn(),
      }
    }),
  }
})

vi.mock('./_parts/component-group-positions', () => {
  return {
    useComponentGroupPositions: vi.fn(() => {
      return {
        componentPositions: computed(() => undefined),
        groupIsReordering: computed(() => false),
      }
    }),
  }
})

vi.mock('vue', async () => {
  const mod = await vi.importActual<typeof import('vue')>('vue')
  return {
    ...mod,
    watch: vi.fn(mod.watch),
  }
})

const mockReference = 'mockReference'
const mockResourceReference = 'mockResourceReference'
const mockLocation = 'mockLocation'
const mockPublishedIris: Record<string, string | undefined> = reactive({})
const mockIsComponentGroupDisabled = vi.fn(() => false)
const mockCwaResources = {
  findPublishedComponentIri: vi.fn((iri: string) => computed(() => (iri in mockPublishedIris ? mockPublishedIris[iri] : iri))),
  getResource: vi.fn().mockImplementation(() => vue.computed(() => { return undefined })),
  getComponentGroupByReference: vi.fn().mockName('getComponentGroupByReference'),
  newResource: vi.fn().mockImplementation(() => computed(() => undefined)),
}

function createWrapper(ops: {
  isLoading?: boolean
  reference?: string
  location?: string
  allowedComponents?: string[] | null
  maxComponents?: number | null
  hideComponentSearch?: boolean
  signedIn?: boolean
  isEditing?: boolean
} = {}) {
  const {
    isLoading = false,
    reference = mockReference,
    signedIn = false,
    isEditing = true,
  } = ops
  const location = 'location' in ops ? ops.location : mockLocation
  const allowedComponents = 'allowedComponents' in ops ? ops.allowedComponents : []
  // @ts-expect-error
  vi.spyOn(cwaComposables, 'useCwa').mockImplementation(() => {
    return {
      auth: { signedIn: vue.ref(signedIn), isAdmin: vue.computed(() => false), canEdit: vue.computed(() => false) },
      resources: {
        ...mockCwaResources,
        isLoading: { value: isLoading },
        getPositionSortDisplayNumber: vi.fn(iri => `mock_sort_${iri}`),
      },
      resourcesManager: {
        createResource: vi.fn(),
        updateResource: vi.fn(),
      },
      admin: {
        isEditing,
        resourceStackManager: {
          isComponentGroupDisabled: mockIsComponentGroupDisabled,
        },
        resourceManager: {
          addResourceEvent: ref(),
        },
        eventBus: {
          on: vi.fn(),
          off: vi.fn(),
        },
      },
    }
  })

  // vi.spyOn(cwaResourceManageableComposables, 'useCwaResourceManageable').mockImplementation

  return mount(ComponentGroup, {
    props: {
      reference,
      location,
      allowedComponents,
      hideComponentSearch: ops.hideComponentSearch,
      ...('maxComponents' in ops ? { maxComponents: ops.maxComponents } : {}),
    },
    shallow: true,
  })
}

describe('ComponentGroup', () => {
  afterEach(() => {
    vi.clearAllMocks()
    mockCwaResources.getResource.mockReset().mockImplementation(() => vue.computed(() => undefined))
    mockCwaResources.getComponentGroupByReference.mockReset()
    for (const key of Object.keys(mockPublishedIris)) {
      delete mockPublishedIris[key]
    }
    vi.mocked(useComponentGroupPositions).mockReset().mockImplementation(() => ({
      componentPositions: computed(() => undefined),
      groupIsReordering: computed(() => false),
    }) as any)
    vi.mocked(ComponentGroupUtilSynchronizer).mockReset().mockImplementation(function () {
      return { createSyncWatcher: vi.fn() } as any
    })
  })

  describe('computed properties', () => {
    describe('fullReference', () => {
      test('should return a custom reference IF there is no resource matching location', () => {
        const wrapper = createWrapper()

        expect(wrapper.vm.fullReference).toEqual(`mockReference_mockLocation`)
        expect(mockCwaResources.getResource).toHaveBeenCalledWith(mockLocation)
      })

      test('should return fullReference BASED on location resource data', () => {
        vi.spyOn(mockCwaResources, 'getResource').mockImplementationOnce(() => {
          return {
            value: {
              data: {
                reference: mockResourceReference,
              },
            },
          }
        })

        const wrapper = createWrapper()
        expect(wrapper.vm.fullReference).toEqual(`${mockReference}_${mockLocation}`)
        expect(mockCwaResources.getResource).toHaveBeenCalledWith(mockLocation)
      })
    })

    describe('resource', () => {
      test('should return resource from resources list BASED on type AND full reference', () => {
        vi.spyOn(mockCwaResources, 'getComponentGroupByReference').mockImplementationOnce(() => {
          return 'COMPY-PONENET'
        })

        // todo: see if we can isolate as this mock is because we seem to have to call fullReference computedref
        vi.spyOn(mockCwaResources, 'getResource').mockImplementationOnce(() => {
          return {
            value: {
              data: {
                reference: mockResourceReference,
              },
            },
          }
        })

        const wrapper = createWrapper()
        expect(wrapper.vm.resource).toEqual('COMPY-PONENET')
        expect(mockCwaResources.getComponentGroupByReference).toHaveBeenCalledWith(`${mockReference}_${mockLocation}`)
      })
    })

    describe('showLoader', () => {
      test('should return false IF resources loading flag is false', () => {
        const wrapper = createWrapper()

        expect(wrapper.vm.showLoader).toEqual(false)
      })

      test('should return true IF resources loading flag is true AND resource is not defined', () => {
        const wrapper = createWrapper({
          isLoading: true,
        })

        expect(wrapper.vm.showLoader).toEqual(true)
      })

      test('should return true IF resources loading flag is true AND resource is in loading state', () => {
        // todo: is we can mock other computed vars then we do not need to mock all these as in depth to get other computeds to return
        vi.spyOn(mockCwaResources, 'getComponentGroupByReference').mockImplementationOnce(() => {
          return {
            data: undefined,
            apiState: {
              status: CwaResourceApiStatuses.IN_PROGRESS,
            },
          }
        })
        vi.spyOn(mockCwaResources, 'getResource').mockImplementationOnce(() => {
          return {
            value: {
              data: {
                reference: 'anything',
              },
            },
          }
        })

        const wrapper = createWrapper({
          isLoading: true,
        })

        expect(wrapper.vm.showLoader).toEqual(true)
      })
    })

    describe('componentPositions', () => {
      test.each([{
        component: {
          data: undefined,
        },
      }, { component: undefined }])('should return undefined if component is $component', ({ component }) => {
        vi.spyOn(mockCwaResources, 'getResource').mockImplementationOnce(() => {
          return {
            value: {
              data: {
                reference: 'anything',
              },
            },
          }
        })
        vi.spyOn(mockCwaResources, 'getComponentGroupByReference').mockImplementationOnce(() => {
          return component
        })
        const wrapper = createWrapper()

        expect(wrapper.vm.componentPositions).toBeUndefined()
        void wrapper.vm.resource // ensure getComponentGroupByReference mock is always consumed
      })

      test('should return resource component positions from resources store', () => {
        vi.spyOn(mockCwaResources, 'getResource').mockImplementationOnce(() => {
          return {
            value: {
              data: {
                reference: 'anything',
              },
            },
          }
        })

        const mockComponentPositions = ['pos1', 'pos2', 'pos3']
        const mockGroupElement = {
          data: {
            componentPositions: mockComponentPositions,
          },
        }

        vi.spyOn(mockCwaResources, 'getComponentGroupByReference').mockImplementationOnce(() => {
          return mockGroupElement
        })
        useComponentGroupPositions.mockReturnValueOnce({ componentPositions: computed(() => mockComponentPositions), groupIsReordering: computed(() => false) })
        const wrapper = createWrapper()

        expect(wrapper.vm.componentPositions).toEqual(mockComponentPositions)
      })
    })

    describe('signedInAndResourceExists', () => {
      test.each([
        {
          expected: false,
          component: {
            data: undefined,
          },
          signedIn: true,
          isEditing: true,
        },
        {
          expected: false,
          component: undefined,
          signedIn: true,
          isEditing: true,
        },
        {
          expected: false,
          component: {
            data: {},
          },
          signedIn: false,
          isEditing: true,
        },
        {
          expected: false,
          component: {
            data: {},
          },
          signedIn: true,
          isEditing: false,
        },
        {
          expected: true,
          component: {
            data: {},
          },
          signedIn: true,
          isEditing: true,
        },
      ])('should return $expected IF user is signed in is $signedIn AND resource is $component', ({ expected, signedIn, component, isEditing }) => {
        vi.spyOn(mockCwaResources, 'getResource').mockImplementationOnce(() => {
          return {
            value: {
              data: {
                reference: 'anything',
              },
            },
          }
        })
        vi.spyOn(mockCwaResources, 'getComponentGroupByReference').mockImplementationOnce(() => {
          return component
        })

        const wrapper = createWrapper({
          signedIn: vue.ref(signedIn),
          isEditing,
        })

        void wrapper.vm.resource // ensure getComponentGroupByReference mock is always consumed
        expect(wrapper.vm.signedInAndResourceExists).toEqual(expected)
      })
    })
  })

  describe('Start and stop component group sync watcher', () => {
    test('should synchronize group on mount AND unsync on component unmount', () => {
      vi.spyOn(mockCwaResources, 'getComponentGroupByReference').mockImplementationOnce(() => {
        return 'COMPY-PONENET'
      })
      vi.spyOn(mockCwaResources, 'getResource').mockImplementationOnce(() => {
        return {
          value: {
            data: {
              reference: mockResourceReference,
            },
          },
        }
      })

      const watchSpy = vi.fn()
      const unwatchSpy = vi.fn()

      ComponentGroupUtilSynchronizer.mockImplementationOnce(function () {
        return { createSyncWatcher: watchSpy, stopSyncWatcher: unwatchSpy }
      })

      const wrapper = createWrapper()
      expect(watchSpy.mock.calls[0][0].resource.value).toEqual(wrapper.vm.resource)
      expect(watchSpy.mock.calls[0][0].location).toEqual(wrapper.props().location)
      expect(watchSpy.mock.calls[0][0].fullReference.value).toEqual(wrapper.vm.fullReference)
      expect(watchSpy.mock.calls[0][0].allowedComponents).toEqual(wrapper.props().allowedComponents)

      wrapper.unmount()

      expect(unwatchSpy).toHaveBeenCalled()
    })
  })

  describe('allowedComponents passed to the synchronizer', () => {
    afterEach(() => {
      vi.mocked(ComponentGroupUtilSynchronizer).mockReset().mockImplementation(function () {
        return { createSyncWatcher: vi.fn() } as any
      })
    })

    function mockSynchronizer() {
      const createSyncWatcher = vi.fn()
      ComponentGroupUtilSynchronizer.mockImplementationOnce(function () {
        return { createSyncWatcher, stopSyncWatcher: vi.fn() }
      })
      return createSyncWatcher
    }

    test('passes undefined WHEN the prop is omitted, so a fixture-set list is left alone', () => {
      const createSyncWatcher = mockSynchronizer()

      createWrapper({ allowedComponents: undefined })

      expect(createSyncWatcher).toHaveBeenCalledTimes(1)
      expect(createSyncWatcher.mock.calls[0][0]).toHaveProperty('allowedComponents', undefined)
    })

    test('passes null WHEN the prop is explicitly null', () => {
      const createSyncWatcher = mockSynchronizer()

      createWrapper({ allowedComponents: null })

      expect(createSyncWatcher).toHaveBeenCalledTimes(1)
      expect(createSyncWatcher.mock.calls[0][0].allowedComponents).toBeNull()
    })

    test.each([
      [1, 1],
      [null, null],
    ])('passes maxComponents %s to the synchronizer (#398)', (prop, expected) => {
      const createSyncWatcher = mockSynchronizer()

      createWrapper({ maxComponents: prop })

      expect(createSyncWatcher.mock.calls[0][0]).toHaveProperty('maxComponents', expected)
    })

    test('passes maxComponents undefined WHEN the prop is omitted (#398)', () => {
      const createSyncWatcher = mockSynchronizer()

      createWrapper()

      expect(createSyncWatcher.mock.calls[0][0]).toHaveProperty('maxComponents', undefined)
    })
  })

  describe('optional location', () => {
    function mockSynchronizer() {
      const createSyncWatcher = vi.fn()
      ComponentGroupUtilSynchronizer.mockImplementationOnce(function () {
        return { createSyncWatcher, stopSyncWatcher: vi.fn() }
      })
      return createSyncWatcher
    }

    test('should render nothing IF no location is provided', () => {
      const wrapper = createWrapper({ location: undefined })

      expect(wrapper.html()).toEqual('<!--v-if-->')
    })

    test('should render nothing - not a loader - IF no location is provided while resources are loading', () => {
      const wrapper = createWrapper({ location: undefined, isLoading: true })

      expect(wrapper.html()).toEqual('<!--v-if-->')
    })

    test('should NOT start the synchronizer IF no location is provided', () => {
      const createSyncWatcher = mockSynchronizer()

      createWrapper({ location: undefined })

      expect(createSyncWatcher).not.toHaveBeenCalled()
    })

    test('should start the synchronizer once a location becomes available', async () => {
      const createSyncWatcher = mockSynchronizer()

      const wrapper = createWrapper({ location: undefined })
      expect(createSyncWatcher).not.toHaveBeenCalled()

      await wrapper.setProps({ location: mockLocation })

      expect(createSyncWatcher).toHaveBeenCalledTimes(1)
      expect(createSyncWatcher.mock.calls[0][0].location).toEqual(mockLocation)
    })

    test('should STILL warn IF a location is provided but does not resolve to a resource', () => {
      const wrapper = createWrapper()

      expect(wrapper.html()).toContain('The location provided `mockLocation` is not a current resource')
    })
  })

  describe('location resolves to the published iri', () => {
    const publishedIri = '/component/heroes/published'
    const draftIri = '/component/heroes/draft'
    const groupIri = '/_/component_groups/group'
    const positions = ['/_/component_positions/one', '/_/component_positions/two']

    function mockSynchronizer() {
      const createSyncWatcher = vi.fn()
      ComponentGroupUtilSynchronizer.mockImplementationOnce(function () {
        return { createSyncWatcher, stopSyncWatcher: vi.fn() }
      })
      return createSyncWatcher
    }

    function mockLocationResources(resolvableIris: string[]) {
      mockCwaResources.getResource.mockImplementation((iri: string) => computed(() => (resolvableIris.includes(iri) ? { data: { '@id': iri } } : undefined)))
    }

    function mockGroupAt(groupReference: string) {
      mockCwaResources.getComponentGroupByReference.mockImplementation((reference: string) => (reference === groupReference ? { data: { '@id': groupIri } } : undefined))
      vi.mocked(useComponentGroupPositions).mockImplementation(iri => ({
        componentPositions: computed(() => (iri.value === groupIri ? positions : undefined)),
        groupIsReordering: computed(() => false),
      }) as any)
    }

    test('motivating case: finds nested group children when a component with a draft passes its draft iri', () => {
      mockPublishedIris[draftIri] = publishedIri
      mockLocationResources([publishedIri, draftIri])
      mockGroupAt(`${mockReference}_${publishedIri}`)

      const wrapper = createWrapper({ location: draftIri })

      expect(mockCwaResources.getComponentGroupByReference).toHaveBeenCalledWith(`${mockReference}_${publishedIri}`)
      expect(wrapper.findAllComponents({ name: 'ResourceLoader' }).map(loader => loader.props().iri)).toEqual(positions)
    })

    test('keeps the same group when a draft is created mid-session', async () => {
      const createSyncWatcher = mockSynchronizer()
      mockLocationResources([publishedIri, draftIri])
      mockGroupAt(`${mockReference}_${publishedIri}`)

      const wrapper = createWrapper({ location: publishedIri })
      expect(wrapper.findAllComponents({ name: 'ResourceLoader' })).toHaveLength(positions.length)

      mockPublishedIris[draftIri] = publishedIri
      await wrapper.setProps({ location: draftIri })

      expect(wrapper.vm.fullReference).toEqual(`${mockReference}_${publishedIri}`)
      expect(wrapper.findAllComponents({ name: 'ResourceLoader' }).map(loader => loader.props().iri)).toEqual(positions)
      expect(createSyncWatcher).toHaveBeenCalledTimes(1)
    })

    test('starts the synchronizer with the published iri when given a draft', () => {
      const createSyncWatcher = mockSynchronizer()
      mockPublishedIris[draftIri] = publishedIri

      createWrapper({ location: draftIri })

      expect(createSyncWatcher).toHaveBeenCalledTimes(1)
      expect(createSyncWatcher.mock.calls[0][0].location).toEqual(publishedIri)
      expect(createSyncWatcher.mock.calls[0][0].fullReference.value).toEqual(`${mockReference}_${publishedIri}`)
    })

    test('looks up the location resource by its published iri', () => {
      mockPublishedIris[draftIri] = publishedIri
      mockLocationResources([publishedIri])

      const wrapper = createWrapper({ location: draftIri })

      expect(wrapper.html()).not.toContain('is not a current resource')
    })

    test('shows the resolved iri in the alert when the published version is not in the store', () => {
      mockPublishedIris[draftIri] = publishedIri
      mockLocationResources([draftIri])

      const wrapper = createWrapper({ location: draftIri })

      expect(wrapper.html()).toContain(`The location provided \`${publishedIri}\` is not a current resource`)
    })

    test('passes the published iri to isComponentGroupDisabled', () => {
      mockPublishedIris[draftIri] = publishedIri
      mockLocationResources([publishedIri, draftIri])
      mockCwaResources.getComponentGroupByReference.mockImplementation(() => ({ data: { '@id': groupIri } }))

      createWrapper({ location: draftIri, signedIn: true })

      expect(mockIsComponentGroupDisabled).toHaveBeenCalledWith(groupIri, publishedIri)
    })

    test('guard: a published iri resolves to itself', () => {
      const createSyncWatcher = mockSynchronizer()

      const wrapper = createWrapper({ location: publishedIri })

      expect(wrapper.vm.fullReference).toEqual(`${mockReference}_${publishedIri}`)
      expect(mockCwaResources.getResource).toHaveBeenCalledWith(publishedIri)
      expect(createSyncWatcher.mock.calls[0][0].location).toEqual(publishedIri)
    })

    test.each(['/_/pages/page', '/_/layouts/layout'])('guard: a %s location is unchanged', (location) => {
      const createSyncWatcher = mockSynchronizer()

      const wrapper = createWrapper({ location })

      expect(wrapper.vm.fullReference).toEqual(`${mockReference}_${location}`)
      expect(mockCwaResources.getResource).toHaveBeenCalledWith(location)
      expect(createSyncWatcher.mock.calls[0][0].location).toEqual(location)
      expect(wrapper.html()).toContain(`The location provided \`${location}\` is not a current resource`)
    })

    test('guard: a never-published draft falls back to its own iri', () => {
      const createSyncWatcher = mockSynchronizer()
      mockPublishedIris[draftIri] = undefined

      const wrapper = createWrapper({ location: draftIri })

      expect(wrapper.vm.fullReference).toEqual(`${mockReference}_${draftIri}`)
      expect(mockCwaResources.getResource).toHaveBeenCalledWith(draftIri)
      expect(createSyncWatcher.mock.calls[0][0].location).toEqual(draftIri)
    })
  })

  describe('props', () => {
    test('should pass correct uiComponent objects per each ResourceLoader component', () => {
      vi.spyOn(mockCwaResources, 'getResource').mockImplementationOnce(() => {
        return {
          value: {
            data: {
              reference: 'anything',
            },
          },
        }
      })

      const mockComponentPositions = ['pos1', 'pos2', 'pos3']
      const mockGroupElement = {
        data: {
          componentPositions: mockComponentPositions,
        },
      }
      vi.spyOn(mockCwaResources, 'getComponentGroupByReference').mockImplementationOnce(() => {
        return mockGroupElement
      })
      useComponentGroupPositions.mockReturnValueOnce({ componentPositions: computed(() => mockComponentPositions), groupIsReordering: computed(() => false) })
      const wrapper = createWrapper()

      const resourceLoaders = wrapper.findAllComponents({ name: 'ResourceLoader' })

      expect(resourceLoaders.length).toEqual(mockComponentPositions.length)

      resourceLoaders.forEach((resourceLoader, index) => {
        const { iri, uiComponent } = resourceLoader.props()

        expect(iri).toEqual(mockComponentPositions[index])
        expect(uiComponent).toEqual(ComponentPosition)
      })
    })
  })

  describe('Initialise manager when resource is available', () => {
    test('hideComponentSearch reaches the manager and is never synced to the API (#535)', () => {
      const manageable = vi.spyOn(cwaResourceManageableComposables, 'useCwaResourceManageable')
      createWrapper({ hideComponentSearch: true })

      expect(manageable.mock.lastCall![1]!.value).toEqual({ hideComponentSearch: true })
      const synced = vi.mocked(ComponentGroupUtilSynchronizer).mock.results[0]!.value.createSyncWatcher
      expect(synced).toHaveBeenCalledOnce()
      expect(synced.mock.lastCall[0]).not.toHaveProperty('hideComponentSearch')
    })

    // todo: intermittent issues with this test failing and I think is also causing hanging process sometimes
    test.todo('Watcher is called with correct options', () => {
      const resourceWatchHandler = vi.fn()
      const resolvedResource = {
        data: undefined,
        apiState: {},
      }
      vi.spyOn(cwaResourceManageableComposables, 'useCwaResourceManageable').mockImplementation(() => {
        return {
          resourceWatchHandler,
        }
      })
      vi.spyOn(mockCwaResources, 'getResource').mockImplementationOnce(() => {
        return {
          value: {
            data: {
              reference: 'anything',
            },
          },
        }
      })
      vi.spyOn(mockCwaResources, 'getComponentGroupByReference').mockImplementationOnce(() => {
        return resolvedResource
      })
      const wrapper = createWrapper()

      const watchCall = vue.watch.mock.lastCall
      expect(watchCall[0][0].value).toEqual(wrapper.vm.componentPositions)
      expect(watchCall[0][1].value).toEqual(wrapper.vm.signedInAndResourceExists)
      expect(watchCall[0][2].value).toEqual(wrapper.vm.resource)
      expect(watchCall[1]).toEqual(wrapper.vm.managerWatchCallback)
      expect(watchCall[2]).toEqual({
        immediate: true,
        flush: 'post',
      })
    })
  })

  describe('edit placeholder (#461)', () => {
    const emptyGroup = () => {
      vi.spyOn(mockCwaResources, 'getResource').mockImplementationOnce(() => ({ value: { data: { reference: 'anything' } } }))
      vi.spyOn(mockCwaResources, 'getComponentGroupByReference').mockImplementationOnce(() => ({ data: { '@id': '/_/component_groups/g' } }))
    }

    function plusIn(placeholder: ReturnType<ReturnType<typeof createWrapper>['find']>) {
      const [plus] = (placeholder.element as any).__vueParentComponent.slots.default({ describedBy: 'explanation' })
      return plus.props
    }

    test('in edit mode an empty group shows the kit placeholder holding a + named for adding to the group, described by the explanation, and nothing out of edit mode (#663)', () => {
      emptyGroup()
      const wrapper = createWrapper({ signedIn: true })

      const placeholder = wrapper.find('[label="Empty group"]')
      expect(placeholder.exists()).toBe(true)
      expect(placeholder.attributes('info')).toBe('Visitors see nothing here until a component is added.')
      const plus = plusIn(placeholder)
      expect(plus['screen-reader-action']).toBe('Add a component to this group')
      expect(plus['aria-describedby']).toBe('explanation')
      expect(plus.iri).toBe('/_/component_groups/g')
      expect(plus.disabled).toBe(false)

      emptyGroup()
      expect(createWrapper({ signedIn: true, isEditing: false }).find('[label="Empty group"]').exists()).toBe(false)
      emptyGroup()
      expect(createWrapper({ signedIn: false, isEditing: false }).find('[label="Empty group"]').exists()).toBe(false)
    })

    test('a group that cannot be edited here, a template\'s on a data page, has a disabled + whose tooltip says why (#663)', () => {
      emptyGroup()
      mockIsComponentGroupDisabled.mockReturnValueOnce(true)
      const wrapper = createWrapper({ signedIn: true })

      const placeholder = wrapper.find('[label="Empty group"]')
      expect(placeholder.attributes('info')).toBe('This group is part of the page template. Add components to it on the template.')
      const plus = plusIn(placeholder)
      expect(plus['screen-reader-action']).toBe('Add a component to this group')
      expect(plus.disabled).toBe(true)
    })

    test('a group for a component still being added shows the kit placeholder saying so, with a disabled +, only in edit mode', () => {
      const wrapper = createWrapper({ location: NEW_RESOURCE_IRI })

      const placeholder = wrapper.find('[label="Empty group"][info="Add the component to populate this component group."]')
      expect(placeholder.exists()).toBe(true)
      const plus = plusIn(placeholder)
      expect(plus['screen-reader-action']).toBe('Add a component to this group')
      expect(plus['aria-describedby']).toBe('explanation')
      expect(plus.disabled).toBe(true)
      expect(createWrapper({ location: NEW_RESOURCE_IRI, isEditing: false }).find('[label="Empty group"]').exists()).toBe(false)
    })
  })

  describe('snapshots', () => {
    test('should match snapshot IF loader is shown', () => {
      const wrapper = createWrapper({
        isLoading: true,
      })

      expect(wrapper.element).toMatchSnapshot()
    })

    test('should match snapshot IF resource is not found', () => {
      const wrapper = createWrapper()

      expect(wrapper.element).toMatchSnapshot()
    })

    test('should match snapshot IF there are component positions defined', () => {
      vi.spyOn(mockCwaResources, 'getResource').mockImplementationOnce(() => {
        return {
          value: {
            data: {
              reference: 'anything',
            },
          },
        }
      })

      const mockComponentPositions = ['pos1', 'pos2', 'pos3']
      const mockGroupElement = {
        data: {
          componentPositions: mockComponentPositions,
        },
      }
      vi.spyOn(mockCwaResources, 'getComponentGroupByReference').mockImplementationOnce(() => {
        return mockGroupElement
      })
      useComponentGroupPositions.mockReturnValueOnce({ componentPositions: computed(() => mockComponentPositions), groupIsReordering: computed(() => false) })
      const wrapper = createWrapper()

      expect(wrapper.element).toMatchSnapshot()
    })

    test('should match snapshot IF there are no component positions defined', () => {
      const wrapper = createWrapper()

      expect(wrapper.element).toMatchSnapshot()
    })

    test('should match snapshot IF user is logged in but there are no positions', () => {
      vi.spyOn(mockCwaResources, 'getResource').mockImplementationOnce(() => {
        return {
          value: {
            data: {
              reference: 'anything',
            },
          },
        }
      })
      vi.spyOn(mockCwaResources, 'getComponentGroupByReference').mockImplementationOnce(() => {
        return {
          data: {},
        }
      })

      const wrapper = createWrapper({
        signedIn: true,
      })

      expect(wrapper.element).toMatchSnapshot()
    })
  })
})
