import { describe, expect, test, vi, beforeEach } from 'vitest'
import type { Mock } from 'vitest'
import type { App } from 'vue'
import { AdminStore } from '../storage/stores/admin/admin-store'
import { ResourcesStore } from '../storage/stores/resources/resources-store'
import { Resources } from '../resources/resources'
import Admin from './admin'
import ResourceStackManager from './resource-stack-manager'
import { mockedInstance } from '../../../test/utils/mocked-instance'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

vi.mock('./resource-manager', () => {
  return {
    default: vi.fn(),
  }
})

vi.mock('../resources/resources')
vi.mock('./resource-stack-manager', () => {
  return {
    default: vi.fn(function () {
      return {
        showManager: { value: '' },
        isEditingLayout: { value: '' },
      }
    }),
  }
})

let adminStoreMock = {
  toggleEdit: vi.fn(),
  state: {
    isEditing: 'isEdit',
  },
}

vi.mock('../storage/stores/admin/admin-store', () => {
  return {
    AdminStore: vi.fn(function () {
      return {
        useStore: vi.fn(() => adminStoreMock),
      }
    }),
  }
})

vi.mock('../storage/stores/resources/resources-store', () => {
  return {
    ResourcesStore: vi.fn(function () {
      return {
        useStore: vi.fn(() => ({})),
      }
    }),
  }
})

const vueApp = { name: 'VUE_APP' } as unknown as App

function createAdmin(events = new CwaEvents(CWA_EVENTS)) {
  return new Admin(new AdminStore('storeName'), new ResourcesStore('storeName'), mockedInstance(Resources), vueApp, events)
}

