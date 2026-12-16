import { describe, expect, test, vi } from 'vitest'
import { mockedInstance } from './mocked-instance'

describe('mockedInstance', () => {
  test('builds an instance of the class it is given, calling its constructor with no arguments', () => {
    const Spy = vi.fn(function (this: Record<string, unknown>) {
      this.built = true
    })
    const instance = mockedInstance(Spy as unknown as abstract new (a: string) => object) as unknown as { built: boolean }

    expect(instance).toBeInstanceOf(Spy)
    expect(Spy).toHaveBeenCalledWith()
    expect(instance.built).toBe(true)
  })
})
