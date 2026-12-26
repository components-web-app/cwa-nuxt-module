import { describe, expect, test, vi } from 'vitest'
import { fakeAdmin } from './fake-admin'

describe('fakeAdmin', () => {
  test('each command reaches its listeners until the remover runs', () => {
    const { admin } = fakeAdmin()
    const selected = vi.fn()
    const reordered = vi.fn()
    const redrawn = vi.fn()
    const stops = [admin.onSelectResource(selected), admin.onReorder(reordered), admin.onRedrawFocus(redrawn)]

    admin.selectResource('/a')
    admin.reorder({ positionIri: '/p', location: 'next' })
    admin.redrawFocus()
    stops.forEach(stop => stop())
    admin.selectResource('/b')
    admin.redrawFocus()

    expect(selected.mock.calls).toEqual([['/a']])
    expect(reordered.mock.calls).toEqual([[{ positionIri: '/p', location: 'next' }]])
    expect(redrawn).toHaveBeenCalledOnce()
  })

  test('the component events are told on the dispatcher it shares', () => {
    const { admin, events } = fakeAdmin()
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
})
