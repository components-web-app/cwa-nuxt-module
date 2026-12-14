// @vitest-environment nuxt

import { afterEach, describe, expect, test, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import type { RouteLocationNormalized } from 'vue-router'

const { getRouteRules, layouts } = vi.hoisted(() => ({
  getRouteRules: vi.fn((): Record<string, unknown> => ({})),
  layouts: {} as Record<string, { __asyncLoader?: () => Promise<unknown>, __asyncResolved?: unknown }>,
}))
mockNuxtImport('getRouteRules', () => getRouteRules)

vi.mock('#build/layouts', () => ({ default: layouts }))

const importPlugin = async () => (await import('./plugin-route-layout.client')).default

type Guard = (to: RouteLocationNormalized) => unknown

function createNuxtApp() {
  const hooks: Record<string, () => void> = {}
  const guards: Guard[] = []
  return {
    nuxtApp: {
      $router: { beforeEach: (guard: Guard) => guards.push(guard) },
      hook: (name: string, fn: () => void) => {
        hooks[name] = fn
      },
    },
    mounted: () => hooks['app:mounted']?.(),
    navigate: (path: string, meta: Record<string, unknown> = {}) => Promise.all(guards.map(guard => guard({ path, meta } as unknown as RouteLocationNormalized))),
  }
}

function deferredLayout() {
  let load!: () => void
  const loaded = new Promise<void>((resolve) => {
    load = resolve
  })
  return { load, loader: vi.fn(() => loaded) }
}

describe('route layout plugin', () => {
  afterEach(() => {
    getRouteRules.mockReset()
    getRouteRules.mockImplementation(() => ({}))
    for (const name in layouts) {
      delete layouts[name]
    }
  })

  test('a page whose layout comes from the route rules is not shown until that layout has loaded, so a page left with no layout never renders it twice and loses what was typed', async () => {
    const { load, loader } = deferredLayout()
    layouts['cwa-root-layout'] = { __asyncLoader: loader }
    getRouteRules.mockImplementation(() => ({ appLayout: 'cwa-root-layout' }))
    const { nuxtApp, mounted, navigate } = createNuxtApp()
    ;(await importPlugin()).setup(nuxtApp as never)
    mounted()

    let navigated = false
    const navigation = navigate('/login').then(() => {
      navigated = true
    })
    await new Promise(resolve => setTimeout(resolve))

    expect(getRouteRules).toHaveBeenCalledWith({ path: '/login' })
    expect(loader).toHaveBeenCalledTimes(1)
    expect(navigated).toBe(false)
    load()
    await navigation
    expect(navigated).toBe(true)
  })

  test('a page naming its own layout and the first load are left to Nuxt', async () => {
    const { loader } = deferredLayout()
    layouts['cwa-root-layout'] = { __asyncLoader: loader }
    getRouteRules.mockImplementation(() => ({ appLayout: 'cwa-root-layout' }))
    const { nuxtApp, mounted, navigate } = createNuxtApp()
    ;(await importPlugin()).setup(nuxtApp as never)

    await navigate('/before-mount')
    mounted()
    await navigate('/own', { layout: 'other' })
    await navigate('/none', { layout: false })

    expect(loader).not.toHaveBeenCalled()
  })

  test('a layout already loaded is not loaded again', async () => {
    const { loader } = deferredLayout()
    layouts['cwa-root-layout'] = { __asyncLoader: loader, __asyncResolved: {} }
    getRouteRules.mockImplementation(() => ({ appLayout: 'cwa-root-layout' }))
    const { nuxtApp, mounted, navigate } = createNuxtApp()
    ;(await importPlugin()).setup(nuxtApp as never)
    mounted()

    await navigate('/login')

    expect(loader).not.toHaveBeenCalled()
  })

  test('a layout whose code fails to load does not stop the navigation', async () => {
    layouts['cwa-root-layout'] = { __asyncLoader: vi.fn(() => Promise.reject(new Error('offline'))) }
    getRouteRules.mockImplementation(() => ({ appLayout: 'cwa-root-layout' }))
    const { nuxtApp, mounted, navigate } = createNuxtApp()
    ;(await importPlugin()).setup(nuxtApp as never)
    mounted()

    await expect(navigate('/login')).resolves.toBeDefined()
    expect(layouts['cwa-root-layout'].__asyncLoader).toHaveBeenCalledTimes(1)
  })
})