describe('Admin class', () => {
  let admin: Admin | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    admin = null
  })

  test('toggleEdit', () => {
    const toggleSpy = vi.fn()

    adminStoreMock = {
      toggleEdit: toggleSpy,
      state: {
        isEditing: 'isEdit',
      },
    }

    admin = createAdmin()

    expect(admin.toggleEdit(true)).toBeUndefined()
    expect(toggleSpy).toHaveBeenCalledWith(true)
  })
  test('a route redirect is followed for the path an editor chose to visit, and only the latest one', () => {
    admin = createAdmin()
    expect(admin.visitPath).toBeUndefined()

    admin.allowVisit('/old')
    expect(admin.visitPath).toBe('/old')
    admin.allowVisit('/other')
    expect(admin.visitPath).toBe('/other')
  })
  test('isEditing getter', () => {
    admin = createAdmin()
    expect(admin.isEditing).toBe(AdminStore.mock.results[0].value.useStore.mock.results[0].value.state.isEditing)
  })
  test('adminStore getter', () => {
    const mockStore = {
      toggleEdit: vi.fn(),
      state: {},
    }

    adminStoreMock = mockStore

    admin = createAdmin()

    expect(admin.adminStore).toBe(mockStore)
  })
  test('selectResource and reorder reach their listeners until each remover runs', () => {
    admin = createAdmin()
    const selected = vi.fn()
    const reordered = vi.fn()
    const stopSelected = admin.onSelectResource(selected)
    const stopReordered = admin.onReorder(reordered)

    admin.selectResource('/a')
    admin.reorder({ positionIri: '/p', location: 'next' })
    stopSelected()
    stopReordered()
    admin.selectResource('/b')
    admin.reorder({ positionIri: '/p', location: 'previous' })

    expect(selected.mock.calls).toEqual([['/a']])
    expect(reordered.mock.calls).toEqual([[{ positionIri: '/p', location: 'next' }]])
  })

  test('a component mounting asks for a redraw', () => {
    const events = new CwaEvents(CWA_EVENTS)
    admin = createAdmin(events)
    const redrawn = vi.fn()
    admin.onRedrawFocus(redrawn)

    events.tell('cwa:admin:component:mounted', { iri: '/a', manageable: false })

    expect(redrawn).toHaveBeenCalledOnce()
  })

  test('redrawFocus is throttled to one redraw at once and one at the end of 40ms', () => {
    vi.useFakeTimers()
    const events = new CwaEvents(CWA_EVENTS)
    admin = createAdmin(events)
    const redrawn = vi.fn()
    const stop = admin.onRedrawFocus(redrawn)

    admin.redrawFocus()
    admin.emitRedraw()
    admin.redrawFocus()
    expect(redrawn).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(40)
    expect(redrawn).toHaveBeenCalledTimes(2)

    stop()
    admin.redrawFocus()
    vi.advanceTimersByTime(40)
    expect(redrawn).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  test('componentMounted and componentUpdated are told on the dispatcher', () => {
    const events = new CwaEvents(CWA_EVENTS)
    admin = createAdmin(events)
    const mounted = vi.fn()
    const updated = vi.fn()
    events.on('cwa:admin:component:mounted', mounted)
    events.on('cwa:admin:component:updated', updated)

    admin.componentMounted('/a')
    admin.componentMounted('/b', true)
    admin.componentUpdated('/c')

    expect(mounted.mock.calls).toEqual([[{ iri: '/a', manageable: false }], [{ iri: '/b', manageable: true }]])
    expect(updated.mock.calls).toEqual([[{ iri: '/c' }]])
  })

  test('the deprecated emitRedraw still asks for a redraw, and warns once in development', () => {
    vi.stubEnv('DEV', true)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    admin = createAdmin()
    const redraw = vi.spyOn(admin, 'redrawFocus')

    admin.emitRedraw()
    admin.emitRedraw()

    expect(redraw).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('redrawFocus()'))
    warn.mockRestore()
    vi.unstubAllEnvs()
  })

  describe('the deprecated eventBus', () => {
    test('warns once in development, naming what replaces it', () => {
      vi.stubEnv('DEV', true)
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      admin = createAdmin()

      void admin.eventBus
      void admin.eventBus

      expect(warn).toHaveBeenCalledOnce()
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('useCwaEvents()'))
      warn.mockRestore()
      vi.unstubAllEnvs()
    })

    test('its listeners hear each event under its old name until off removes them', () => {
      const events = new CwaEvents(CWA_EVENTS)
      admin = createAdmin(events)
      const heard: unknown[] = []
      const handlers = {
        manageableComponentMounted: (iri: string) => heard.push(['manageable', iri]),
        componentMounted: (iri: string) => heard.push(['mounted', iri]),
        componentUpdated: (iri: string) => heard.push(['updated', iri]),
        selectResource: (iri: string) => heard.push(['select', iri]),
        reorder: (event: unknown) => heard.push(['reorder', event]),
      }
      for (const [name, handler] of Object.entries(handlers)) {
        admin.eventBus.on(name as never, handler as never)
      }

      admin.componentMounted('/a', true)
      admin.componentMounted('/b')
      admin.componentUpdated('/c')
      admin.selectResource('/d')
      admin.reorder({ positionIri: '/p', location: 1 })
      for (const [name, handler] of Object.entries(handlers)) {
        admin.eventBus.off(name as never, handler as never)
      }
      admin.componentMounted('/a', true)
      admin.selectResource('/d')

      expect(heard).toEqual([['manageable', '/a'], ['mounted', '/b'], ['updated', '/c'], ['select', '/d'], ['reorder', { positionIri: '/p', location: 1 }]])
    })

    test('what is emitted on it reaches the new listeners', () => {
      const events = new CwaEvents(CWA_EVENTS)
      admin = createAdmin(events)
      const mounted = vi.fn()
      const updated = vi.fn()
      const selected = vi.fn()
      const reordered = vi.fn()
      const redrawn = vi.fn()
      events.on('cwa:admin:component:mounted', mounted)
      events.on('cwa:admin:component:updated', updated)
      admin.onSelectResource(selected)
      admin.onReorder(reordered)
      admin.onRedrawFocus(redrawn)

      admin.eventBus.emit('manageableComponentMounted', '/a')
      admin.eventBus.emit('componentMounted', '/b')
      admin.eventBus.emit('componentUpdated', '/c')
      admin.eventBus.emit('selectResource', '/d')
      admin.eventBus.emit('reorder', { positionIri: '/p', location: 'next' })
      redrawn.mockClear()
      admin.eventBus.emit('redrawFocus')

      expect(mounted.mock.calls).toEqual([[{ iri: '/a', manageable: true }], [{ iri: '/b', manageable: false }]])
      expect(updated.mock.calls).toEqual([[{ iri: '/c' }]])
      expect(selected.mock.calls).toEqual([['/d']])
      expect(reordered.mock.calls).toEqual([[{ positionIri: '/p', location: 'next' }]])
      expect(redrawn).toHaveBeenCalledOnce()
    })
  })

  test('should have component manager created', () => {
    admin = createAdmin()

    expect(ResourceStackManager as Mock).toHaveBeenCalledWith(AdminStore.mock.results[0].value, ResourcesStore.mock.results[0].value, Resources.mock.results[0].value, vueApp)
  })
})
