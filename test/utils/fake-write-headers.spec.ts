import { describe, expect, test } from 'vitest'
import { fakeWriteHeaders } from './fake-write-headers'

describe('fakeWriteHeaders', () => {
  test('holds a set header until its remover runs', () => {
    const { writeHeaders, setWriteHeader } = fakeWriteHeaders()
    const remove = setWriteHeader('x-cwa-client-id', 'tab-1')
    expect(writeHeaders).toStrictEqual({ 'x-cwa-client-id': 'tab-1' })

    remove()

    expect(writeHeaders).toStrictEqual({})
  })

  test('an older remover leaves a newer value in place', () => {
    const { writeHeaders, setWriteHeader } = fakeWriteHeaders()
    const removeFirst = setWriteHeader('x-cwa-client-id', 'tab-1')
    setWriteHeader('x-cwa-client-id', 'tab-2')

    removeFirst()

    expect(writeHeaders).toStrictEqual({ 'x-cwa-client-id': 'tab-2' })
  })
})
