// @vitest-environment happy-dom

import { describe, expect, vi, test, beforeEach } from 'vitest'
import { ref } from 'vue'
import * as vue from 'vue'
import * as cwaComposable from '#cwa/composables/cwa'
import * as cwaResourceManageable from '#cwa/composables/internal/cwa-resource-manageable'
import { useCwaResource } from '#cwa/composables/cwa-resource'
import { fakeAdmin } from '../../../test/utils/fake-admin'

vi.mock('vue', async () => {
  const mod = await vi.importActual<typeof import('vue')>('vue')
  return {
    ...mod,
    onMounted: vi.fn(fn => fn()),
    getCurrentInstance: vi.fn(() => null),
  }
})

describe('CWA resources composable', () => {
  const mockManager = { mock: 'manager' }
  const { admin, events } = fakeAdmin()
  const mockCwa = {
    auth: {
      canEdit: ref(true),
    },
    admin,
    events,
    resources: {
      getResource: vi.fn(),
    },
  }
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => mockCwa)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => mockCwa)
  })

  test('should return an object for exposing vars', () => {
    const mockIri = 'mock-iri'
    const name = 'boogieman'
    const result = useCwaResource(mockIri, { name, manager: { disabled: true } })

    expect(result.exposeMeta).toEqual({
      cwaResource: {
        name,
      },
      disableManager: true,
    })
  })

  test.each([
    {
      disabled: true,
      manageable: false,
    },
    {
      disabled: false,
      manageable: true,
    },
  ])('on mounted, tells the component mounted, manageable only when its manager is not disabled (disabled: $disabled)', ({ disabled, manageable }) => {
    vi.spyOn(cwaResourceManageable, 'useCwaResourceManageable').mockImplementation(() => mockManager)
    const mockIri = ref('mock-iri')
    const heard = vi.fn()
    const stop = events.on('cwa:admin:component:mounted', heard)

    useCwaResource(mockIri, { manager: { disabled } })
    stop()

    expect(mockCwa.admin.componentMounted).toHaveBeenCalledWith(mockIri.value, manageable)
    expect(heard).toHaveBeenCalledExactlyOnceWith({ iri: mockIri.value, manageable })
  })

  test('should return object containing function to get resource by iri provided into composable', () => {
    vi.spyOn(cwaResourceManageable, 'useCwaResourceManageable').mockImplementation(() => mockManager)

    const mockIri = ref('mock-iri')
    const mockResource = ref({ mock: 'resource' })

    const result = useCwaResource(mockIri)

    mockCwa.resources.getResource.mockReturnValueOnce(mockResource)

    expect(result.getResource).toBeDefined()
    expect(result.getResource().value).toEqual(mockResource.value)
    expect(mockCwa.resources.getResource).toHaveBeenCalledWith(mockIri.value)
  })

  test('tells nothing when element is detached from DOM', () => {
    vi.spyOn(cwaResourceManageable, 'useCwaResourceManageable').mockImplementation(() => mockManager)
    vi.spyOn(vue, 'getCurrentInstance').mockReturnValueOnce({
      proxy: { $el: { isConnected: false } },
    } as any)

    const mockIri = ref('mock-iri')
    useCwaResource(mockIri, { manager: { disabled: false } })

    expect(mockCwa.admin.componentMounted).not.toHaveBeenCalled()
    expect(mockCwa.admin.componentUpdated).not.toHaveBeenCalled()
  })

  describe('uiClassNames', () => {
    test('returns uiClassNames computed', () => {
      mockCwa.resources.getResource.mockReturnValue(ref({ data: { uiClassNames: ['text-xl'] } }))

      const { uiClassNames } = useCwaResource(ref('mock-iri'))

      expect(uiClassNames.value).toEqual(['text-xl'])
    })
  })

  describe('styleKeys', () => {
    test('lists every selected style key in stored order (#453)', () => {
      mockCwa.resources.getResource.mockReturnValue(ref({ data: { uiClassNames: ['style:outlined', 'style:filled'] } }))
      const { styleKeys } = useCwaResource(ref('mock-iri'))
      expect(styleKeys.value).toEqual(['outlined', 'filled'])
    })

    test('updates when uiClassNames changes', () => {
      const resource = ref<{ data: { uiClassNames: string[] | null } }>({ data: { uiClassNames: ['style:filled'] } })
      mockCwa.resources.getResource.mockReturnValue(resource)
      const { styleKeys } = useCwaResource(ref('mock-iri'))
      expect(styleKeys.value).toEqual(['filled'])
      resource.value = { data: { uiClassNames: ['style:outlined'] } }
      expect(styleKeys.value).toEqual(['outlined'])
      resource.value = { data: { uiClassNames: null } }
      expect(styleKeys.value).toEqual([])
    })

    test('leaves out entries without the style prefix', () => {
      mockCwa.resources.getResource.mockReturnValue(ref({ data: { uiClassNames: ['legacy classes', 'style:filled', 'filled'] } }))
      const { styleKeys } = useCwaResource(ref('mock-iri'))
      expect(styleKeys.value).toEqual(['filled'])
    })
  })

  describe('root element changes after mounting', () => {
    test('tells the admin the component updated so its selection follows the new element', () => {
      vi.spyOn(cwaResourceManageable, 'useCwaResourceManageable').mockImplementation(() => mockManager)
      mockCwa.auth.canEdit.value = true
      let updatedCallback: (() => void) | undefined
      vi.spyOn(vue, 'onUpdated').mockImplementation((fn: any) => {
        updatedCallback = fn
      })
      const mockIri = ref('mock-iri')

      useCwaResource(mockIri)
      mockCwa.admin.componentMounted.mockClear()
      updatedCallback!()

      expect(mockCwa.admin.componentUpdated).toHaveBeenCalledWith(mockIri.value)
    })

    test('tells nothing when the visitor is not an admin', () => {
      vi.spyOn(cwaResourceManageable, 'useCwaResourceManageable').mockImplementation(() => mockManager)
      mockCwa.auth.canEdit.value = false
      let updatedCallback: (() => void) | undefined
      vi.spyOn(vue, 'onUpdated').mockImplementation((fn: any) => {
        updatedCallback = fn
      })

      useCwaResource(ref('mock-iri'))
      mockCwa.admin.componentMounted.mockClear()
      updatedCallback!()

      expect(mockCwa.admin.componentMounted).not.toHaveBeenCalled()
      expect(mockCwa.admin.componentUpdated).not.toHaveBeenCalled()
      mockCwa.auth.canEdit.value = true
    })

    test('tells nothing when the element is detached from the DOM', () => {
      vi.spyOn(cwaResourceManageable, 'useCwaResourceManageable').mockImplementation(() => mockManager)
      mockCwa.auth.canEdit.value = true
      vi.spyOn(vue, 'getCurrentInstance').mockReturnValue({
        proxy: { $el: { isConnected: false } },
      } as any)
      let updatedCallback: (() => void) | undefined
      vi.spyOn(vue, 'onUpdated').mockImplementation((fn: any) => {
        updatedCallback = fn
      })

      useCwaResource(ref('mock-iri'))
      mockCwa.admin.componentMounted.mockClear()
      updatedCallback!()

      expect(mockCwa.admin.componentMounted).not.toHaveBeenCalled()
      expect(mockCwa.admin.componentUpdated).not.toHaveBeenCalled()
    })
  })
})
