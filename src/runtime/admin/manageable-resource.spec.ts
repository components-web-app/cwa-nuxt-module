// @vitest-environment happy-dom

import { describe, test, vi, expect, afterEach, beforeAll } from 'vitest'
import { computed, nextTick, ref, toRaw } from 'vue'
import type { Mock } from '@vitest/spy'
import * as vue from 'vue'
import Cwa from '../cwa'
import ManageableResource from './manageable-resource'
import * as ManagerTabsResolver from './manager-tabs-resolver'
import { flushPromises } from '@vue/test-utils'
import { instancesOf } from './editing/manageable-instances'
import { getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import { mockedInstance } from '../../../test/utils/mocked-instance'

const Node = {
  ELEMENT_NODE: 1,
  ATTRIBUTE_NODE: 2,
  TEXT_NODE: 3,
  CDATA_SECTION_NODE: 4,
  ENTITY_REFERENCE_NODE: 5,
  ENTITY_NODE: 6,
  PROCESSING_INSTRUCTION_NODE: 7,
  COMMENT_NODE: 8,
  DOCUMENT_NODE: 9,
  DOCUMENT_TYPE_NODE: 10,
  DOCUMENT_FRAGMENT_NODE: 11,
  NOTATION_NODE: 12,
  DOCUMENT_POSITION_DISCONNECTED: 0x01,
  DOCUMENT_POSITION_PRECEDING: 0x02,
  DOCUMENT_POSITION_FOLLOWING: 0x04,
  DOCUMENT_POSITION_CONTAINS: 0x08,
  DOCUMENT_POSITION_CONTAINED_BY: 0x10,
  DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: 0x20,
}
vi.stubGlobal('Node', Node)

const cwaConfig = vi.hoisted(() => ({ resourcesConfig: {} as Record<string, any> }))
vi.mock('#build/cwa-config', () => cwaConfig)

vi.mock('#cwa/resources/resource-utils', () => {
  return {
    getResourceTypeFromIri: vi.fn(() => 'resourceTypeResolved'),
    CwaResourceTypes: {
      COMPONENT: 'COMPONENT',
      COMPONENT_POSITION: 'COMPONENT_POSITION',
    },
  }
})

vi.mock('#cwa/storage/stores/resources/state', () => {
  return {
    NEW_RESOURCE_IRI: '__new__',
    isNewResource: (iri: string) => iri === '__new__',
  }
})

vi.mock('../cwa', async () => {
  const { CwaServices } = await import('#cwa/cwa-services')
  const { fakeAdmin } = await import('../../../test/utils/fake-admin')
  return {
    default: vi.fn(function () {
      const { admin, events } = fakeAdmin()
      return {
        services: new CwaServices(),
        events,
        admin: {
          ...admin,
          resourceStackManager: {
            addToStack: vi.fn(),
            selectFromModule: vi.fn((dispatchClick: () => void) => dispatchClick()),
            currentStackItem: ref({ iri: '/something' }),
          },
        },
        resources: {
          findAllPublishableIris: vi.fn(iri => ([iri])),
          getResource: vi.fn(() => undefined),
          getChildIris: vi.fn(() => []),
          positionComponentIri: vi.fn(() => computed(() => undefined)),
        },
        resourcesManager: {
          addResourceEvent: ref(),
        },
        resourcesConfig: {},
      }
    }),
  }
})

vi.mock('./manager-tabs-resolver', () => {
  return {
    default: vi.fn(function () {
      return {
        resolve: vi.fn(),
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

vi.mock('consola', () => ({
  consola: {
    error: vi.fn(),
  },
}))

interface DummyDom {
  nodeValue?: string
  nodeType: 1 | 2 | 3
  nextSibling?: DummyDom
  addEventListener?: Mock
}

function createDomElement(nodeType: 1 | 2 | 3, nodeValue?: string): DummyDom {
  return {
    nodeValue,
    nodeType,
    nextSibling: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
}

function createManageableResource($el?: DummyDom) {
  const component = {
    $el: $el || createDomElement(1),
  }
  const $cwa = mockedInstance(Cwa)
  return {
    instance: new ManageableResource(component, $cwa, ref({})),
    $cwa,
  }
}

function instanceElements($cwa: Cwa, iri: string) {
  return {
    get value() {
      return instancesOf($cwa, iri)
    },
  }
}

describe('ManageableResource Class', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  test('ManagerTabsResolver is initialised with correct parameters', () => {
    createManageableResource()
    expect(ManagerTabsResolver.default).toHaveBeenCalled()
  })

  test('componentMountedListener is bound to `this`', () => {
    const { instance } = createManageableResource()
    // eslint-disable-next-line no-prototype-builtins
    expect(instance.componentMountedListener.hasOwnProperty('prototype')).toEqual(false)
    // eslint-disable-next-line no-prototype-builtins
    expect(instance.clickListener.hasOwnProperty('prototype')).toEqual(false)
  })

  describe('init function', () => {
    test('init functions are carried out', () => {
      const { instance } = createManageableResource()
      const watchSpy = vi.spyOn(vue, 'watch').mockImplementationOnce(() => 'unwatchFn')
      vi.spyOn(instance, 'clear').mockImplementationOnce(() => {})
      vi.spyOn(instance, '_initNewIri').mockImplementationOnce(() => {})
      const newIri = ref('/new')

      instance.init(newIri)

      expect(instance.clear).toHaveBeenCalledWith(false)
      expect(instance.currentIri).toEqual(newIri)
      expect(instance.unwatchCurrentIri).toEqual('unwatchFn')
      expect(watchSpy.mock.calls[0][0]).toEqual(instance.currentIri)
      expect(Object.create(instance._initNewIri.prototype) instanceof watchSpy.mock.calls[0][1]).toBe(true)
      expect(watchSpy.mock.calls[0][2]).toEqual({
        immediate: true,
        flush: 'post',
      })
    })

    test('hears only components mounting that manage nothing themselves, and the admin selecting a resource, until it is cleared', () => {
      const { instance, $cwa } = createManageableResource()
      vi.spyOn(vue, 'watch').mockImplementationOnce(() => vi.fn())
      vi.spyOn(instance, '_initNewIri').mockImplementationOnce(() => {})
      const mounted = vi.spyOn(instance, 'componentMountedListener').mockImplementation(() => {})
      const selected = vi.spyOn(instance, 'selectResourceListener').mockImplementation(() => {})
      instance.init(ref('/new'))
      instance.isIriInit = true

      $cwa.events.tell('cwa:admin:component:mounted', { iri: '/a', manageable: true })
      $cwa.events.tell('cwa:admin:component:mounted', { iri: '/b', manageable: false })
      $cwa.admin.selectResource('/c')
      instance.clear()
      $cwa.events.tell('cwa:admin:component:mounted', { iri: '/d', manageable: false })
      $cwa.admin.selectResource('/e')

      expect(mounted.mock.calls).toEqual([['/b']])
      expect(selected.mock.calls).toEqual([['/c']])
    })
  })

  describe('initNewIri function', () => {
    test.each([
      {
        currentIri: '/abc',
        clearCallCount: 1,
      },
      {
        currentIri: undefined,
        clearCallCount: 1,
      },
    ])('If currentIri is `$currentIri` then the "clear" function is called `$clearCallCount` times and currentIri is set', ({ currentIri, clearCallCount }) => {
      const { instance } = createManageableResource()
      instance.currentIri = ref(currentIri)
      const localStackItem = { iri: '/something', localSomething: 'abc' }
      vi.spyOn(instance, 'getCurrentStackItem').mockImplementationOnce(() => localStackItem)
      vi.spyOn(instance, 'addClickEventListeners').mockImplementationOnce(() => {})
      vi.spyOn(instance, 'clear').mockImplementationOnce(() => {})
      const listener = vi.fn()
      vi.spyOn(instance, 'componentMountedListener', 'get').mockImplementationOnce(() => listener)

      instance.initNewIri('/something')

      expect(instance.clear).toHaveBeenCalledTimes(clearCallCount)
      expect(instance.clear).toHaveBeenCalledWith(true)

      expect(instance.addClickEventListeners).toHaveBeenCalledTimes(currentIri === undefined ? 0 : 1)
    })
  })

  describe('clear function', () => {
    test('If there is isIriInit is false clear functions will be skipped', () => {
      const { instance } = createManageableResource()
      vi.spyOn(instance, 'removeClickEventListeners').mockImplementationOnce(() => {})
      const domElements = [createDomElement(1)]
      instance.domElements = domElements
      instance.isIriInit = false
      const stopListening = vi.fn()
      instance.stopListening = stopListening
      instance.clear()

      expect(stopListening).not.toHaveBeenCalled()
      expect(instance.removeClickEventListeners).not.toHaveBeenCalled()
      expect(instance.domElements).toEqual(domElements)
    })
    test.each([
      { soft: false },
      { soft: true },
    ])('clear functions are carried out', ({ soft }) => {
      const { instance } = createManageableResource()
      vi.spyOn(instance, 'removeClickEventListeners').mockImplementationOnce(() => {})

      const unwatchCurrentIri = vi.fn()
      const stopListening = vi.fn()
      instance.stopListening = stopListening
      instance.isIriInit = true
      instance.currentIri = ref('/abc')
      instance.domElements = [createDomElement(1)]
      instance.unwatchCurrentIri = unwatchCurrentIri

      instance.clear(soft)

      expect(instance.removeClickEventListeners).toHaveBeenCalled()
      expect(instance.domElements.value).toEqual([])

      if (soft) {
        expect(instance.currentIri.value).toEqual('/abc')
        expect(unwatchCurrentIri).not.toHaveBeenCalled()
        expect(instance.unwatchCurrentIri).toBe(unwatchCurrentIri)
      }
      else {
        expect(stopListening).toHaveBeenCalled()
        expect(instance.stopListening).toBeUndefined()
        expect(instance.currentIri).toBeUndefined()
        expect(unwatchCurrentIri).toHaveBeenCalled()
        expect(instance.unwatchCurrentIri).toBeUndefined()
      }
    })
  })

  describe('componentMountedListener function', () => {
    test.each([
      { iri: '/child', childIris: ['/child', '/another-child'], callCount: 1 },
      { iri: '/no-exist', childIris: ['/eeeerie'], callCount: 0 },
    ])('If iri passed is $iri with childIris as $childIris then functions should be called $callCount times', async ({ iri, childIris, callCount }) => {
      const { instance } = createManageableResource()
      instance.currentIri = ref('/abc')
      instance.isIriInit = true
      vi.spyOn(instance, 'removeClickEventListeners').mockImplementation(() => {})
      vi.spyOn(instance, 'addClickEventListeners').mockImplementation(() => {})
      vi.spyOn(instance, 'childIris', 'get').mockReturnValue(computed(() => childIris))
      instance.componentMountedListener(iri)
      await nextTick()
      expect(instance.removeClickEventListeners).toHaveBeenCalledTimes(callCount)
      expect(instance.addClickEventListeners).toHaveBeenCalledTimes(callCount)
      if (callCount) {
        expect(instance.addClickEventListeners.mock.invocationCallOrder[0]).toBeGreaterThan(instance.removeClickEventListeners.mock.invocationCallOrder[0])
      }
    })
  })

  describe('componentMountedListener for a dynamic position (#443)', () => {
    test('a dynamic position whose manifest component mounts while the store still holds the previous page\'s component registers that component\'s element', async () => {
      const position = '/_/component_positions/body'
      const slotA = '/component/html_contents/article-a'
      const articleB = '/component/html_contents/article-b'
      const { instance, $cwa } = createManageableResource()
      ;(getResourceTypeFromIri as ReturnType<typeof vi.fn>).mockImplementation((iri: string) => (iri === position ? 'COMPONENT_POSITION' : 'resourceTypeResolved'))
      ;($cwa.resources as any).getChildIris.mockReturnValue([slotA])
      ;($cwa.resources as any).positionComponentIri.mockImplementation((iri: string, depth?: number) => computed(() => (iri === position && depth === 0 ? articleB : undefined)))
      instance.currentIri = ref(position)
      instance.isIriInit = true
      const previousElement = createDomElement(Node.ELEMENT_NODE)
      instance.domElements.value = [previousElement]
      const newElement = createDomElement(Node.ELEMENT_NODE)
      instance.component.$el = newElement

      instance.componentMountedListener(articleB)
      await nextTick()

      expect(toRaw(instance.domElements.value[0])).toBe(newElement)
      expect(newElement.addEventListener).toHaveBeenCalledWith('click', expect.any(Function), false)
      expect(previousElement.removeEventListener).toHaveBeenCalledWith('click', expect.any(Function))
      expect($cwa.admin.componentMounted).toHaveBeenCalledWith(position)
      expect(($cwa.resources as any).positionComponentIri).toHaveBeenCalledWith(position, 0)
    })
  })

  describe('childIris getter fn', () => {
    test('If there is no currentIri, and empty array is returned', () => {
      const { instance } = createManageableResource()
      expect(instance.childIris.value).toEqual([])
    })
  })

  describe('getAllEls function', () => {
    test('If the component does not have a root element return an empty array', () => {
      const { instance } = createManageableResource()
      instance.component.$el = undefined
      const elementsArray = instance.getAllEls()
      expect(elementsArray).toEqual([])
    })

    test('If the component root element is a nodeType of 1 then return the element in the array (it is a singular div etc. and not a comment/text)', () => {
      const { instance } = createManageableResource()
      const elementsArray = instance.getAllEls()
      expect(elementsArray).toEqual([instance.component.$el])
    })

    test('An array is returned of all siblings that are element nodes', () => {
      const { instance } = createManageableResource()

      const elements = [
        createDomElement(Node.ELEMENT_NODE, 'EL0'),
        createDomElement(Node.ELEMENT_NODE, 'EL1'),
        createDomElement(Node.ELEMENT_NODE, 'EL2'),
        createDomElement(Node.ELEMENT_NODE, 'EL3'),
      ]

      const siblings = [
        createDomElement(Node.ATTRIBUTE_NODE, 'AN ATTR NODE'),
        elements[0],
        createDomElement(Node.COMMENT_NODE, 'cwa-start'),
        createDomElement(Node.TEXT_NODE),
        createDomElement(Node.COMMENT_NODE, 'cwa-start'),
        elements[1],
        createDomElement(Node.COMMENT_NODE, 'ANY COMMENT'),
        createDomElement(Node.COMMENT_NODE, 'cwa-end'),
        createDomElement(Node.ATTRIBUTE_NODE, 'AN ATTR NODE'),
        elements[2],
        createDomElement(Node.COMMENT_NODE, 'cwa-end'),
        elements[3],
      ]

      let previousSibling: DummyDom
      for (const sibling of siblings) {
        if (previousSibling) {
          previousSibling.nextSibling = sibling
        }
        previousSibling = sibling
      }

      instance.component.$el = siblings[0]
      const elementsArray = instance.getAllEls()
      expect(elementsArray).toEqual([
        elements[1],
        elements[2],
      ])
    })
  })

  test('addClickEventListeners function', () => {
    const { instance } = createManageableResource()
    const els = [
      {
        addEventListener: vi.fn(),
      },
      {
        addEventListener: vi.fn(),
      },
    ]
    vi.spyOn(instance, 'getAllEls').mockImplementationOnce(() => {
      return els
    })

    instance.addClickEventListeners()
    expect(instance.domElements.value).toEqual(els)
    expect(els[0].addEventListener).toHaveBeenCalledWith('click', instance.clickListener, false)
    expect(els[1].addEventListener).toHaveBeenCalledWith('click', instance.clickListener, false)
  })

  test('removeClickEventListeners function', () => {
    const { instance } = createManageableResource()
    const els = [
      {
        removeEventListener: vi.fn(),
      },
      {
        removeEventListener: vi.fn(),
      },
    ]
    instance.domElements.value = els

    instance.removeClickEventListeners()
    expect(els[0].removeEventListener).toHaveBeenCalledWith('click', instance.clickListener)
    expect(els[1].removeEventListener).toHaveBeenCalledWith('click', instance.clickListener)
  })

  describe('instance registry', () => {
    beforeAll(async () => {
      const { instance } = createManageableResource()
      instance.currentIri = ref('/component/warm')
      instance._initNewIri('/component/warm')
      await flushPromises()
      instance.clear()
    })

    test('registers its elements when click listeners are added and unregisters on clear', () => {
      const { instance, $cwa } = createManageableResource()
      const instances = instanceElements($cwa, '/component/a')
      instance.currentIri = ref('/component/a')
      instance.isIriInit = true

      instance.addClickEventListeners()
      expect(instances.value).toHaveLength(1)
      expect(instances.value[0]).toBe(instance.elements)

      instance.clear()
      expect(instances.value).toEqual([])
    })

    test('re-registers under the new IRI when its IRI changes', () => {
      const { instance, $cwa } = createManageableResource()
      const oldInstances = instanceElements($cwa, '/component/a')
      const newInstances = instanceElements($cwa, '/component/b')
      const iri = ref('/component/a')
      instance.currentIri = iri
      instance._initNewIri(iri.value)
      expect(oldInstances.value).toHaveLength(1)

      iri.value = '/component/b'
      instance._initNewIri(iri.value)

      expect(oldInstances.value).toEqual([])
      expect(newInstances.value).toHaveLength(1)
      expect(newInstances.value[0]).toBe(instance.elements)
    })

    test('registers as its IRI is set, and a clear unregisters it', () => {
      const { instance, $cwa } = createManageableResource()
      const instances = instanceElements($cwa, '/component/a')
      instance.currentIri = ref('/component/a')
      instance._initNewIri('/component/a')
      expect(instances.value).toHaveLength(1)

      instance.clear()

      expect(instances.value).toEqual([])
    })

    test('stays registered once while its elements are refreshed', () => {
      const { instance, $cwa } = createManageableResource()
      const instances = instanceElements($cwa, '/component/a')
      instance.currentIri = ref('/component/a')
      instance._initNewIri('/component/a')

      instance.mockChildMounted()

      expect(instances.value).toHaveLength(1)
    })
  })

  describe('clickListener', () => {
    test('should do nothing IF current iri is not set', () => {
      const { instance, $cwa } = createManageableResource()

      instance.currentIri = null

      instance.clickListener({})

      expect($cwa.admin.resourceStackManager.addToStack).not.toHaveBeenCalled()
    })

    test('should add to stack with correct object', () => {
      const resourceConfig = { managerTabs: ['abc'], ui: 'ui' }
      const resource = { iri: '/abc' }

      const { instance, $cwa } = createManageableResource()
      const mockEvent = { target: 'mock' }
      const mockName = 'some name'
      const childIris = ['/child']

      vi.spyOn(instance, 'displayName', 'get').mockImplementationOnce(() => mockName)
      vi.spyOn(instance, 'resourceConfig', 'get').mockImplementation(() => (resourceConfig))
      vi.spyOn(instance, 'currentResource', 'get').mockImplementation(() => (resource))
      vi.spyOn(instance, 'childIris', 'get').mockImplementationOnce(() => (childIris))

      vi.spyOn(ManagerTabsResolver.default.mock.results[0].value, 'resolve').mockImplementationOnce(() => (['abc']))

      instance.currentIri = ref('/mock')

      instance.clickListener(mockEvent)

      expect(ManagerTabsResolver.default.mock.results[0].value.resolve).toHaveBeenCalledWith({ resourceType: 'resourceTypeResolved', resourceConfig, resource })

      expect($cwa.admin.resourceStackManager.addToStack).toHaveBeenCalledWith({
        iri: instance.currentIri.value,
        domElements: instance.domElements,
        clickTarget: mockEvent.target,
        displayName: mockName,
        managerTabs: ['abc'],
        ui: 'ui',
        childIris,
      }, false, instance.ops)
    })

    test('domElements is the live ref so ComponentFocus updates when DOM changes after selection', () => {
      const { instance, $cwa } = createManageableResource()

      vi.spyOn(instance, 'displayName', 'get').mockReturnValue('name')
      vi.spyOn(instance, 'resourceConfig', 'get').mockReturnValue(null)
      vi.spyOn(instance, 'currentResource', 'get').mockReturnValue({ iri: '/mock' })
      vi.spyOn(instance, 'childIris', 'get').mockReturnValue(computed(() => []))
      vi.spyOn(ManagerTabsResolver.default.mock.results[0].value, 'resolve').mockReturnValue([])

      const el1 = { nodeType: 1, id: 'el1' }
      instance.domElements.value = [el1]

      instance.currentIri = ref('/mock')
      instance.clickListener({ target: 'mock' })

      const [[passedStackItem]] = $cwa.admin.resourceStackManager.addToStack.mock.calls

      expect(passedStackItem.domElements).toBe(instance.domElements)

      const el2 = { nodeType: 1, id: 'el2' }
      instance.domElements.value = [el2]
      expect(passedStackItem.domElements.value).toEqual([el2])
    })

    test('should resolve resourceType as COMPONENT when iri is NEW_RESOURCE_IRI', () => {
      ;(getResourceTypeFromIri as ReturnType<typeof vi.fn>).mockReturnValueOnce(undefined)

      const resourceConfig = { managerTabs: [], ui: [] }
      const resource = { iri: '__new__' }
      const { instance } = createManageableResource()
      const mockEvent = { target: 'mock' }

      vi.spyOn(instance, 'displayName', 'get').mockImplementationOnce(() => 'name')
      vi.spyOn(instance, 'resourceConfig', 'get').mockImplementation(() => resourceConfig)
      vi.spyOn(instance, 'currentResource', 'get').mockImplementation(() => resource)
      vi.spyOn(instance, 'childIris', 'get').mockImplementationOnce(() => [])
      vi.spyOn(ManagerTabsResolver.default.mock.results[0].value, 'resolve').mockImplementationOnce(() => [])

      instance.currentIri = ref('__new__')
      instance.clickListener(mockEvent)

      expect(ManagerTabsResolver.default.mock.results[0].value.resolve).toHaveBeenCalledWith(
        expect.objectContaining({ resourceType: 'COMPONENT' }),
      )
    })
  })

  describe('elements getter', () => {
    test('returns the live domElements ref', () => {
      const { instance } = createManageableResource()
      expect(instance.elements).toBe(instance.domElements)
      const els = [createDomElement(1)]
      instance.domElements.value = els
      expect(instance.elements.value).toEqual(els)
    })
  })

  describe('componentMountedListener early returns', () => {
    test('does nothing when there is no currentIri', () => {
      const { instance } = createManageableResource()
      instance.currentIri = ref(undefined)
      const childIrisSpy = vi.spyOn(instance, 'childIris', 'get')
      instance.componentMountedListener('/something')
      expect(childIrisSpy).not.toHaveBeenCalled()
    })

    test('does nothing when the mounted iri equals the currentIri', () => {
      const { instance } = createManageableResource()
      instance.currentIri = ref('/abc')
      const childIrisSpy = vi.spyOn(instance, 'childIris', 'get')
      instance.componentMountedListener('/abc')
      expect(childIrisSpy).not.toHaveBeenCalled()
    })

    test('returns early when a child re-init is already pending', () => {
      const { instance } = createManageableResource()
      instance.currentIri = ref('/abc')
      instance.isIriInit = true
      instance.pendingChildMountedReInit = true
      const childIrisSpy = vi.spyOn(instance, 'childIris', 'get')
      instance.componentMountedListener('/child')
      expect(childIrisSpy).not.toHaveBeenCalled()
    })
  })

  describe('componentMountedListener placeholder handling', () => {
    test('expands placeholder iri to publishable iris and treats it as a child', async () => {
      const { instance, $cwa } = createManageableResource()
      instance.currentIri = ref('/abc')
      instance.isIriInit = true
      ;($cwa.resources as any).findAllPublishableIris.mockImplementation((iri: string) => [iri, '/published'])
      vi.spyOn(instance, 'childIris', 'get').mockReturnValue(computed(() => ['/published']))
      vi.spyOn(instance, 'removeClickEventListeners').mockImplementation(() => {})
      vi.spyOn(instance, 'addClickEventListeners').mockImplementation(() => {})

      instance.componentMountedListener('/child_placeholder')

      expect(($cwa.resources as any).findAllPublishableIris).toHaveBeenCalledWith('/child')
      expect($cwa.admin.componentMounted).toHaveBeenCalledWith('/abc')

      await nextTick()
      expect(instance.removeClickEventListeners).toHaveBeenCalled()
      expect(instance.addClickEventListeners).toHaveBeenCalled()
      expect(instance.pendingChildMountedReInit).toBe(false)
    })

    test('nextTick callback returns early if currentIri cleared before flush', async () => {
      const { instance, $cwa } = createManageableResource()
      instance.currentIri = ref('/abc')
      instance.isIriInit = true
      vi.spyOn(instance, 'childIris', 'get').mockReturnValue(computed(() => ['/child']))
      vi.spyOn(instance, 'removeClickEventListeners').mockImplementation(() => {})
      vi.spyOn(instance, 'addClickEventListeners').mockImplementation(() => {})
      ;($cwa.resources as any).findAllPublishableIris.mockImplementation((iri: string) => [iri])

      instance.componentMountedListener('/child')
      instance.isIriInit = false

      await nextTick()
      expect(instance.removeClickEventListeners).not.toHaveBeenCalled()
      expect(instance.addClickEventListeners).not.toHaveBeenCalled()
      expect(instance.pendingChildMountedReInit).toBe(false)
    })
  })

  describe('mockChildMounted function', () => {
    test('refreshes listeners and tells the admin the component at currentIri mounted', () => {
      const { instance, $cwa } = createManageableResource()
      instance.currentIri = ref('/abc')
      vi.spyOn(instance, 'removeClickEventListeners').mockImplementation(() => {})
      vi.spyOn(instance, 'addClickEventListeners').mockImplementation(() => {})

      instance.mockChildMounted()

      expect(instance.removeClickEventListeners).toHaveBeenCalled()
      expect(instance.addClickEventListeners).toHaveBeenCalled()
      expect(instance.addClickEventListeners.mock.invocationCallOrder[0])
        .toBeGreaterThan(instance.removeClickEventListeners.mock.invocationCallOrder[0])
      expect($cwa.admin.componentMounted).toHaveBeenCalledWith('/abc')
    })

    test('does not emit when there is no currentIri', () => {
      const { instance, $cwa } = createManageableResource()
      instance.currentIri = ref(undefined)
      vi.spyOn(instance, 'removeClickEventListeners').mockImplementation(() => {})
      vi.spyOn(instance, 'addClickEventListeners').mockImplementation(() => {})

      instance.mockChildMounted()

      expect(instance.removeClickEventListeners).toHaveBeenCalled()
      expect(instance.addClickEventListeners).toHaveBeenCalled()
      expect($cwa.admin.componentMounted).not.toHaveBeenCalled()
    })
  })

  describe('selectResourceListener function', () => {
    test('triggers a click when the selected iri matches currentIri', () => {
      const { instance } = createManageableResource()
      instance.currentIri = ref('/abc')
      const triggerSpy = vi.spyOn(instance, 'triggerClick').mockImplementation(() => Promise.resolve())
      instance.selectResourceListener('/abc')
      expect(triggerSpy).toHaveBeenCalled()
    })

    test('does nothing when the selected iri does not match currentIri', () => {
      const { instance } = createManageableResource()
      instance.currentIri = ref('/abc')
      const triggerSpy = vi.spyOn(instance, 'triggerClick').mockImplementation(() => Promise.resolve())
      instance.selectResourceListener('/other')
      expect(triggerSpy).not.toHaveBeenCalled()
    })
  })

  describe('childIris getter with currentIri set', () => {
    test('returns getChildIris result using the addResourceEvent', () => {
      const { instance, $cwa } = createManageableResource()
      instance.currentIri = ref('/abc')
      const addResourceEvent = { some: 'event' }
      ;($cwa.resourcesManager as any).addResourceEvent.value = addResourceEvent
      ;($cwa.resources as any).getChildIris.mockReturnValue(['/child-1', '/child-2'])

      expect(instance.childIris.value).toEqual(['/child-1', '/child-2'])
      expect(($cwa.resources as any).getChildIris).toHaveBeenCalledWith('/abc', addResourceEvent)
    })

    test('a position and a group also list the component a position renders at their depth, which its stored component may not be', () => {
      const position = '/_/component_positions/shared'
      const rendered = '/component/titles/rendered'
      const { instance, $cwa } = createManageableResource()
      ;(getResourceTypeFromIri as ReturnType<typeof vi.fn>).mockImplementation((iri: string) => (iri === position ? 'COMPONENT_POSITION' : 'resourceTypeResolved'))
      ;($cwa.resources as any).getChildIris.mockImplementation((iri: string) => ({
        '/_/component_groups/group': [position, '/component/titles/stored'],
        [position]: ['/component/titles/stored'],
        [rendered]: ['/_/component_groups/inside-rendered'],
      })[iri] ?? [])
      ;($cwa.resources as any).positionComponentIri.mockImplementation((iri: string, depth: number) => computed(() => (iri === position && depth === 0 ? rendered : undefined)))

      instance.currentIri = ref(position)
      expect(instance.childIris.value).toEqual(['/component/titles/stored', rendered, '/_/component_groups/inside-rendered'])
      instance.currentIri = ref('/_/component_groups/group')
      expect(instance.childIris.value).toEqual([position, '/component/titles/stored', rendered, '/_/component_groups/inside-rendered'])
    })
  })

  describe('triggerClick function', () => {
    test('dispatches a click immediately when dom elements already exist', async () => {
      const { instance, $cwa } = createManageableResource()
      const dispatchEvent = vi.fn()
      instance.domElements.value = [{ nodeType: 1, dispatchEvent }]

      await instance.triggerClick()

      expect($cwa.admin.resourceStackManager.selectFromModule).toHaveBeenCalledTimes(1)
      expect(dispatchEvent).toHaveBeenCalledTimes(1)
      const dispatched = dispatchEvent.mock.calls[0][0]
      expect(dispatched.type).toBe('click')
      expect(dispatched.bubbles).toBe(true)
      expect(dispatched.cancelable, 'Safari follows a link on a click that cannot be cancelled').toBe(true)
      expect(vue.watch).not.toHaveBeenCalled()
    })

    test('dispatches a click once the dom elements appear', async () => {
      const { instance } = createManageableResource()
      instance.domElements.value = []
      const dispatchEvent = vi.fn()
      let watchCallback: ((els: any[]) => void) | undefined
      vi.spyOn(vue, 'watch').mockImplementation((_source: any, cb: any) => {
        watchCallback = cb
        return vi.fn()
      })

      const promise = instance.triggerClick()

      instance.domElements.value = [{ nodeType: 1, dispatchEvent }]
      watchCallback!(instance.domElements.value)

      await promise

      expect(dispatchEvent).toHaveBeenCalledTimes(1)
    })

    test('dispatches a click when the dom elements are emptied before they appear', async () => {
      const { instance } = createManageableResource()
      instance.domElements.value = []
      const dispatchEvent = vi.fn()
      let watchCallback: ((els: any[]) => void) | undefined
      vi.spyOn(vue, 'watch').mockImplementation((_source: any, cb: any) => {
        watchCallback = cb
        return vi.fn()
      })

      const promise = instance.triggerClick()

      watchCallback!([])

      instance.domElements.value = [{ nodeType: 1, dispatchEvent }]
      watchCallback!(instance.domElements.value)

      await promise

      expect(dispatchEvent).toHaveBeenCalledTimes(1)
    })

    test('logs an error when the dom elements never appear', async () => {
      vi.useFakeTimers()
      const { consola } = await import('consola')
      const { instance } = createManageableResource()
      instance.currentIri = ref('/missing')
      instance.domElements.value = []
      vi.spyOn(vue, 'watch').mockImplementation(() => vi.fn())

      let settled = false
      const promise = instance.triggerClick().then(() => {
        settled = true
      })

      vi.advanceTimersByTime(1000)
      await promise

      expect(settled).toBe(true)
      expect((consola.error as any)).toHaveBeenCalledWith(
        'Manageable resource listener called to select component, but no dom elements found.',
        '/missing',
      )
    })
  })

  describe('refreshElements function', () => {
    test('moves the click listeners onto the new root element', () => {
      const { instance } = createManageableResource()
      instance.currentIri = ref('/abc')
      instance.isIriInit = true
      const previousElement = createDomElement(Node.ELEMENT_NODE)
      instance.domElements.value = [previousElement]
      const newElement = createDomElement(Node.ELEMENT_NODE)
      instance.component.$el = newElement

      instance.refreshElements()

      expect(previousElement.removeEventListener).toHaveBeenCalledWith('click', expect.any(Function))
      expect(newElement.addEventListener).toHaveBeenCalledWith('click', expect.any(Function), false)
      expect(instance.domElements.value).toEqual([newElement])
    })

    test('notifies parent resources so they record the new element too', () => {
      const { instance, $cwa } = createManageableResource()
      instance.currentIri = ref('/abc')
      instance.isIriInit = true
      instance.domElements.value = [createDomElement(Node.ELEMENT_NODE)]
      instance.component.$el = createDomElement(Node.ELEMENT_NODE)

      instance.refreshElements()

      expect($cwa.admin.componentMounted).toHaveBeenCalledWith('/abc')
    })

    test('does nothing when the elements are unchanged', () => {
      const { instance, $cwa } = createManageableResource()
      instance.currentIri = ref('/abc')
      instance.isIriInit = true
      instance.domElements.value = [createDomElement(Node.ELEMENT_NODE)]
      const element = instance.domElements.value[0]
      instance.component.$el = element

      instance.refreshElements()

      expect(element.addEventListener).not.toHaveBeenCalled()
      expect($cwa.admin.componentMounted).not.toHaveBeenCalled()
    })

    test('does nothing once the resource has been cleared', () => {
      vi.useFakeTimers()
      const { instance } = createManageableResource()
      instance.currentIri = ref('/abc')
      instance.isIriInit = true
      instance.domElements.value = [createDomElement(Node.ELEMENT_NODE)]
      instance.component.$el = createDomElement(Node.ELEMENT_NODE)

      instance.refreshElements()
      instance.component.$el = createDomElement(Node.ELEMENT_NODE)
      instance.refreshElements()

      instance.clear()
      const elementAfterClear = createDomElement(Node.ELEMENT_NODE)
      instance.component.$el = elementAfterClear

      vi.advanceTimersByTime(100)

      expect(elementAfterClear.addEventListener).not.toHaveBeenCalled()
    })
  })

  describe('getCurrentStackItem error path', () => {
    test('throws when currentResource is not defined', () => {
      const { instance } = createManageableResource()
      vi.spyOn(instance, 'currentResource', 'get').mockReturnValue(undefined)
      instance.currentIri = ref('/abc')
      expect(() => instance.getCurrentStackItem(null)).toThrow(
        'Cannot get a currentStackItem when currentResource or currentIri is not defined',
      )
    })

    test('throws when currentIri is not defined', () => {
      const { instance } = createManageableResource()
      vi.spyOn(instance, 'currentResource', 'get').mockReturnValue({ iri: '/abc' })
      instance.currentIri = ref(undefined)
      expect(() => instance.getCurrentStackItem(null)).toThrow(
        'Cannot get a currentStackItem when currentResource or currentIri is not defined',
      )
    })
  })

  describe('currentResource getter', () => {
    test('returns undefined when currentIri is not set', () => {
      const { instance } = createManageableResource()
      instance.currentIri = ref(undefined)
      expect((instance as any).currentResource).toBeUndefined()
    })

    test('returns resource value when currentIri is set and getResource returns a ref', () => {
      const { instance, $cwa } = createManageableResource()
      const mockResource = { data: { '@type': 'MyComponent', '_metadata': { persisted: true } } }
      ;($cwa.resources as any).getResource.mockReturnValue({ value: mockResource })
      instance.currentIri = ref('/component/1')
      expect((instance as any).currentResource).toBe(mockResource)
    })

    test('returns undefined when getResource returns undefined', () => {
      const { instance, $cwa } = createManageableResource()
      ;($cwa.resources as any).getResource.mockReturnValue(undefined)
      instance.currentIri = ref('/component/1')
      expect((instance as any).currentResource).toBeUndefined()
    })
  })

  describe('resourceType getter', () => {
    test('returns undefined when currentResource is undefined', () => {
      const { instance, $cwa } = createManageableResource()
      ;($cwa.resources as any).getResource.mockReturnValue(undefined)
      instance.currentIri = ref('/component/1')
      expect((instance as any).resourceType).toBeUndefined()
    })

    test('returns data["@type"] from currentResource', () => {
      const { instance, $cwa } = createManageableResource()
      ;($cwa.resources as any).getResource.mockReturnValue({ value: { data: { '@type': 'MyComponent' } } })
      instance.currentIri = ref('/component/1')
      expect((instance as any).resourceType).toBe('MyComponent')
    })
  })

  describe('resourceConfig getter', () => {
    test('returns undefined when currentResource is undefined', () => {
      const { instance, $cwa } = createManageableResource()
      ;($cwa.resources as any).getResource.mockReturnValue(undefined)
      instance.currentIri = ref('/component/1')
      expect((instance as any).resourceConfig).toBeUndefined()
    })

    test('returns undefined when resourceType is not in resourcesConfig', () => {
      const { instance, $cwa } = createManageableResource()
      ;($cwa.resources as any).getResource.mockReturnValue({ value: { data: { '@type': 'UnknownType' } } })
      cwaConfig.resourcesConfig = {}
      instance.currentIri = ref('/component/1')
      expect((instance as any).resourceConfig).toBeUndefined()
    })

    test('returns config for the matching resourceType', () => {
      const { instance, $cwa } = createManageableResource()
      const config = { name: 'My Component', managerTabs: [] }
      ;($cwa.resources as any).getResource.mockReturnValue({ value: { data: { '@type': 'MyComponent' } } })
      cwaConfig.resourcesConfig = { MyComponent: config }
      instance.currentIri = ref('/component/1')
      expect((instance as any).resourceConfig).toBe(config)
    })
  })

  describe('displayName getter', () => {
    test('returns resourceType when resourceConfig has no name', () => {
      const { instance, $cwa } = createManageableResource()
      ;($cwa.resources as any).getResource.mockReturnValue({ value: { data: { '@type': 'MyComponent' } } })
      cwaConfig.resourcesConfig = { MyComponent: {} }
      instance.currentIri = ref('/component/1')
      expect((instance as any).displayName).toBe('MyComponent')
    })

    test('returns resourceConfig.name when set', () => {
      const { instance, $cwa } = createManageableResource()
      ;($cwa.resources as any).getResource.mockReturnValue({ value: { data: { '@type': 'MyComponent' } } })
      cwaConfig.resourcesConfig = { MyComponent: { name: 'Fancy Widget' } }
      instance.currentIri = ref('/component/1')
      expect((instance as any).displayName).toBe('Fancy Widget')
    })
  })
})
