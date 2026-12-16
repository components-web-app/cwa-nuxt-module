import { describe, expect, test } from 'vitest'
import { fakeSetFieldState } from './fake-field-states'
import type { CwaCurrentResourceInterface } from '#cwa/storage/stores/resources/state'

describe('fakeSetFieldState', () => {
  test('writes a field state onto the entry the IRI names, removes it again, and ignores an IRI with no entry', () => {
    const entry: Partial<CwaCurrentResourceInterface> = {}
    const setFieldState = fakeSetFieldState(iri => iri === '/component/a' ? entry : undefined)
    const saving = { status: 'saving', waiting: false, slow: false } as const

    setFieldState('/component/a', 'title', saving)
    expect(entry.fieldStates).toStrictEqual({ title: saving })

    setFieldState('/component/a', 'title', undefined)
    expect(entry.fieldStates).toStrictEqual({})

    expect(() => setFieldState('/component/gone', 'title', saving)).not.toThrow()
  })
})
