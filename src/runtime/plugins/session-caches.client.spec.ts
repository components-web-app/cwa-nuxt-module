// @vitest-environment nuxt

import { afterEach, describe, expect, test, vi } from 'vitest'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

vi.mock('#build/cwa-options', () => ({
  options: { auth: { clearCachesOnSessionEnd: ['cwa-api'] } },
  currentModulePackageInfo: { name: '@cwa/nuxt', version: '0.0.0' },
}))

const importPlugin = async () => (await import('./session-caches.client')).default

describe('cwa session caches plugin', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('deletes the configured caches when the session ends', async () => {
    const cacheStorage = { delete: vi.fn(async () => true) }
    vi.stubGlobal('caches', cacheStorage)
    const events = new CwaEvents(CWA_EVENTS)
    const plugin = await importPlugin()

    plugin.setup({ $cwa: { events } } as never)
    expect(cacheStorage.delete).not.toHaveBeenCalled()

    events.tell('cwa:auth:session:ended', undefined)
    await vi.waitFor(() => expect(cacheStorage.delete).toHaveBeenCalledWith('cwa-api'))
    expect(cacheStorage.delete).toHaveBeenCalledTimes(1)
  })

  test('runs after the cwa plugin', async () => {
    const plugin = await importPlugin()

    expect(plugin.dependsOn).toEqual(['cwa-plugin'])
  })
})
