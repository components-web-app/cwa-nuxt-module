import { describe, expect, test, vi } from 'vitest'
import { createHooks } from 'hookable'
import type { NuxtApp } from 'nuxt/app'
import { afterHydration } from './after-hydration'

function nuxtApp(isHydrating: boolean) {
  return { isHydrating, hooks: createHooks() } as unknown as NuxtApp
}

describe('afterHydration', () => {
  test('runs at once when nothing is hydrating', () => {
    const run = vi.fn()

    afterHydration(nuxtApp(false), run)

    expect(run).toHaveBeenCalledOnce()
  })

  test('waits for the page to hydrate, runs once, and holds up no hook', async () => {
    const app = nuxtApp(true)
    const run = vi.fn(() => new Promise(() => {}))

    afterHydration(app, run)
    expect(run).not.toHaveBeenCalled()

    await app.hooks.callHook('app:suspense:resolve')
    await app.hooks.callHook('app:suspense:resolve')

    expect(run).toHaveBeenCalledOnce()
  })
})
