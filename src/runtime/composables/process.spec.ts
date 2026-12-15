import { describe, test, expect } from 'vitest'
import { useProcess } from '#cwa/composables/process'

describe('process composable', () => {
  test('should return correct values for client/server flags IF env is client-side', () => {
    import.meta.client = true
    import.meta.server = false

    expect(useProcess()).toEqual({
      isClient: true,
      isServer: false,
    })
  })
})
