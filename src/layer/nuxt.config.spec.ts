import type * as nodeUrl from 'node:url'
import { vi, describe, test, expect } from 'vitest'
import * as nuxt from 'nuxt/config'

vi.mock('node:url', async () => {
  const actual = await vi.importActual<typeof nodeUrl>('node:url')
  const mocked = { ...actual, fileURLToPath: vi.fn().mockReturnValue('mock-module-url') }
  return { ...mocked, default: mocked }
})

describe('defineNuxtConfig called with correct object', () => {
  test('Config is correct', async () => {
    vi.spyOn(nuxt, 'defineNuxtConfig').mockImplementationOnce(() => {})
    await import('./nuxt.config')
    expect(nuxt.defineNuxtConfig).toHaveBeenCalledWith({
      modules: [
        'mock-module-url',
      ],
    })
  })
})
