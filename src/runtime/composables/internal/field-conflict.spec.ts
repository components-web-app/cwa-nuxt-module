import { describe, expect, test, vi } from 'vitest'
import { ref } from 'vue'
import { useFieldConflict } from '#cwa/composables/internal/field-conflict'
import type { RemoteFieldChange } from '#cwa/resources/model-editors'

const theirs = (value: string, user = true): RemoteFieldChange<string> => ({
  ...(user && { user: { id: '/users/sam', name: 'Sam', isSelf: false } }),
  name: 'Sam',
  value,
  accept: vi.fn(),
  keep: vi.fn(),
})

describe('useFieldConflict', () => {
  test('shows a held change only while the field is on the IRI it was held for', () => {
    const iri = ref<string | undefined>('/a')
    const { remoteChange, isHeld, conflict } = useFieldConflict<string>(iri, vi.fn())
    const change = theirs('Theirs')

    expect(isHeld()).toBe(false)
    conflict({ iri: '/a', change })
    expect(remoteChange.value).toBe(change)
    expect(isHeld()).toBe(true)

    iri.value = '/b'
    expect(remoteChange.value).toBeUndefined()
    expect(isHeld()).toBe(true)
  })

  test('reports the held value and who sent it, and clears the previous IRI\'s when replaced or released', () => {
    const report = vi.fn()
    const { conflict, isHeld } = useFieldConflict<string>(ref('/a'), report)

    conflict({ iri: '/a', change: theirs('One') })
    expect(report).toHaveBeenLastCalledWith('/a', { user: { id: '/users/sam', name: 'Sam' }, value: 'One' })

    conflict({ iri: '/b', change: theirs('Two', false) })
    expect(report.mock.calls.slice(1)).toStrictEqual([['/a', undefined], ['/b', { value: 'Two' }]])

    conflict(undefined)
    expect(report).toHaveBeenLastCalledWith('/b', undefined)
    expect(isHeld()).toBe(false)
  })
})
