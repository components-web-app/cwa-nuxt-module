// @vitest-environment nuxt

import { join } from 'path'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Mock } from 'vitest'
import * as nuxtKit from '@nuxt/kit'
import { scanComponentGroupDeclarations } from './build/component-group-declarations'
import { scanCwaConfigDeclarations } from './build/cwa-config-declarations'
import { loadPageDataConfig } from './build/page-data-config'

vi.mock('@nuxt/kit', async () => {
  const actual = await vi.importActual<typeof nuxtKit>('@nuxt/kit')

  const newModule = {
    ...actual,
    addPlugin: vi.fn(),
    addRouteMiddleware: vi.fn(),
    addImports: vi.fn(),
    addImportsDir: vi.fn(),
    addComponent: vi.fn(),
    tryResolveModule: vi.fn(async (id: string) => `/node_modules/${id}`),
    addTemplate: vi.fn(),
    addVitePlugin: vi.fn(),
    addServerTemplate: vi.fn(),
    addServerHandler: vi.fn(),
    addServerPlugin: vi.fn(),
    addTypeTemplate: vi.fn(),
    updateTemplates: vi.fn(),
    extendPages: vi.fn(),
    defineNuxtModule: vi.fn(),
    installModule: vi.fn(),
    hasNuxtModule: vi.fn(() => false),
    createResolver: vi.fn().mockReturnValue({ resolvePath: vi.fn(), resolve: vi.fn(function (...args) { return join(...args) }) }),
    extendRouteRules: vi.fn(),
  }

  return {
    ...newModule,
    default: newModule,
  }
})

vi.mock('./build/component-group-declarations', () => ({
  scanComponentGroupDeclarations: vi.fn(() => ({})),
}))

vi.mock('./build/cwa-config-declarations', () => ({
  scanCwaConfigDeclarations: vi.fn(() => ({ components: {}, ui: {}, layouts: {}, pages: {} })),
}))

vi.mock('./build/page-data-config', async importOriginal => ({
  ...await importOriginal<typeof import('./build/page-data-config')>(),
  loadPageDataConfig: vi.fn(async () => ({})),
  pageDataClassNames: vi.fn(() => []),
}))

vi.mock('node:fs', async () => {
  const actual = await vi.importActual<typeof import('node:fs')>('node:fs')
  const fs = {
    statSync: vi.fn(() => ({
      isDirectory: vi.fn(() => true),
    })),
    readdirSync: vi.fn(() => []),
    readFileSync: vi.fn((file: string, encoding: BufferEncoding) => file.endsWith('@iconify-json/lucide/icons.json') ? actual.readFileSync(file, encoding) : '{ "name": "@cwa/nuxt", "version": "1.0.0" }'),
  }
  return { ...fs, default: fs }
})

let moduleDefinitionCall: Parameters<typeof nuxtKit.defineNuxtModule>

beforeAll(async () => {
  await import('./module')
  moduleDefinitionCall = (nuxtKit.defineNuxtModule as Mock).mock.lastCall as Parameters<typeof nuxtKit.defineNuxtModule>
})

async function prepareMockNuxt(options = {}, nuxt?: any) {
  await import('./module')

  const [{ setup }] = moduleDefinitionCall

  const defaultOptions = {
    srcDir: 'app', sitemap: {}, runtimeConfig: { public: { cwa: {} } }, alias: {}, css: [], build: { transpile: [] }, dir: { app: '' },
  }
  const mockNuxt = Object.assign({ hook: vi.fn(), callHook: vi.fn(async () => {}) }, nuxt || {}, { options: { _layers: [], serverHandlers: [], ...defaultOptions, ...(nuxt?.options || {}) } })

  await setup(options, mockNuxt)
  await new Promise(resolve => setTimeout(resolve))

  return mockNuxt
}

describe('CWA module', () => {
  describe('extensions', () => {
    const shop = { name: '@acme/shop', prefix: 'Shop', label: 'Shop', dir: '/ext/shop', adminPages: [{ path: 'orders', label: 'Orders', file: '/ext/shop/admin/orders.vue' }], pageCache: { '/basket': false as const } }

    async function setupWithExtension(extension: Record<string, unknown> = shop, options: Record<string, unknown> = {}, moduleOptions: Record<string, unknown> = {}) {
      const hooks: Record<string, (...args: any[]) => any> = {}
      const pageCallbacks: ((pages: any[]) => void)[] = []
      vi.spyOn(nuxtKit, 'extendPages').mockImplementation((callback) => {
        pageCallbacks.push(callback)
      })
      const mockNuxt = await prepareMockNuxt(moduleOptions, {
        hook: vi.fn((name: string, callback: (...args: any[]) => any) => {
          hooks[name] = callback
          if (name === 'modules:done') {
            callback()
          }
        }),
        callHook: vi.fn(async (name: string, register: (extension: unknown) => void) => {
          if (name === 'cwa:extend') {
            register(extension)
          }
        }),
        options,
      })
      return { hooks, pageCallbacks, mockNuxt }
    }

    afterEach(() => {
      vi.restoreAllMocks()
    })

    test('collects extensions through the cwa:extend hook once every module has set up', async () => {
      const { mockNuxt } = await setupWithExtension()

      expect(mockNuxt.callHook).toHaveBeenCalledWith('cwa:extend', expect.any(Function))
    })

    test('refuses an extension whose admin area would be the page where an assistant is allowed', async () => {
      const refused = vi.fn()
      const callHook = vi.fn(async (_name: string, register: (extension: unknown) => void) => register({ ...shop, prefix: 'Connect' }))
      const hook = vi.fn((name: string, callback: () => Promise<void>) => {
        name === 'modules:done' && callback().catch(refused)
      })
      await prepareMockNuxt({}, { hook, callHook })
      expect(refused).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('/_cwa/connect, from its prefix "Connect", is a built-in admin page') }))
    })

    test('scans an extension\'s components, layouts and pages below the app\'s, so an app file with the same name wins', async () => {
      const { hooks } = await setupWithExtension()
      const dirs: any[] = []

      hooks['components:dirs']!(dirs)

      expect(dirs.filter(dir => dir.path.startsWith('/ext/shop'))).toEqual([
        { path: '/ext/shop/components', prefix: 'CwaComponent', global: true, priority: 0, ignore: ['**/*.spec.{cts,mts,ts}'] },
        { path: '/ext/shop/pages', prefix: 'CwaPage', global: true, priority: 0, ignore: ['**/admin/*', '**/*.spec.{cts,mts,ts}'] },
        { path: '/ext/shop/layouts', prefix: 'CwaLayout', global: true, priority: 0, ignore: ['**/*.spec.{cts,mts,ts}'] },
      ])
      expect(dirs.filter(dir => !dir.path.startsWith('/ext/shop')).every(dir => dir.priority === undefined)).toBe(true)
    })

    test('says once which file replaces an extension\'s layout, however often Nuxt scans again in dev', async () => {
      const fs = await import('node:fs')
      const logger = { info: vi.fn(), warn: vi.fn(), success: vi.fn() }
      vi.spyOn(nuxtKit, 'useLogger').mockReturnValue(logger as any)
      vi.mocked(fs.readdirSync).mockImplementation(((dir: string) => dir === '/ext/shop/layouts' ? [{ name: 'ShopBasket.vue', isFile: () => true }] : []) as never)
      try {
        const { hooks } = await setupWithExtension(shop, { rootDir: '/site' })
        const components = [{ pascalName: 'CwaLayoutShopBasket', filePath: '/theme/app/cwa/layouts/ShopBasket.vue' }]

        hooks['components:extend']!([...components])
        hooks['components:extend']!([...components])

        expect(logger.info.mock.calls.filter(([message]) => message.includes('theme/app/cwa/layouts/ShopBasket.vue replaces ShopBasket from'))).toHaveLength(1)
      }
      finally {
        vi.mocked(fs.readdirSync).mockImplementation((() => []) as never)
      }
    })

    test('registers only the folders an extension has, so Nuxt never warns about a missing one', async () => {
      const fs = await import('node:fs')
      vi.mocked(fs.statSync).mockImplementation(((dirPath: string) => ({ isDirectory: () => !dirPath.startsWith('/ext/shop/') || dirPath === '/ext/shop/components' })) as never)
      try {
        const { hooks } = await setupWithExtension()
        const dirs: any[] = []

        hooks['components:dirs']!(dirs)

        expect(dirs.filter(dir => dir.path.startsWith('/ext/shop')).map(dir => dir.path)).toEqual(['/ext/shop/components'])
      }
      finally {
        vi.mocked(fs.statSync).mockImplementation((() => ({ isDirectory: vi.fn(() => true) })) as never)
      }
    })

    test('adds an extension\'s admin pages under /_cwa, whose layout they inherit', async () => {
      const { pageCallbacks } = await setupWithExtension()
      const pages: any[] = [{ path: '/_cwa', file: '/layer/pages/_cwa/index.vue', children: [] }]

      pageCallbacks.forEach(callback => callback(pages))

      const area = pages[0].children.find((page: { name: string }) => page.name === '_cwa-shop')
      expect(area.file).toMatch(/runtime\/templates\/extension-area\.vue$/)
      expect(area.meta).not.toHaveProperty('layout')
      expect(area.children).toEqual([{ path: 'orders', name: '_cwa-shop-orders', file: '/ext/shop/admin/orders.vue', meta: { cwaAdminRole: 'ROLE_ADMIN' } }])
    })

    test('registers the middleware that opens an area on its first openable page as a named middleware, so it is loaded only with the admin', async () => {
      await setupWithExtension()

      expect(nuxtKit.addRouteMiddleware).toHaveBeenCalledWith({ name: 'cwa-extension-area', path: expect.stringMatching(/runtime\/middleware\/extension-area-middleware$/) })
    })

    test('sends someone signed in on from /login through a route rule, so an app\'s own login page needs nothing and keeps the middleware it declares (#539)', async () => {
      await setupWithExtension()

      expect(nuxtKit.extendRouteRules).toHaveBeenCalledWith('/login', { appMiddleware: { 'cwa-login': true } })
    })

    test('turns an extension\'s page cache rules into route rules', async () => {
      const { mockNuxt } = await setupWithExtension()

      expect(mockNuxt.options.routeRules['/basket']).toEqual({ cwa: { pageCache: false } })
    })

    test('refuses framing by another site on the admin, the sign-in path and the auth pages, in the rules Nuxt and Nitro both read (#619)', async () => {
      const { mockNuxt } = await setupWithExtension(shop, {}, { auth: { loginPath: '/sign-in' } })
      const refused = { headers: { 'Content-Security-Policy': 'frame-ancestors \'self\'', 'X-Frame-Options': 'SAMEORIGIN' } }

      for (const routeRules of [mockNuxt.options.routeRules, mockNuxt.options.nitro.routeRules]) {
        expect(routeRules).toMatchObject({ '/_cwa/**': refused, '/sign-in': refused, '/forgot-password': refused })
        expect(routeRules).not.toHaveProperty('/login')
      }
    })

    test('leaves a framing header to an app rule set under nitro.routeRules as well as routeRules (#619)', async () => {
      const { mockNuxt } = await setupWithExtension(shop, {
        routeRules: { '/**': { headers: { 'Content-Security-Policy': 'default-src \'self\'' } } },
        nitro: { routeRules: { '/_cwa/**': { headers: { 'x-frame-options': 'DENY' } } } },
      })

      expect(mockNuxt.options.routeRules['/_cwa/**']).toBeUndefined()
      expect(mockNuxt.options.nitro.routeRules['/_cwa/**']).toEqual({ headers: { 'x-frame-options': 'DENY' } })
      expect(mockNuxt.options.routeRules['/login']).toEqual({ headers: { 'X-Frame-Options': 'SAMEORIGIN' } })
    })

    test('writes the roles the extensions\' admin pages need to the small template the header reads, and the areas and declared roles to the admin template the area, the Dashboard and the user dialog read', async () => {
      await setupWithExtension({ ...shop, description: 'Orders', icon: 'lucide:shopping-cart', adminPages: [...shop.adminPages, { path: 'accounts', label: 'Accounts', file: '/a.vue', role: 'ROLE_SHOP_ACCOUNTS' }] })
      const templates = (nuxtKit.addTemplate as Mock).mock.calls.map(([template]) => template)

      expect(templates.find(template => template.filename === 'cwa-extension-menu.ts').getContents()).toBe(`export const adminShellRoles: string[] = ["ROLE_CMS_ADMIN","ROLE_CMS_EDITOR","ROLE_USER_ADMIN","ROLE_ADMIN","ROLE_SHOP_ACCOUNTS"]
`)
      const areas: string = templates.find(template => template.filename === 'cwa-extension-areas.ts').getContents()
      expect(areas).toMatch(/"segment": "shop",\s+"label": "Shop",\s+"description": "Orders",\s+"icon": "<svg data-cwa-admin-icon /)
      expect(areas).toContain(`export const extensionAdminRoles: { role: string, label: string }[] = [
  {
    "role": "ROLE_SHOP_ACCOUNTS",
    "label": "Accounts"
  }
]`)
    })

    describe('page data config files (#455)', () => {
      const template = (name: string) => (nuxtKit.addTemplate as Mock).mock.calls.map(([entry]) => entry).findLast(entry => entry.filename === name)

      afterEach(() => {
        vi.mocked(loadPageDataConfig).mockReset().mockImplementation(async () => ({}))
      })

      test('are written to a template of their own, read from the app, its layers and its extensions, with the extensions\' tab keys', async () => {
        vi.mocked(loadPageDataConfig).mockResolvedValue({ WineData: { name: 'Wines' } })
        await setupWithExtension({ ...shop, pageDataTabs: [{ key: 'formats', label: 'Formats', file: '/f.vue', forTypesWithProperty: 'variants' }] }, { srcDir: '/site/app', rootDir: '/site', dir: { app: '/site/app' }, _layers: ['/site', '/theme'].map(rootDir => ({ cwd: rootDir, config: { rootDir, srcDir: `${rootDir}/app` } })) })

        expect(template('cwa-page-data.ts').write).toBe(true)
        expect(await template('cwa-page-data.ts').getContents()).toBe(`import type { CwaPageDataMeta } from '#cwa/types'
export const pageDataConfig: Record<string, CwaPageDataMeta> = {
  "WineData": {
    "name": "Wines"
  }
}
`)
        expect(vi.mocked(loadPageDataConfig).mock.lastCall![0]).toMatchObject({
          layers: [
            { root: '/site/app/cwa', alias: { '~': '/site/app', '@': '/site/app', '~~': '/site', '@@': '/site' } },
            { root: '/theme/app/cwa', alias: { '~': '/theme/app', '@': '/theme/app', '~~': '/theme', '@@': '/theme' } },
          ],
          extensionRoots: ['/ext/shop'],
          extensionTabs: ['formats'],
        })
      })

      test('a broken file fails a build, but in development is logged and the last good config is kept', async () => {
        const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn(), success: vi.fn() }
        vi.spyOn(nuxtKit, 'useLogger').mockReturnValue(logger as any)
        const broken = new Error('WineData.ts could not be read')

        await setupWithExtension()
        vi.mocked(loadPageDataConfig).mockRejectedValueOnce(broken)
        await expect(template('cwa-page-data.ts').getContents()).rejects.toThrow(broken)

        await setupWithExtension(shop, { dev: true })
        vi.mocked(loadPageDataConfig).mockResolvedValueOnce({ WineData: { name: 'Wines' } }).mockRejectedValueOnce(broken)
        const good = await template('cwa-page-data.ts').getContents()
        expect(await template('cwa-page-data.ts').getContents()).toBe(good)
        expect(logger.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('WineData.ts could not be read'))
      })

      test.each(['add', 'change', 'unlink'])('%s of any file in a page-data folder writes the template again, and only that one', async (event) => {
        const { hooks } = await setupWithExtension(shop, { dir: { app: '/site/app' } })
        vi.mocked(nuxtKit.updateTemplates).mockClear()

        await hooks['builder:watch']!(event, 'cwa/page-data/options.ts')

        const { filter } = vi.mocked(nuxtKit.updateTemplates).mock.lastCall![0]!
        expect(['cwa-page-data.ts', 'cwa-config.ts', 'cwa-options.ts'].filter(filename => filter!({ filename } as any))).toEqual(['cwa-page-data.ts'])
      })

      test('a file added or removed is logged with the templates it regenerates, a changed one is not', async () => {
        const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn(), success: vi.fn() }
        vi.spyOn(nuxtKit, 'useLogger').mockReturnValue(logger as any)
        const { hooks } = await setupWithExtension(shop, { dir: { app: '/site/app' } })
        const updating = () => logger.info.mock.calls.filter(([message]) => String(message).startsWith('Updating '))

        await hooks['builder:watch']!('change', 'cwa/page-data/options.ts')
        expect(updating()).toEqual([])

        await hooks['builder:watch']!('add', 'cwa/page-data/options.ts')
        expect(updating()).toEqual([[expect.stringContaining('cwa-page-data.ts')]])
      })

      test('cwa.pageData left in nuxt.config.ts is not read or shipped to visitors, and one warning says where it moved', async () => {
        const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn(), success: vi.fn() }
        vi.spyOn(nuxtKit, 'useLogger').mockReturnValue(logger as any)

        await setupWithExtension(shop, {}, { pageData: { WineData: { name: 'Old wines' } } })
        expect(template('cwa-options.ts').getContents()).not.toContain('Old wines')
        expect(await template('cwa-page-data.ts').getContents()).not.toContain('Old wines')
        const warnings = () => logger.warn.mock.calls.filter(([message]) => message.includes('cwa.pageData'))
        expect(warnings()).toEqual([[expect.stringContaining('app/cwa/page-data/<Class>/<Class>.ts')]])

        logger.warn.mockClear()
        await setupWithExtension()
        expect(warnings()).toEqual([])
      })
    })

    describe('the admin top bar default', () => {
      const withIcon = { ...shop, icon: 'lucide:shopping-cart' }
      const template = () => (nuxtKit.addTemplate as Mock).mock.calls.map(([entry]) => entry).findLast(entry => entry.filename === 'cwa-admin-options.ts')
      const optionsTemplate = () => (nuxtKit.addTemplate as Mock).mock.calls.map(([entry]) => entry).findLast(entry => entry.filename === 'cwa-options.ts')
      const warnings = (logger: { warn: Mock }) => logger.warn.mock.calls.map(([message]) => String(message)).filter(message => message.includes('admin.topBar'))

      function mockLogger() {
        const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn(), success: vi.fn() }
        vi.spyOn(nuxtKit, 'useLogger').mockReturnValue(logger as any)
        return logger
      }

      test('is written to the admin-only options template, never to the options every visitor loads', async () => {
        const logger = mockLogger()
        await setupWithExtension(withIcon, {}, { admin: { topBar: ['routes', 'ext:shop'] } })

        expect(template().getContents()).toContain('export const topBarDefault: string[] | undefined = ["routes","ext:shop"]\n')
        expect(optionsTemplate().getContents()).not.toContain('topBar')
        expect(warnings(logger)).toEqual([])
      })

      test('is undefined when the app sets none, so the built-in default applies', async () => {
        await setupWithExtension(withIcon)

        expect(template().getContents()).toContain('export const topBarDefault: string[] | undefined = undefined\n')
      })

      test('warns once that the ids it names are not quick links, saying what a quick link is, and keeps the list as given', async () => {
        const logger = mockLogger()
        await setupWithExtension(shop, {}, { admin: { topBar: ['pages', 'ext:shop', 'page'] } })

        expect(warnings(logger)).toEqual([expect.stringContaining('cwa.admin.topBar names "ext:shop", "page", which are not quick links: quick links are the built-in areas and extensions with an icon and admin pages.')])
        expect(template().getContents()).toContain('["pages","ext:shop","page"]')
      })

      test('names a single id that is not a quick link in the singular', async () => {
        const logger = mockLogger()
        await setupWithExtension(withIcon, {}, { admin: { topBar: ['pages', 'x'] } })

        expect(warnings(logger)).toEqual([expect.stringContaining('cwa.admin.topBar names "x", which is not a quick link: quick links are the built-in areas and extensions with an icon and admin pages.')])
      })

      test('warns and is left out when it is not a list of ids', async () => {
        const logger = mockLogger()
        await setupWithExtension(withIcon, {}, { admin: { topBar: 'pages,routes' } })

        expect(warnings(logger)).toEqual([expect.stringContaining('admin.topBar must be a list of top bar ids')])
        expect(template().getContents()).toContain('export const topBarDefault: string[] | undefined = undefined\n')
      })
    })

    describe('starting in edit mode', () => {
      const template = () => (nuxtKit.addTemplate as Mock).mock.calls.map(([entry]) => entry).findLast(entry => entry.filename === 'cwa-admin-options.ts')
      const optionsTemplate = () => (nuxtKit.addTemplate as Mock).mock.calls.map(([entry]) => entry).findLast(entry => entry.filename === 'cwa-options.ts')

      test('is written to the admin-only options template, never to the options every visitor loads', async () => {
        await setupWithExtension(shop, {}, { admin: { startInEditMode: true } })

        expect(template().getContents()).toContain('export const startInEditMode: boolean = true\n')
        expect(optionsTemplate().getContents()).not.toContain('startInEditMode')
      })

      test('is off when the app sets nothing', async () => {
        await setupWithExtension(shop)

        expect(template().getContents()).toContain('export const startInEditMode: boolean = false\n')
      })
    })

    test('an app component replacing an extension\'s takes its manager tabs and UI variants only from the app\'s folder, never the extension\'s', async () => {
      await setupWithExtension()
      const template = (nuxtKit.addTemplate as Mock).mock.calls.map(([entry]) => entry).findLast(entry => entry.filename === 'cwa-config.ts')
      const components = [
        { filePath: 'cwa/components/ShopPrice/ShopPrice.vue', pascalName: 'CwaComponentShopPrice' },
        { filePath: 'cwa/components/ShopPrice/admin/SiteTab.vue', pascalName: 'CwaComponentShopPriceAdminSiteTab', global: true },
        { filePath: '/ext/shop/components/ShopPrice/admin/RefundTab.vue', pascalName: 'CwaComponentShopPriceAdminRefundTab', global: true },
        { filePath: '/ext/shop/components/ShopPrice/ui/Compact.vue', pascalName: 'CwaComponentShopPriceUiCompact', global: true },
      ]

      const contents: string = await template.getContents({ app: { components } })

      expect(contents).toContain(`"ShopPrice": {
    "name": "Shop Price",
    "managerTabs": [
      "CwaComponentShopPriceAdminSiteTab"
    ],
    "ui": []
  }`)
    })

    test('fails the build when an extension breaks a rule, before any template is written', async () => {
      const outcomes: Promise<unknown>[] = []
      await prepareMockNuxt({}, {
        hook: vi.fn((name: string, callback: () => Promise<void>) => {
          if (name === 'modules:done') {
            outcomes.push(callback().then(() => undefined, (error: Error) => error.message))
          }
        }),
        callHook: vi.fn(async (_name: string, register: (extension: unknown) => void) => register({ ...shop, prefix: 'shop' })),
      })

      expect(await outcomes[0]).toBe('@acme/shop\'s prefix "shop" must be PascalCase letters and digits')
      expect((nuxtKit.addTemplate as Mock).mock.calls.some(([template]) => template.filename === 'cwa-extension-menu.ts')).toBe(false)
    })
  })

  describe('Nuxt layers (#563)', () => {
    const layer = (root: string) => ({ cwd: root, config: { rootDir: root, srcDir: `${root}/app` } })
    const none = { components: {}, ui: {}, layouts: {}, pages: {} }

    async function setupWithLayers() {
      const hooks: Record<string, (...args: any[]) => any> = {}
      const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn(), success: vi.fn() }
      vi.spyOn(nuxtKit, 'useLogger').mockReturnValue(logger as any)
      await prepareMockNuxt({}, {
        hook: vi.fn((name: string, callback: (...args: any[]) => any) => {
          hooks[name] = callback
          if (name === 'modules:done') {
            callback()
          }
        }),
        options: { rootDir: '/site', _layers: [layer('/site'), layer('/theme'), layer('/base')] },
      })
      const dirs: any[] = []
      hooks['components:dirs']!(dirs)
      const template = (filename: string) => (nuxtKit.addTemplate as Mock).mock.calls.map(([entry]) => entry).findLast(entry => entry.filename === filename)
      return { hooks, dirs, logger, template }
    }

    beforeEach(async () => {
      const fs = await import('node:fs')
      vi.mocked(fs.statSync).mockImplementation((() => ({ isDirectory: () => true, isFile: () => true })) as any)
    })

    afterEach(async () => {
      const fs = await import('node:fs')
      vi.mocked(fs.statSync).mockImplementation((() => ({ isDirectory: vi.fn(() => true) })) as any)
      vi.mocked(scanCwaConfigDeclarations).mockReset()
      vi.mocked(scanCwaConfigDeclarations).mockImplementation(() => ({ components: {}, ui: {}, layouts: {}, pages: {} }))
      vi.restoreAllMocks()
    })

    test('registers each layer\'s cwa folders globally below the app\'s, the higher layer first in priority', async () => {
      const { dirs } = await setupWithLayers()
      const priorityOf = (path: string) => dirs.find(dir => dir.path === path).priority

      expect(dirs.filter(dir => dir.path.startsWith('/theme/')).map(({ path, prefix, global }) => [path, prefix, global])).toEqual([
        ['/theme/app/cwa/components', 'CwaComponent', true],
        ['/theme/app/cwa/pages', 'CwaPage', true],
        ['/theme/app/cwa/layouts', 'CwaLayout', true],
      ])
      expect(priorityOf('cwa/components')).toBeUndefined()
      expect(priorityOf('/theme/app/cwa/components')).toBeLessThan(1)
      expect(priorityOf('/base/app/cwa/components')).toBeLessThan(priorityOf('/theme/app/cwa/components'))
      expect(priorityOf('/base/app/cwa/components')).toBeGreaterThan(0)
    })

    test('registers no folder the app does not have, so Nuxt never warns about it, and registers it once it exists', async () => {
      const fs = await import('node:fs')
      let created = false
      vi.mocked(fs.statSync).mockImplementation(((dirPath: string) => ({ isDirectory: () => dirPath !== 'cwa/layouts' || created })) as any)
      const { hooks, dirs } = await setupWithLayers()
      expect(dirs.some(dir => dir.path === 'cwa/layouts')).toBe(false)

      created = true
      const rescanned: any[] = []
      hooks['components:dirs']!(rescanned)

      expect(rescanned.some(dir => dir.path === 'cwa/layouts')).toBe(true)
    })

    test('reads the config of the file a higher layer replaced, and decides a variant\'s styles after merging its layers', async () => {
      const { dirs, template } = await setupWithLayers()
      const style = (label: string) => ({ label, classes: label })
      dirs.find(dir => dir.path === '/base/app/cwa/components').extendComponent({ filePath: '/base/app/cwa/components/Hero/ui/wide.vue', pascalName: 'CwaComponentHeroUiWide' })
      vi.mocked(scanCwaConfigDeclarations).mockImplementation(({ templates }) => ({
        ...none,
        components: templates.some(({ filePath }) => filePath === '/base/app/cwa/components/Hero/Hero.vue') ? { Hero: { styles: { dark: style('dark') } } } : {},
        ui: templates.some(({ filePath }) => filePath === '/base/app/cwa/components/Hero/ui/wide.vue') ? { CwaComponentHeroUiWide: { name: 'Wide', styles: { tall: style('tall') } } } : {},
      }))

      const contents: string = await template('cwa-styles.ts').getContents({ app: { components: [
        { filePath: '/theme/app/cwa/components/Hero/ui/Wide.vue', pascalName: 'CwaComponentHeroUiWide', global: true },
        { filePath: '/theme/app/cwa/components/Hero/ui/Plain.vue', pascalName: 'CwaComponentHeroUiPlain', global: true },
        { filePath: '/base/app/cwa/components/Hero/Hero.vue', pascalName: 'CwaComponentHero', global: true },
      ] } })

      expect(JSON.parse(contents.slice(contents.indexOf('= ') + 2))).toEqual({
        CwaComponentHero: { dark: 'dark' },
        CwaComponentHeroUiWide: { tall: 'tall' },
        CwaComponentHeroUiPlain: { dark: 'dark' },
      })
    })

    test('scans a layer\'s layouts and pages for component groups, resolving ~ in a layer\'s file to that layer', async () => {
      const { template } = await setupWithLayers()
      await template('cwa-component-group-declarations.ts').getContents({ app: { components: [
        { filePath: '/theme/app/cwa/layouts/Primary.vue', pascalName: 'CwaLayoutPrimary' },
        { filePath: '/base/app/cwa/pages/Landing.vue', pascalName: 'CwaPageLanding' },
      ] } })

      const [{ templates, resolveImport }] = vi.mocked(scanComponentGroupDeclarations).mock.lastCall!
      expect(templates.map(({ pascalName }) => pascalName)).toEqual(['CwaLayoutPrimary', 'CwaPageLanding'])
      expect(resolveImport('~/parts/Main.vue', '/base/app/cwa/pages/Landing.vue')).toBe('/base/app/parts/Main.vue')
    })

    test('never warns about a defineCwaConfig in a layer\'s component, variant, layout or page, and still does elsewhere in the layer', async () => {
      const { logger } = await setupWithLayers()
      const plugin: any = vi.mocked(nuxtKit.addVitePlugin).mock.calls.map(([registered]) => registered as any).findLast(registered => registered?.name === 'cwa:define-cwa-config-call-sites')
      for (const file of ['components/Hero/Hero.vue', 'components/Hero/ui/Wide.vue', 'layouts/Primary.vue', 'pages/Landing.vue']) {
        plugin.transform('defineCwaConfig({})', `/base/app/cwa/${file}`)
      }
      expect(logger.warn).not.toHaveBeenCalledWith(expect.stringContaining('has no effect'))

      plugin.transform('defineCwaConfig({})', '/base/app/components/Other.vue')
      expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/in \/base\/app\/components\/Other\.vue has no effect.* only reads it in \.\.\/base\/app\/cwa\/components\/<Type>/))

      plugin.transform('defineCwaConfig({})', '/site/app/components/Other.vue')
      expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/in \/site\/app\/components\/Other\.vue has no effect.* only reads it in app\/cwa\/components\/<Type>/))
    })

    test('#build/cwa-theme.css imports each layer\'s theme.css, the lowest layer first, and is empty without any', async () => {
      const fs = await import('node:fs')
      const { template } = await setupWithLayers()
      const withFiles = (files: string[]) => vi.mocked(fs.statSync).mockImplementation(((file: string) => ({ isFile: () => files.includes(file) })) as any)

      withFiles(['/site/theme.css', '/theme/theme.css', '/base/theme.css'])
      expect(template('cwa-theme.css').getContents()).toBe('@import "/base/theme.css";\n@import "/theme/theme.css";\n@import "/site/theme.css";\n')

      withFiles(['/theme/theme.css'])
      expect(template('cwa-theme.css').getContents()).toBe('@import "/theme/theme.css";\n')

      withFiles([])
      expect(template('cwa-theme.css').getContents()).toBe('')
    })
  })

  describe('params', () => {
    test('should be called with correct meta', async () => {
      await import('./module')

      const [{ meta }] = moduleDefinitionCall

      expect(meta).toEqual({
        name: '@cwa/nuxt',
        configKey: 'cwa',
        compatibility: { nuxt: '>=4.6.0' },
      })
    })

    test('declares the same minimum Nuxt as the @nuxt/kit it depends on, so Nuxt refuses an app too old for it', async () => {
      await import('./module')
      const { dependencies } = await import('../package.json')

      const [{ meta }] = moduleDefinitionCall

      expect(meta.compatibility.nuxt).toBe(`>=${dependencies['@nuxt/kit'].replace(/^\^/, '')}`)
    })

    test('should be called with correct defaults', async () => {
      await import('./module')

      const [{ defaults }] = moduleDefinitionCall

      expect(defaults).toEqual({
        storeName: 'cwa',
        siteConfig: {
          canonicalUrl: '',
          indexable: true,
          robotsAllowNonSeoCrawlers: true,
          robotsAllowAiBots: true,
          robotsText: '',
          robotsRemoveSitemap: false,
          sitemapEnabled: true,
          siteName: 'CWA Web App',
          fallbackTitle: true,
          concatTitle: true,
          maintenanceModeEnabled: false,
          sitemapXml: '',
        },
      })
    })

    test('should require correct dependent modules', async () => {
      await import('./module')

      const [{ moduleDependencies }] = moduleDefinitionCall

      expect(await moduleDependencies({ options: { modulesDir: ['/app/node_modules'] } })).toEqual({
        '@pinia/nuxt': {
          version: '^1.0.2',
          optional: false,
        },
        '@nuxtjs/robots': {
          version: '^7.0',
        },
        '@nuxtjs/sitemap': {
          version: '^9.0.1',
          optional: false,
          defaults: {
            cacheMaxAgeSeconds: 0,
            sitemaps: {
              cwa: {
                sources: ['/__sitemap__/cwa-urls'],
                chunks: true,
              },
            },
          },
        },
        'nuxt-link-checker': {
          version: '^6.0',
        },
        'nuxt-og-image': {
          version: '^7.0',
        },
        'nuxt-schema-org': {
          version: '^7.0',
        },
        'nuxt-seo-utils': {
          version: '^9.0',
        },
        'nuxt-site-config': {
          version: '^5.0.1',
        },
      })
    })

    test('the sitemap options are defaults, so an app can still choose its own server-side cache', async () => {
      await import('./module')

      const [{ moduleDependencies }] = moduleDefinitionCall
      const sitemap = (await moduleDependencies({ options: { modulesDir: ['/app/node_modules'] } }))['@nuxtjs/sitemap']

      expect(sitemap.defaults).toEqual({
        cacheMaxAgeSeconds: 0,
        sitemaps: {
          cwa: {
            sources: ['/__sitemap__/cwa-urls'],
            chunks: true,
          },
        },
      })
      expect(sitemap.overrides).toBeUndefined()
    })
  })

  describe('setup', () => {
    test('does not call the deprecated installModule — deps are declared via moduleDependencies (#248)', async () => {
      await prepareMockNuxt()
      expect(nuxtKit.installModule).not.toHaveBeenCalled()
    })

    test('should add aliases with result of resolved paths', async () => {
      const mockNuxt = await prepareMockNuxt()
      const mockResolver = nuxtKit.createResolver.mock.results[0].value.resolve
      expect(mockResolver).toHaveBeenCalledWith('./runtime')
      expect(mockResolver).toHaveBeenCalledWith('./layer')
      expect(mockNuxt.options.alias['#cwa']).toEqual(mockResolver('./runtime'))
      expect(mockNuxt.options.alias['#cwa-layer']).toEqual(mockResolver('./layer'))
    })

    test('should add transpile directory', async () => {
      const mockNuxt = await prepareMockNuxt()
      const mockResolver = nuxtKit.createResolver.mock.results[0].value.resolve

      expect(mockResolver).toHaveBeenCalledWith('./runtime')
      expect(mockNuxt.options.build.transpile).toEqual([mockResolver('./runtime')])
    })

    test('adds the server options, and its middleware before every other, so the robots module sees the stored indexable setting', async () => {
      const mockResolver = vi.fn(path => path)
      vi.spyOn(nuxtKit, 'createResolver').mockReturnValueOnce({
        resolve: mockResolver,
        resolvePath: vi.fn(),
      })

      const mockOptions = {
        mock: true,
        foo: 'bar',
        apiUrl: 'api-url',
        apiUrlBrowser: 'api-url-browser',
        siteConfig: {
          opA: 'valA',
        },
      }
      const robotsMiddleware = { middleware: true, handler: 'robots' }
      const mockNuxt = await prepareMockNuxt(mockOptions, {
        hook: vi.fn((hookName, callback) => {
          if (hookName === 'modules:done') {
            callback()
          }
        }),
        options: {
          runtimeConfig: { public: { cwa: {} } },
          alias: {},
          css: [],
          build: {
            transpile: [],
          },
          dir: { app: '' },
          sitemap: {},
          serverHandlers: [robotsMiddleware],
        },
      })

      expect((nuxtKit.addServerTemplate as Mock)).toHaveBeenCalled()

      const { lastCall: [{ filename, getContents }] } = (nuxtKit.addServerTemplate as Mock).mock

      expect(filename).toEqual('#cwa-server-options')

      expect(getContents()).toEqual(`export const options = {
  "siteConfig": {
    "opA": "valA"
  },
  "loginPath": "/login"
}
`)
      const typeCall = (nuxtKit.addTypeTemplate as Mock).mock.calls.find(([template]) => template.filename === 'types/cwa-server-options.d.ts')!
      expect(typeCall[1]).toEqual({ nitro: true, nuxt: true })
      expect(typeCall[0].getContents()).toBe(`declare module '#cwa-server-options' {
  export const options: {
    siteConfig: Partial<import('#cwa/types').SiteConfigParams>
    loginPath: string
  }
}
`)

      expect(mockNuxt.options.serverHandlers).toEqual([{ middleware: true, handler: './runtime/server/site-config-middleware' }, robotsMiddleware])
    })

    /**
     * `staticRender` tells `ResourceLoader` to re-fetch payload-hydrated resources on mount. It has
     * to be resolved at build time: an ISR/SWR-cached response is indistinguishable from a fresh SSR
     * one at runtime, and when served from cache the server never ran. See #262.
     */
    describe('staticRender detection from routeRules', () => {
      async function getStaticRender(nuxtOptions: any, moduleOptions: any = {}) {
        await prepareMockNuxt({ mock: true, ...moduleOptions }, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'modules:done') {
              callback()
            }
          }),
          options: {
            runtimeConfig: { public: { cwa: {} } },
            alias: {},
            css: [],
            build: { transpile: [] },
            dir: { app: '' },
            sitemap: {},
            ...nuxtOptions,
          },
        })
        const { getContents } = (nuxtKit.addTemplate as Mock).mock.calls.map(([template]) => template).findLast(({ filename }) => filename === 'cwa-options.ts')
        const contents = await getContents({ app: { components: [] } })
        return JSON.parse(contents.split('export const options:CwaRuntimeOptions = ')[1].split('\nexport const')[0]).staticRender
      }

      test('is false when the app has no routeRules', async () => {
        expect(await getStaticRender({})).toBe(false)
      })

      test('is false when routeRules contain no static rules', async () => {
        expect(await getStaticRender({ routeRules: { '/**': { ssr: true }, '/api/**': { cors: true } } })).toBe(false)
      })

      test.each([
        ['isr', { '/**': { isr: true } }],
        ['swr', { '/**': { swr: 60 } }],
        ['prerender', { '/': { prerender: true } }],
      ])('is true when any route rule is %s', async (_name, routeRules) => {
        expect(await getStaticRender({ routeRules })).toBe(true)
      })

      test('detects rules declared under nitro.routeRules', async () => {
        expect(await getStaticRender({ nitro: { routeRules: { '/**': { isr: true } } } })).toBe(true)
      })

      test('an explicit staticRender option overrides detection', async () => {
        expect(await getStaticRender({ routeRules: { '/**': { isr: true } } }, { staticRender: false })).toBe(false)
        expect(await getStaticRender({}, { staticRender: true })).toBe(true)
      })
    })

    describe('session end cache clearing', () => {
      const pluginSrc = join('./runtime/plugins/session-caches.client')

      async function prepare(nuxtOptions: any, moduleOptions: any = {}, pwaInstalled = true) {
        ;(nuxtKit.hasNuxtModule as Mock).mockReturnValue(pwaInstalled)
        ;(nuxtKit.addPlugin as Mock).mockClear()
        const mockNuxt = await prepareMockNuxt({ ...moduleOptions }, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'modules:done') {
              callback()
            }
          }),
          options: {
            runtimeConfig: { public: { cwa: {} } },
            alias: {},
            css: [],
            build: { transpile: [] },
            dir: { app: '' },
            sitemap: {},
            ...nuxtOptions,
          },
        })
        const { getContents } = (nuxtKit.addTemplate as Mock).mock.calls.map(([template]) => template).findLast(({ filename }) => filename === 'cwa-options.ts')
        const contents = await getContents({ app: { components: [] } })
        const generated = JSON.parse(contents.split('export const options:CwaRuntimeOptions = ')[1].split('\nexport const')[0])
        const registered = (nuxtKit.addPlugin as Mock).mock.calls.some(([plugin]) => plugin.src === pluginSrc)
        return { mockNuxt, generated, registered }
      }

      afterEach(() => {
        ;(nuxtKit.hasNuxtModule as Mock).mockReturnValue(false)
      })

      test('registers the client plugin with the default cwa-api cache when @vite-pwa/nuxt is installed and enabled', async () => {
        const { mockNuxt, generated } = await prepare({ pwa: {} })

        expect(nuxtKit.hasNuxtModule).toHaveBeenCalledWith('@vite-pwa/nuxt', mockNuxt)
        expect(nuxtKit.addPlugin as Mock).toHaveBeenCalledWith({ src: pluginSrc, mode: 'client' })
        expect(generated.auth).toEqual({ clearCachesOnSessionEnd: ['cwa-api'] })
      })

      test('passes a configured cache list through to the runtime', async () => {
        const { generated, registered } = await prepare({ pwa: {} }, { auth: { clearCachesOnSessionEnd: ['api-a', 'api-b'] } })

        expect(registered).toBe(true)
        expect(generated.auth).toEqual({ clearCachesOnSessionEnd: ['api-a', 'api-b'] })
      })

      test('registers nothing when @vite-pwa/nuxt is not installed', async () => {
        const { generated, registered } = await prepare({}, { auth: { clearCachesOnSessionEnd: ['cwa-api'] } }, false)

        expect(registered).toBe(false)
        expect(generated.auth).toBeUndefined()
      })

      test('registers nothing when the @vite-pwa/nuxt service worker is disabled', async () => {
        const { generated, registered } = await prepare({ pwa: { disable: true } }, { auth: { clearCachesOnSessionEnd: ['cwa-api'] } })

        expect(registered).toBe(false)
        expect(generated.auth).toBeUndefined()
      })

      test('registers nothing when the configured list is empty', async () => {
        const { generated, registered } = await prepare({ pwa: {} }, { auth: { clearCachesOnSessionEnd: [] } })

        expect(registered).toBe(false)
        expect(generated.auth).toBeUndefined()
      })
    })

    test('holds page:loading:end from a plugin that runs in the browser only, after the cwa plugin (#396)', async () => {
      ;(nuxtKit.addPlugin as Mock).mockClear()
      await prepareMockNuxt({}, {
        hook: vi.fn((hookName, callback) => {
          if (hookName === 'modules:done') {
            callback()
          }
        }),
        options: {
          runtimeConfig: { public: { cwa: {} } },
          alias: {},
          css: [],
          build: { transpile: [] },
          dir: { app: '' },
          sitemap: {},
        },
      })
      const sources = (nuxtKit.addPlugin as Mock).mock.calls.map(([plugin]) => plugin.src)
      expect(nuxtKit.addPlugin as Mock).toHaveBeenCalledWith({ src: join('./runtime/plugins/page-loading.client'), mode: 'client' })
      expect(sources.indexOf(join('./runtime/plugins/page-loading.client'))).toBeGreaterThan(sources.indexOf(join('./runtime/plugins/cwa')))
    })

    test('loads the layout the route rules give a page before showing it, from a plugin that runs in the browser only', async () => {
      ;(nuxtKit.addPlugin as Mock).mockClear()
      await prepareMockNuxt({}, {
        hook: vi.fn((hookName, callback) => {
          if (hookName === 'modules:done') {
            callback()
          }
        }),
        options: {
          runtimeConfig: { public: { cwa: {} } },
          alias: {},
          css: [],
          build: { transpile: [] },
          dir: { app: '' },
          sitemap: {},
        },
      })
      expect(nuxtKit.addPlugin as Mock).toHaveBeenCalledWith({ src: join('./runtime/plugins/route-layout.client'), mode: 'client' })
    })

    test('should add template with only the options the app reads at runtime, never server, build or admin settings', async () => {
      const mockOptions = {
        mock: true,
        foo: 'bar',
        storeName: 'cwa',
        pagesDepth: 2,
        sitemapCache: { sharedMaxAge: 60 },
        pageCache: { sharedMaxAge: 30 },
        csp: { scriptSrc: ['https://cdn.example'] },
        admin: { topBar: ['pages'], startInEditMode: true },
        auth: { loginPath: '/sign-in' },
      }
      await prepareMockNuxt(mockOptions, {
        hook: vi.fn((hookName, callback) => {
          if (hookName === 'modules:done') {
            callback()
          }
        }),
        options: {
          runtimeConfig: { public: { cwa: {} } },
          alias: {},
          css: [],
          build: {
            transpile: [],
          },
          dir: { app: '' },
          sitemap: {},
        },
      })

      expect((nuxtKit.addTemplate as Mock)).toHaveBeenCalled()

      const { getContents } = (nuxtKit.addTemplate as Mock).mock.calls
        .map(([template]) => template)
        .findLast(({ filename }) => filename === 'cwa-options.ts')

      const components = [
        {
          filePath: '',
        },
        {
          filePath: 'cwa/components/HtmlContent/HtmlContent.vue',
          pascalName: 'CwaComponentHtmlContent',
        },
        {
          filePath: 'cwa/components/HtmlContent/admin/Tab.vue',
          pascalName: 'CwaComponentHtmlContentAdminTab',
        },
        {
          filePath: 'cwa/components/HtmlContent/admin/GlobalTab.vue',
          pascalName: 'CwaComponentHtmlContentAdminGlobalTab',
          global: true,
        },
        {
          filePath: 'cwa/components/HtmlContent/ui/AltUi.vue',
          pascalName: 'CwaComponentHtmlContentUiAltUi',
          global: true,
        },
      ]

      expect(await getContents({ app: { components } })).toEqual(`import type { CwaRuntimeOptions } from '#cwa/types';
export const options:CwaRuntimeOptions = {
  "storeName": "cwa",
  "staticRender": false,
  "pageCacheEnabled": true
}
export const currentModulePackageInfo:{ version: string, name: string } = {
  "version": "1.0.0",
  "name": "@cwa/nuxt"
}
`)

      expect((nuxtKit.addTypeTemplate as Mock)).toHaveBeenCalled()

      const { filename: tFilename, write, getContents: tGetContents } = (nuxtKit.addTypeTemplate as Mock).mock.calls.map(([template]) => template).findLast(({ filename }) => filename === 'types/cwa.d.ts')

      expect(tFilename).toEqual('types/cwa.d.ts')
      expect(write).toEqual(true)
      expect(await tGetContents()).toEqual(`interface CwaRouteMeta {
  admin?: boolean
  layout?: string
  fetch?: true | {
    iri: string
    manifestPath?: string
  }
}
export * from 'vue-router'
declare module 'vue-router' {
  interface RouteMeta {
    cwa?: CwaRouteMeta
    cwaAdminRole?: string | string[]
  }
}
declare module '#app' {
  interface RuntimeNuxtHooks {
    'cwa:auth:signed-in': (payload: { user: import('#cwa/storage/stores/auth/state').CwaUser, method: import('#cwa/api/auth/auth').CwaSignInMethod }) => void | Promise<void>
    'cwa:auth:signed-out': () => void | Promise<void>
  }
}`)
    })

    test('gives an extension\'s admin pages the building blocks of the built-in lists and dialogs, under public names, so each stays one implementation (#487)', async () => {
      vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({ resolve: vi.fn(path => path), resolvePath: vi.fn() })
      await prepareMockNuxt()

      const added = (nuxtKit.addComponent as Mock).mock.calls.map(([component]) => [component.name, component.filePath])
      expect(added).toEqual(expect.arrayContaining([
        ['CwaAdminListRow', './runtime/templates/components/core/admin/ListRow.vue'],
        ['CwaAdminListCell', './runtime/templates/components/core/admin/ListCell.vue'],
        ['CwaAdminResourceId', './runtime/templates/components/core/admin/ResourceIdDetail.vue'],
      ]))
      expect(nuxtKit.addImports as Mock).toHaveBeenCalledWith({ name: 'useCwaAdminItem', from: './layer/_composables/useCwaAdminItem' })
      expect(nuxtKit.addImportsDir as Mock).toHaveBeenCalledWith('./runtime/composables/public')
    })

    describe('component names constant (#352)', () => {
      const components = [
        { filePath: 'cwa/components/HtmlContent/HtmlContent.vue', pascalName: 'CwaComponentHtmlContent' },
        { filePath: 'cwa/components/HtmlContent/admin/Tab.vue', pascalName: 'CwaComponentHtmlContentAdminTab', global: true },
        { filePath: 'cwa/components/HtmlContent/ui/AltUi.vue', pascalName: 'CwaComponentHtmlContentUiAltUi', global: true },
        { filePath: 'cwa/components/WatchPastConference/WatchPastConference.vue', pascalName: 'CwaComponentWatchPastConference' },
        { filePath: 'cwa/components/WatchPastConference/ConferenceCard.vue', pascalName: 'CwaComponentWatchPastConferenceConferenceCard' },
        { filePath: 'cwa/layouts/Primary.vue', pascalName: 'CwaLayoutPrimary' },
      ]

      async function prepare() {
        const mockNuxt = await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'modules:done') {
              callback()
            }
          }),
        })
        const template = (nuxtKit.addTemplate as Mock).mock.calls
          .map(([template]) => template)
          .find(({ filename }) => filename === 'cwa-component-names.ts')
        return { mockNuxt, template }
      }

      test('generates constants of each <Name>/<Name>.vue\'s short UI names, default first for the component itself, and of the primary\'s and every UI\'s style keys, so an allowedComponents rule is written and type-checked with them', async () => {
        vi.mocked(scanCwaConfigDeclarations).mockReturnValueOnce({
          components: { HtmlContent: { styles: { small: { name: 'Small', classes: 's' }, large: { name: 'Large', classes: 'l' } } } },
          ui: { CwaComponentHtmlContentUiAltUi: { styles: { wide: { name: 'Wide', classes: 'w' }, large: { name: 'Large', classes: 'l' } } } },
          layouts: {},
          pages: {},
        } as never)
        const { template } = await prepare()

        expect(template).toBeDefined()
        expect(template.write).toBe(true)
        expect(await template.getContents({ app: { components } })).toEqual(`export const CwaComponentNames = {
  "HtmlContent": "HtmlContent",
  "WatchPastConference": "WatchPastConference",
  "Form": "Form"
} as const
export type CwaComponentName = typeof CwaComponentNames[keyof typeof CwaComponentNames]
export const CwaComponentUis = {
  "HtmlContent": {
    "default": "default",
    "AltUi": "AltUi"
  },
  "WatchPastConference": {
    "default": "default"
  },
  "Form": {
    "default": "default"
  }
} as const
export type CwaComponentUis = { [Name in CwaComponentName]: typeof CwaComponentUis[Name][keyof typeof CwaComponentUis[Name]] }
export const CwaComponentStyles = {
  "HtmlContent": {
    "small": "small",
    "large": "large",
    "wide": "wide"
  },
  "WatchPastConference": {},
  "Form": {}
} as const
export type CwaComponentStyles = { [Name in CwaComponentName]: typeof CwaComponentStyles[Name][keyof typeof CwaComponentStyles[Name]] }
`)
      })

      test('names the module\'s own Form type, with an app\'s Form/ui variants and their styles, so allowedComponents can name it without a collection IRI (#520)', async () => {
        vi.mocked(scanCwaConfigDeclarations).mockReturnValueOnce({
          components: {},
          ui: { CwaComponentFormUiContact: { styles: { inline: { name: 'Inline', classes: 'i' } } } },
          layouts: {},
          pages: {},
        } as never)
        const { template } = await prepare()
        const withFormVariant = [...components, { filePath: 'cwa/components/Form/ui/Contact.vue', pascalName: 'CwaComponentFormUiContact', global: true }]

        const contents: string = await template.getContents({ app: { components: withFormVariant } })

        expect(contents).toContain(`export const CwaComponentNames = {
  "HtmlContent": "HtmlContent",
  "WatchPastConference": "WatchPastConference",
  "Form": "Form"
} as const`)
        expect(contents).toContain(`  "Form": {
    "default": "default",
    "Contact": "Contact"
  }
} as const
export type CwaComponentUis`)
        expect(contents).toContain(`  "Form": {
    "inline": "inline"
  }
} as const
export type CwaComponentStyles`)
      })

      test('a component with no UIs has only default', async () => {
        const { template } = await prepare()

        const contents: string = await template.getContents({ app: { components: [components[0], components[3]] } })
        expect(contents).toContain(`export const CwaComponentUis = {
  "HtmlContent": {
    "default": "default"
  },
  "WatchPastConference": {
    "default": "default"
  },
  "Form": {
    "default": "default"
  }
} as const`)
      })

      test('a ui/Default.vue is left out of the UIs and the constants and warned about once, since default names the component itself', async () => {
        const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn(), success: vi.fn() }
        vi.spyOn(nuxtKit, 'useLogger').mockReturnValue(logger as any)
        const { template } = await prepare()
        const withDefault = [...components, { filePath: 'cwa/components/HtmlContent/ui/Default.vue', pascalName: 'CwaComponentHtmlContentUiDefault', global: true }]

        const contents: string = await template.getContents({ app: { components: withDefault } })
        await template.getContents({ app: { components: withDefault } })

        expect(contents).toContain(`  "HtmlContent": {
    "default": "default",
    "AltUi": "AltUi"
  },`)
        expect(contents).not.toContain('Default"')
        expect(logger.warn.mock.calls.filter(([message]) => String(message).includes('ui/Default.vue'))).toEqual([[
          '@cwa/nuxt: cwa/components/HtmlContent/ui/Default.vue is not one of HtmlContent\'s UIs, because default is the name of the component itself (HtmlContent/HtmlContent.vue) in allowedComponents. Rename the file.',
        ]])
      })

      test('auto-imports the UI and style constants with the names', async () => {
        await prepare()

        expect(nuxtKit.addImports as Mock).toHaveBeenCalledWith(expect.arrayContaining([
          { name: 'CwaComponentUis', from: '#build/cwa-component-names' },
          { name: 'CwaComponentStyles', from: '#build/cwa-component-names' },
        ]))
      })

      test('is regenerated when a component file changes in dev, since its styles may have', async () => {
        vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({
          resolve: vi.fn((...args: string[]) => join(...args)),
          resolvePath: vi.fn(),
        })
        let watchCallback: ((event: string, path: string) => Promise<void>) | undefined
        await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'builder:watch') {
              watchCallback = callback
            }
          }),
        })

        await watchCallback!('change', 'cwa/components/HtmlContent/HtmlContent.vue')

        const [{ filter }] = (nuxtKit.updateTemplates as Mock).mock.lastCall!
        expect(filter!({ filename: 'cwa-component-names.ts' } as any)).toBe(true)
      })

      test('auto-imports the constant and the type from the generated template', async () => {
        await prepare()

        expect(nuxtKit.addImports as Mock).toHaveBeenCalledWith([
          { name: 'CwaComponentNames', from: '#build/cwa-component-names' },
          { name: 'CwaComponentName', from: '#build/cwa-component-names', type: true },
          { name: 'CwaComponentUis', from: '#build/cwa-component-names' },
          { name: 'CwaComponentStyles', from: '#build/cwa-component-names' },
        ])
      })

      test('is regenerated when a component folder is added or removed in dev', async () => {
        vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({
          resolve: vi.fn((...args: string[]) => join(...args)),
          resolvePath: vi.fn(),
        })
        let watchCallback: ((event: string, path: string) => Promise<void>) | undefined
        await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'builder:watch') {
              watchCallback = callback
            }
          }),
        })

        await watchCallback!('add', 'cwa/components/NewThing/NewThing.vue')

        const [{ filter }] = (nuxtKit.updateTemplates as Mock).mock.lastCall!
        expect(filter!({ filename: 'cwa-component-names.ts' } as any)).toBe(true)
      })
    })

    describe('admin resources template (#461)', () => {
      const components = [
        { filePath: 'cwa/components/HtmlContent/HtmlContent.vue', pascalName: 'CwaComponentHtmlContent' },
        { filePath: 'cwa/components/Hero/Hero.vue', pascalName: 'CwaComponentHero' },
      ]
      const declarations = {
        components: { HtmlContent: { name: 'Body text', description: 'Text', icon: 'rich-text' as const, group: 'Text', image: '/body.webp' } },
        ui: {},
        layouts: {},
        pages: {},
      }

      afterEach(() => {
        vi.mocked(scanCwaConfigDeclarations).mockReset()
        vi.mocked(scanCwaConfigDeclarations).mockImplementation(() => ({ components: {}, ui: {}, layouts: {}, pages: {} }))
      })

      async function prepare() {
        await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'modules:done') {
              callback()
            }
          }),
        })
        const templates = (nuxtKit.addTemplate as Mock).mock.calls.map(([template]) => template)
        return {
          admin: templates.find(({ filename }) => filename === 'cwa-admin-resources.ts'),
          config: templates.find(({ filename }) => filename === 'cwa-config.ts'),
        }
      }

      test('holds the description, icon, group and image a component declares in defineCwaConfig, and the resources config never does', async () => {
        vi.mocked(scanCwaConfigDeclarations).mockReturnValue(declarations)
        const { admin, config } = await prepare()

        expect(admin.write).toBe(true)
        const adminSource = await admin.getContents({ app: { components } })
        expect(adminSource).toContain('"HtmlContent": { icon: "lucide:letter-text", group: "Text", description: "Text", descriptionHtml: "<p>Text</p>", image: "/body.webp" }')
        expect(adminSource).toContain('data-cwa-admin-icon')
        expect(adminSource).toContain('"Form": { description: "A form from the API, shown as a list of its text fields unless a UI variant lays it out.", descriptionHtml: "<p>A form from the API, shown as a list of its text fields unless a UI variant lays it out.</p>" }')
        expect(adminSource).toMatch(/"ComponentPosition": \{ description: "Dynamic components [^"<]+ below\.", descriptionHtml: "<p>Dynamic components [^"]+<\/p><p>You must [^"]+<\/p>" \}/)

        const configSource = await config.getContents({ app: { components } })
        expect(configSource).toContain('"name": "Body text"')
        expect(configSource).not.toContain('"description"')
        expect(configSource).not.toContain('"icon"')
        expect(configSource).not.toContain('"group"')
        expect(configSource).not.toContain('/body.webp')
      })

      test('imports a component folder\'s preview.webp when no image is configured', async () => {
        const fs = await import('node:fs')
        vi.mocked(fs.statSync).mockImplementation(((file: string) => ({
          isDirectory: () => !file.endsWith('.webp'),
          isFile: () => file.endsWith(join('Hero', 'preview.webp')),
        })) as any)
        const { admin } = await prepare()

        const adminSource = await admin.getContents({ app: { components } })
        vi.mocked(fs.statSync).mockImplementation((() => ({ isDirectory: () => true })) as any)

        expect(adminSource).toContain(`import preview0 from ${JSON.stringify(join('cwa/components/Hero', 'preview.webp'))}`)
        expect(adminSource).toContain('"Hero": { image: preview0 }')
        expect(adminSource).not.toContain(join('HtmlContent', 'preview.webp'))
      })

      test('inlines a component folder\'s icon.svg when no icon is configured', async () => {
        const fs = await import('node:fs')
        const actual = await vi.importActual<typeof import('node:fs')>('node:fs')
        const iconFile = join('cwa/components/Hero', 'icon.svg')
        vi.mocked(fs.statSync).mockImplementation(((file: string) => ({
          isDirectory: () => !file.endsWith('.svg') && !file.endsWith('.webp'),
          isFile: () => file.endsWith(iconFile),
        })) as any)
        vi.mocked(fs.readFileSync).mockImplementation(((file: string, encoding: BufferEncoding) => file.endsWith('@iconify-json/lucide/icons.json')
          ? actual.readFileSync(file, encoding)
          : file.endsWith(iconFile) ? '<svg viewBox="0 0 10 10"><path d="M0 0h10"/></svg>' : '{ "name": "@cwa/nuxt", "version": "1.0.0" }') as any)
        const { admin } = await prepare()

        const adminSource = await admin.getContents({ app: { components } })
        vi.mocked(fs.statSync).mockImplementation((() => ({ isDirectory: () => true })) as any)
        vi.mocked(fs.readFileSync).mockImplementation(((file: string, encoding: BufferEncoding) => file.endsWith('@iconify-json/lucide/icons.json') ? actual.readFileSync(file, encoding) : '{ "name": "@cwa/nuxt", "version": "1.0.0" }') as any)

        expect(adminSource).toContain('"Hero": { icon: "file:Hero" }')
        expect(adminSource).toContain('<path d=\\"M0 0h10\\"/>')
        expect(fs.readFileSync).toHaveBeenCalledWith(expect.stringMatching(/cwa\/components\/Hero\/icon\.svg$/), 'utf8')
      })

      test('generates the Lucide icon names as a type for the app and its nuxt.config', async () => {
        await prepare()

        const call = (nuxtKit.addTypeTemplate as Mock).mock.calls.find(([{ filename }]) => filename === 'types/cwa-lucide-icons.d.ts')
        expect(call![1]).toEqual({ nuxt: true, node: true })
        expect(call![0].write).toBe(true)
        expect(await call![0].getContents()).toContain('"map-pin": true')
      })

      test('is regenerated when a file is added to or removed from a component folder in dev', async () => {
        vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({
          resolve: vi.fn((...args: string[]) => join(...args)),
          resolvePath: vi.fn(),
        })
        let watchCallback: ((event: string, path: string) => Promise<void>) | undefined
        await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'builder:watch') {
              watchCallback = callback
            }
          }),
        })

        await watchCallback!('add', 'cwa/components/Hero/preview.webp')

        const [{ filter }] = (nuxtKit.updateTemplates as Mock).mock.lastCall!
        expect(filter!({ filename: 'cwa-admin-resources.ts' } as any)).toBe(true)
      })

      test('is regenerated when an SVG in a component folder changes in dev, and nothing else is', async () => {
        vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({
          resolve: vi.fn((...args: string[]) => join(...args)),
          resolvePath: vi.fn(),
        })
        let watchCallback: ((event: string, path: string) => Promise<void>) | undefined
        await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'builder:watch') {
              watchCallback = callback
            }
          }),
        })
        ;(nuxtKit.updateTemplates as Mock).mockClear()

        await watchCallback!('change', 'cwa/components/Hero/icon.svg')

        const [{ filter }] = (nuxtKit.updateTemplates as Mock).mock.lastCall!
        expect(filter!({ filename: 'cwa-admin-resources.ts' } as any)).toBe(true)
        expect(filter!({ filename: 'cwa-options.ts' } as any)).toBe(false)

        ;(nuxtKit.updateTemplates as Mock).mockClear()
        await watchCallback!('change', 'assets/logo.svg')
        expect(nuxtKit.updateTemplates).not.toHaveBeenCalled()
      })
    })

    describe('page cache warm route', () => {
      const warmHandler = {
        route: '/_cwa/page-cache/warm',
        method: 'post',
        handler: expect.stringMatching(/runtime\/server\/cwa-page-cache-warm\.post$/),
      }

      async function prepare(moduleOptions: any = {}, runtimeConfig: any = { public: { cwa: {} } }) {
        ;(nuxtKit.addServerHandler as Mock).mockClear()
        return prepareMockNuxt({ ...moduleOptions }, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'modules:done') {
              callback()
            }
          }),
          options: {
            runtimeConfig,
            alias: {},
            css: [],
            build: { transpile: [] },
            dir: { app: '' },
            sitemap: {},
          },
        })
      }

      test('registers the warm route when the page cache is enabled', async () => {
        await prepare()

        expect(nuxtKit.addServerHandler as Mock).toHaveBeenCalledWith(warmHandler)
      })

      test('does not register the warm route when the page cache is disabled', async () => {
        await prepare({ pageCache: { enabled: false } })

        expect(nuxtKit.addServerHandler as Mock).not.toHaveBeenCalledWith(warmHandler)
      })

      test('adds private runtime config defaults so each setting can be overridden per environment', async () => {
        const mockNuxt = await prepare()

        expect(mockNuxt.options.runtimeConfig.cwa).toEqual({
          apiUrl: '',
          pageCacheWarm: { concurrency: 3, timeout: 30000, origin: '' },
          readiness: { path: '/_/health', timeout: 2000 },
          sitemapCache: { sharedMaxAge: 600, staleWhileRevalidate: 0 },
          csp: { scriptSrc: [], edgeNonce: true, reportOnly: false },
        })
        expect(mockNuxt.options.runtimeConfig.public.cwa).not.toHaveProperty('pageCacheWarm')
      })

      test('registers the readiness route whether or not the page cache is enabled', async () => {
        const readinessHandler = {
          route: '/_cwa/readiness',
          handler: expect.stringMatching(/runtime\/server\/cwa-readiness\.get$/),
        }
        await prepare()
        expect(nuxtKit.addServerHandler as Mock).toHaveBeenCalledWith(readinessHandler)

        await prepare({ pageCache: { enabled: false } })
        expect(nuxtKit.addServerHandler as Mock).toHaveBeenCalledWith(readinessHandler)
      })

      test('adds the readiness defaults whether or not the page cache is enabled', async () => {
        const mockNuxt = await prepare({ pageCache: { enabled: false } })

        expect(mockNuxt.options.runtimeConfig.cwa).toEqual({
          apiUrl: '',
          readiness: { path: '/_/health', timeout: 2000 },
          sitemapCache: { sharedMaxAge: 600, staleWhileRevalidate: 0 },
          csp: { scriptSrc: [], edgeNonce: true, reportOnly: false },
        })
      })

      test('registers the sitemap cache plugin whether or not the page cache is enabled', async () => {
        const sitemapPlugin = expect.stringMatching(/runtime\/server\/sitemap-cache-plugin$/)

        ;(nuxtKit.addServerPlugin as Mock).mockClear()
        await prepare()
        expect(nuxtKit.addServerPlugin as Mock).toHaveBeenCalledWith(sitemapPlugin)

        ;(nuxtKit.addServerPlugin as Mock).mockClear()
        await prepare({ pageCache: { enabled: false } })
        expect(nuxtKit.addServerPlugin as Mock).toHaveBeenCalledWith(sitemapPlugin)
        expect(nuxtKit.addServerPlugin as Mock).not.toHaveBeenCalledWith(expect.stringMatching(/runtime\/server\/page-cache-plugin$/))
      })

      test('puts the sitemap cache settings in private runtime config, so each can be overridden per environment', async () => {
        const mockNuxt = await prepare({ sitemapCache: { sharedMaxAge: 60 } })

        expect(mockNuxt.options.runtimeConfig.cwa.sitemapCache).toEqual({ sharedMaxAge: 60, staleWhileRevalidate: 0 })
        expect(mockNuxt.options.runtimeConfig.public.cwa).not.toHaveProperty('sitemapCache')
        const { lastCall: [{ getContents }] } = (nuxtKit.addServerTemplate as Mock).mock
        expect(getContents()).not.toContain('sitemapCache')
      })

      test('gives the server render the page cache settings in their own template, and the browser only whether it is on', async () => {
        await prepare({ pageCache: { sharedMaxAge: 45, staleWhileRevalidate: 15 } })
        const templates = (nuxtKit.addTemplate as Mock).mock.calls.map(([template]) => template)

        expect(templates.findLast(({ filename }) => filename === 'cwa-render-options.ts').getContents()).toBe(`import type { CwaModuleOptions } from '#cwa/types'
export const pageCache: CwaModuleOptions['pageCache'] = {
  "sharedMaxAge": 45,
  "staleWhileRevalidate": 15
}
`)
        const runtimeOptions: string = templates.findLast(({ filename }) => filename === 'cwa-options.ts').getContents()
        expect(runtimeOptions).toContain('"pageCacheEnabled": true')
        expect(runtimeOptions).not.toContain('sharedMaxAge')
      })

      test('tells the browser the page cache is off, and adds no render options, when the app turns it off', async () => {
        ;(nuxtKit.addTemplate as Mock).mockClear()
        await prepare({ pageCache: { enabled: false } })
        const templates = (nuxtKit.addTemplate as Mock).mock.calls.map(([template]) => template)

        expect(templates.findLast(({ filename }) => filename === 'cwa-options.ts').getContents()).toContain('"pageCacheEnabled": false')
        expect(templates.some(({ filename }) => filename === 'cwa-render-options.ts')).toBe(false)
      })

      test('keeps warm settings the app has configured', async () => {
        const mockNuxt = await prepare({}, { public: { cwa: {} }, cwa: { pageCacheWarm: { concurrency: 5, origin: 'http://caddy' } } })

        expect(mockNuxt.options.runtimeConfig.cwa.pageCacheWarm).toEqual({ concurrency: 5, timeout: 30000, origin: 'http://caddy' })
      })
    })

    describe('script content security policy (#732)', () => {
      const cspPlugin = expect.stringMatching(/runtime\/server\/script-csp-plugin$/)

      async function prepare(moduleOptions: any = {}, nuxtOptions: any = {}) {
        ;(nuxtKit.addServerPlugin as Mock).mockClear()
        ;(nuxtKit.addTemplate as Mock).mockClear()
        return prepareMockNuxt({ ...moduleOptions }, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'modules:done') {
              callback()
            }
          }),
          options: {
            runtimeConfig: { public: { cwa: {} } },
            alias: {},
            css: [],
            build: { transpile: [] },
            dir: { app: '' },
            sitemap: {},
            ...nuxtOptions,
          },
        })
      }

      function cwaOptionsTemplate() {
        const { calls } = (nuxtKit.addTemplate as Mock).mock
        return calls.find(([template]) => template.filename === 'cwa-options.ts')![0].getContents()
      }

      test('sends the policy from a production build, with no sources of the site\'s own by default', async () => {
        const mockNuxt = await prepare()

        expect(nuxtKit.addServerPlugin as Mock).toHaveBeenCalledWith(cspPlugin)
        expect(mockNuxt.options.runtimeConfig.cwa.csp).toEqual({ scriptSrc: [], edgeNonce: true, reportOnly: false })
      })

      test('passes the site\'s edgeNonce and reportOnly to the server (#755)', async () => {
        const mockNuxt = await prepare({ csp: { scriptSrc: ['https://a.example'], edgeNonce: false, reportOnly: true } })

        expect(mockNuxt.options.runtimeConfig.cwa.csp).toEqual({ scriptSrc: ['https://a.example'], edgeNonce: false, reportOnly: true })
      })

      test('does not send it under nuxt dev, where Vite injects its own scripts', async () => {
        const mockNuxt = await prepare({}, { dev: true })

        expect(nuxtKit.addServerPlugin as Mock).not.toHaveBeenCalledWith(cspPlugin)
        expect(mockNuxt.options.runtimeConfig.cwa.csp).toBeUndefined()
      })

      test('does not send it when the site turns it off to send its own policy', async () => {
        const mockNuxt = await prepare({ csp: false })

        expect(nuxtKit.addServerPlugin as Mock).not.toHaveBeenCalledWith(cspPlugin)
        expect(mockNuxt.options.runtimeConfig.cwa.csp).toBeUndefined()
      })

      test('passes the site\'s script sources to the server through the private runtime config only', async () => {
        const mockNuxt = await prepare({ csp: { scriptSrc: ['https://analytics.example'] } })

        expect(mockNuxt.options.runtimeConfig.cwa.csp).toEqual({ scriptSrc: ['https://analytics.example'], edgeNonce: true, reportOnly: false })
        expect(mockNuxt.options.runtimeConfig.public.cwa.csp).toBeUndefined()
        expect(cwaOptionsTemplate()).not.toContain('analytics.example')
      })
    })

    describe('api url runtime config (#345)', () => {
      async function prepare(moduleOptions: any = {}, runtimeConfig: any = { public: { cwa: {} } }) {
        return prepareMockNuxt({ ...moduleOptions }, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'modules:done') {
              callback()
            }
          }),
          options: {
            runtimeConfig,
            alias: {},
            css: [],
            build: { transpile: [] },
            dir: { app: '' },
            sitemap: {},
          },
        })
      }

      test('declares the public keys so an app that sets neither still honours the environment variables', async () => {
        const mockNuxt = await prepare({}, { public: {} })

        expect(mockNuxt.options.runtimeConfig.public.cwa).toEqual({ apiUrl: '', apiUrlBrowser: '' })
      })

      test('keeps the public values an app has configured', async () => {
        const mockNuxt = await prepare({}, { public: { cwa: { apiUrlBrowser: 'https://www.example.com/_api' } } })

        expect(mockNuxt.options.runtimeConfig.public.cwa).toEqual({ apiUrl: '', apiUrlBrowser: 'https://www.example.com/_api' })
      })

      test('declares the private key whether or not the page cache is enabled', async () => {
        const mockNuxt = await prepare({ pageCache: { enabled: false } })

        expect(mockNuxt.options.runtimeConfig.cwa.apiUrl).toBe('')
      })

      test('keeps the private value an app has configured', async () => {
        const mockNuxt = await prepare({}, { public: { cwa: {} }, cwa: { apiUrl: 'http://php/_api' } })

        expect(mockNuxt.options.runtimeConfig.cwa.apiUrl).toBe('http://php/_api')
      })

      test('does not publish the private key to the browser', async () => {
        const mockNuxt = await prepare({}, { public: { cwa: {} }, cwa: { apiUrl: 'http://php/_api' } })

        expect(mockNuxt.options.runtimeConfig.public.cwa).toEqual({ apiUrl: '', apiUrlBrowser: '' })
      })
    })

    describe('component group declarations (#360)', () => {
      const components = [
        { filePath: 'cwa/components/HeroSection/HeroSection.vue', pascalName: 'CwaComponentHeroSection' },
        { filePath: 'cwa/components/HeroSection/ui/Wide.vue', pascalName: 'CwaComponentHeroSectionUiWide' },
        { filePath: 'cwa/components/HeroSection/admin/Tab.vue', pascalName: 'CwaComponentHeroSectionAdminTab' },
        { filePath: 'cwa/components/HeroSection/Helper.vue', pascalName: 'CwaComponentHeroSectionHelper' },
        { filePath: 'cwa/layouts/primary.vue', pascalName: 'CwaLayoutPrimary' },
        { filePath: 'cwa/pages/PrimaryPageTemplate.vue', pascalName: 'CwaPagePrimaryPageTemplate' },
        { filePath: 'cwa/pages/admin/PageTab.vue', pascalName: 'CwaPageAdminPageTab' },
        { filePath: 'components/HeaderMenuLinks.vue', pascalName: 'HeaderMenuLinks' },
      ]

      async function prepare(alias: Record<string, string> = {}) {
        await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'modules:done') {
              callback()
            }
          }),
          options: { srcDir: 'app', sitemap: {}, runtimeConfig: { public: { cwa: {} } }, alias, css: [], build: { transpile: [] }, dir: { app: '' } },
        })
        return (nuxtKit.addTemplate as Mock).mock.calls
          .map(([template]) => template)
          .filter(({ filename }) => filename === 'cwa-component-group-declarations.ts')
          .at(-1)
      }

      test('writes the scanned declarations to a typed template', async () => {
        vi.mocked(scanComponentGroupDeclarations).mockReturnValueOnce({ CwaLayoutPrimary: [{ reference: 'top', location: 'layout' }] })
        const template = await prepare()

        expect(template.write).toBe(true)
        expect(await template.getContents({ app: { components } })).toEqual(`import type { ComponentGroupDeclarations } from '#cwa/admin/components/stranded-component-groups'
export const componentGroupDeclarations: ComponentGroupDeclarations = {
  "CwaLayoutPrimary": [
    {
      "reference": "top",
      "location": "layout"
    }
  ]
}
`)
      })

      test('scans the CWA layouts, pages, components and their ui variants as templates, through every registered component', async () => {
        const template = await prepare()
        await template.getContents({ app: { components } })

        const [scanOptions] = vi.mocked(scanComponentGroupDeclarations).mock.lastCall!
        expect(scanOptions.templates.map(({ pascalName }) => pascalName)).toEqual([
          'CwaComponentHeroSection',
          'CwaComponentHeroSectionUiWide',
          'CwaLayoutPrimary',
          'CwaPagePrimaryPageTemplate',
        ])
        expect(scanOptions.components).toBe(components)
        expect(scanOptions.componentGroupFile).toMatch(/runtime\/templates\/components\/main\/ComponentGroup\.vue$/)
      })

      test('resolves aliased and relative imports, and nothing else', async () => {
        const template = await prepare({ '~': '/site/app' })
        await template.getContents({ app: { components } })

        const [{ resolveImport }] = vi.mocked(scanComponentGroupDeclarations).mock.lastCall!
        expect(resolveImport('~/layouts/static.vue', '/site/app/cwa/layouts/primary.vue')).toBe('/site/app/layouts/static.vue')
        expect(resolveImport('../../../components/Editor.vue', '/site/app/cwa/components/Html/Html.vue')).toBe('/site/app/components/Editor.vue')
        expect(resolveImport('lightgallery/vue', '/site/app/cwa/components/Gallery/Gallery.vue')).toBeUndefined()
      })

      test('warns once per file and reason that switches stranded-group reporting off, naming both (#367)', async () => {
        const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn(), success: vi.fn() }
        vi.spyOn(nuxtKit, 'useLogger').mockReturnValue(logger as any)
        vi.mocked(scanComponentGroupDeclarations).mockImplementation(({ onUncheckable }) => {
          onUncheckable?.('/site/app/components/GroupWrapper.vue', 'binds reference at a location that cannot be classified')
          return {}
        })
        const template = await prepare()
        await template.getContents({ app: { components } })
        await template.getContents({ app: { components } })

        const warnings = logger.warn.mock.calls.map(([message]) => message).filter(message => message.includes('GroupWrapper.vue'))
        expect(warnings).toHaveLength(1)
        expect(warnings[0]).toContain('stranded component group')
        expect(warnings[0]).toContain('binds reference at a location that cannot be classified')
        vi.mocked(scanComponentGroupDeclarations).mockImplementation(() => ({}))
      })

      test('is not auto-imported', async () => {
        await prepare()

        const imported = vi.mocked(nuxtKit.addImports).mock.calls.flatMap(([imports]) => [imports].flat())
        expect(imported.some(({ from }) => from === '#build/cwa-component-group-declarations')).toBe(false)
      })

      test('is regenerated when any Vue file is added, changed or removed in dev, and only then', async () => {
        vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({
          resolve: vi.fn((...args: string[]) => join(...args)),
          resolvePath: vi.fn(),
        })
        let watchCallback: ((event: string, path: string) => Promise<void>) | undefined
        await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'builder:watch') {
              watchCallback = callback
            }
          }),
        })
        const regenerates = async (event: string, path: string) => {
          vi.mocked(nuxtKit.updateTemplates).mockClear()
          await watchCallback!(event, path)
          const call = vi.mocked(nuxtKit.updateTemplates).mock.lastCall
          return !!call?.[0]?.filter?.({ filename: 'cwa-component-group-declarations.ts' } as any)
        }

        expect(await regenerates('change', 'components/HeaderMenuLinks.vue')).toBe(true)
        expect(await regenerates('add', 'layouts/static.vue')).toBe(true)
        expect(await regenerates('unlink', 'cwa/components/Hero/Hero.vue')).toBe(true)
        expect(await regenerates('change', 'composables/useThing.ts')).toBe(false)
        expect(await regenerates('addDir', 'components/new')).toBe(false)
      })

      test('a changed Vue file outside the CWA components does not regenerate the other CWA templates', async () => {
        vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({
          resolve: vi.fn((...args: string[]) => join(...args)),
          resolvePath: vi.fn(),
        })
        let watchCallback: ((event: string, path: string) => Promise<void>) | undefined
        await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'builder:watch') {
              watchCallback = callback
            }
          }),
        })
        vi.mocked(nuxtKit.updateTemplates).mockClear()

        await watchCallback!('change', 'cwa/components/Hero/Hero.vue')

        const [{ filter }] = vi.mocked(nuxtKit.updateTemplates).mock.lastCall!
        expect(filter!({ filename: 'cwa-options.ts' } as any)).toBe(false)
      })
    })

    describe('SFC config from defineCwaConfig (#453)', () => {
      const components = [
        { filePath: 'cwa/components/HtmlContent/HtmlContent.vue', pascalName: 'CwaComponentHtmlContent' },
        { filePath: 'cwa/components/HtmlContent/admin/GlobalTab.vue', pascalName: 'CwaComponentHtmlContentAdminGlobalTab', global: true },
        { filePath: 'cwa/components/HtmlContent/ui/AltUi.vue', pascalName: 'CwaComponentHtmlContentUiAltUi', global: true },
        { filePath: 'cwa/components/Image/Image.vue', pascalName: 'CwaComponentImage' },
        { filePath: 'cwa/layouts/primary.vue', pascalName: 'CwaLayoutPrimary' },
        { filePath: 'cwa/pages/PrimaryPageTemplate.vue', pascalName: 'CwaPagePrimaryPageTemplate' },
        { filePath: 'cwa/pages/admin/PageTab.vue', pascalName: 'CwaPageAdminPageTab' },
        { filePath: 'components/HeaderMenuLinks.vue', pascalName: 'HeaderMenuLinks' },
      ]

      const declarations = {
        components: {
          HtmlContent: {
            name: 'Body Text',
            description: '<p>Rich text</p>',
            defaultData: { html: '<p>New</p>' },
            allowMultiple: true,
            styles: { 'black-bg': { label: 'Black Background', classes: 'bg-black' } },
          },
        },
        ui: {
          CwaComponentHtmlContentUiAltUi: { styles: { tall: { label: 'Tall', classes: 'h-screen' } } },
        },
        layouts: {
          Primary: { name: 'Primary Layout', styles: { blue: { label: 'Blue', classes: 'bg-blue-600' } } },
        },
        pages: {
          PrimaryPageTemplate: { name: 'Primary Page' },
        },
      }

      async function prepare() {
        await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'modules:done') {
              callback()
            }
          }),
        })
        const templates = (nuxtKit.addTemplate as Mock).mock.calls.map(([template]) => template)
        return (filename: string) => templates.findLast(template => template.filename === filename)
      }

      afterEach(() => {
        vi.mocked(scanCwaConfigDeclarations).mockReset()
        vi.mocked(scanCwaConfigDeclarations).mockImplementation(() => ({ components: {}, ui: {}, layouts: {}, pages: {} }))
      })

      test('the generated resources config combines the SFC config with the automatic name and the managerTabs and ui found in the folders', async () => {
        vi.mocked(scanCwaConfigDeclarations).mockReturnValue(declarations)
        const template = (await prepare())('cwa-config.ts')

        expect(template.write).toBe(true)
        expect(await template.getContents({ app: { components } })).toEqual(`import type { CwaResourcesMeta, CwaTemplateConfig, CwaUiVariantConfig } from '#cwa/types'
export const resourcesConfig: CwaResourcesMeta = {
  "ComponentPosition": {
    "name": "Position",
    "instantAdd": true
  },
  "ComponentGroup": {
    "name": "Group"
  },
  "Form": {
    "name": "Form",
    "managerTabs": [],
    "ui": []
  },
  "HtmlContent": {
    "name": "Body Text",
    "managerTabs": [
      "CwaComponentHtmlContentAdminGlobalTab"
    ],
    "ui": [
      "CwaComponentHtmlContentUiAltUi"
    ],
    "defaultData": {
      "html": "<p>New</p>"
    },
    "allowMultiple": true,
    "styles": {
      "black-bg": {
        "label": "Black Background",
        "classes": "bg-black"
      }
    }
  },
  "Image": {
    "name": "Image",
    "managerTabs": [],
    "ui": []
  }
}
export const uiConfig: Record<string, CwaUiVariantConfig> = {
  "CwaComponentHtmlContentUiAltUi": {
    "styles": {
      "tall": {
        "label": "Tall",
        "classes": "h-screen"
      }
    }
  }
}
export const layoutsConfig: Record<string, CwaTemplateConfig> = {
  "Primary": {
    "name": "Primary Layout",
    "styles": {
      "blue": {
        "label": "Blue",
        "classes": "bg-blue-600"
      }
    }
  }
}
export const pagesConfig: Record<string, CwaTemplateConfig> = {
  "PrimaryPageTemplate": {
    "name": "Primary Page"
  }
}
`)
      })

      test('scans the CWA layouts, pages, components and their ui variants', async () => {
        const template = (await prepare())('cwa-config.ts')
        await template.getContents({ app: { components } })

        const [scanOptions] = vi.mocked(scanCwaConfigDeclarations).mock.lastCall!
        expect(scanOptions.templates.map(({ pascalName }) => pascalName)).toEqual([
          'CwaComponentHtmlContent',
          'CwaComponentHtmlContentUiAltUi',
          'CwaComponentImage',
          'CwaLayoutPrimary',
          'CwaPagePrimaryPageTemplate',
        ])
      })

      test('styles go into their own template, keyed by the component that renders them, without names, descriptions or default data', async () => {
        vi.mocked(scanCwaConfigDeclarations).mockReturnValue(declarations)
        const template = (await prepare())('cwa-styles.ts')

        expect(template.write).toBe(true)
        expect(await template.getContents({ app: { components } })).toEqual(`import type { CwaStyleClasses } from '#cwa/types'
export const styleClasses: CwaStyleClasses = {
  "CwaComponentHtmlContent": {
    "black-bg": "bg-black"
  },
  "CwaComponentHtmlContentUiAltUi": {
    "tall": "h-screen"
  },
  "CwaLayoutPrimary": {
    "blue": "bg-blue-600"
  }
}
`)
      })

      test('the module options template no longer carries resources, layouts or pages', async () => {
        vi.mocked(scanCwaConfigDeclarations).mockReturnValue(declarations)
        const template = (await prepare())('cwa-options.ts')

        const contents = await template.getContents({ app: { components } })
        expect(contents).not.toContain('Rich text')
        expect(contents).not.toContain('"resources"')
      })

      describe('one template cycle', () => {
        const CONFIG_TEMPLATES = ['cwa-config.ts', 'cwa-styles.ts', 'cwa-admin-resources.ts', 'cwa-component-names.ts']

        async function prepareCycle() {
          const hooks: Record<string, () => void> = {}
          await prepareMockNuxt({}, {
            hook: vi.fn((hookName, callback) => {
              hooks[hookName] = callback
              hookName === 'modules:done' && callback()
            }),
          })
          const templates = (nuxtKit.addTemplate as Mock).mock.calls.map(([template]) => template)
          const generate = async (app: { components: unknown[] }) => {
            for (const filename of CONFIG_TEMPLATES) {
              await templates.findLast(template => template.filename === filename).getContents({ app })
            }
          }
          return { generate, startCycle: () => hooks['app:templates']!() }
        }

        test('resolves the SFC config once for every template that reads it', async () => {
          vi.mocked(scanCwaConfigDeclarations).mockReturnValue(declarations)
          const { generate } = await prepareCycle()
          vi.mocked(scanCwaConfigDeclarations).mockClear()

          await generate({ components })

          expect(scanCwaConfigDeclarations).toHaveBeenCalledOnce()
        })

        test('resolves it again in the next cycle, since an edited file keeps the same components list in dev', async () => {
          vi.mocked(scanCwaConfigDeclarations).mockReturnValue(declarations)
          const { generate, startCycle } = await prepareCycle()
          const app = { components }
          await generate(app)
          vi.mocked(scanCwaConfigDeclarations).mockClear()

          startCycle()
          await generate(app)

          expect(scanCwaConfigDeclarations).toHaveBeenCalledOnce()
        })

        test('resolves it again for another components list in the same cycle', async () => {
          vi.mocked(scanCwaConfigDeclarations).mockReturnValue(declarations)
          const { generate } = await prepareCycle()
          vi.mocked(scanCwaConfigDeclarations).mockClear()

          await generate({ components })
          await generate({ components: [...components] })

          expect(scanCwaConfigDeclarations).toHaveBeenCalledTimes(2)
        })

        test('the config and stranded group scans read each file through one shared reader, new in each cycle', async () => {
          const { generate, startCycle } = await prepareCycle()
          const groupTemplate = (nuxtKit.addTemplate as Mock).mock.calls.map(([template]) => template).findLast(template => template.filename === 'cwa-component-group-declarations.ts')
          const readers = () => [vi.mocked(scanCwaConfigDeclarations).mock.lastCall![0].readSfc, vi.mocked(scanComponentGroupDeclarations).mock.lastCall![0].readSfc]

          await generate({ components })
          await groupTemplate.getContents({ app: { components } })
          const [configReader, groupReader] = readers()
          startCycle()
          await generate({ components })
          await groupTemplate.getContents({ app: { components } })

          expect(groupReader).toBe(configReader)
          expect(readers()[0]).not.toBe(configReader)
          expect(readers()[1]).toBe(readers()[0])
        })
      })

      test('warns once per file and reason that its config is ignored, naming both', async () => {
        const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn(), success: vi.fn() }
        vi.spyOn(nuxtKit, 'useLogger').mockReturnValue(logger as any)
        vi.mocked(scanCwaConfigDeclarations).mockImplementation(({ onUncheckable }) => {
          onUncheckable?.('/site/app/cwa/components/Hero/Hero.vue', 'uses a spread in defineCwaConfig')
          return { components: {}, ui: {}, layouts: {}, pages: {} }
        })
        const find = await prepare()
        await find('cwa-config.ts').getContents({ app: { components } })
        await find('cwa-styles.ts').getContents({ app: { components } })

        const warnings = logger.warn.mock.calls.map(([message]) => message).filter(message => message.includes('Hero.vue'))
        expect(warnings).toHaveLength(1)
        expect(warnings[0]).toContain('uses a spread in defineCwaConfig')
        expect(warnings[0]).toContain('is ignored')
      })

      test('editing a .vue under app/cwa in dev regenerates the config, styles and admin resources, and nothing else does', async () => {
        vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({
          resolve: vi.fn((...args: string[]) => join(...args)),
          resolvePath: vi.fn(),
        })
        let watchCallback: ((event: string, path: string) => Promise<void>) | undefined
        await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'builder:watch') {
              watchCallback = callback
            }
          }),
        })
        const regenerates = async (event: string, path: string) => {
          vi.mocked(nuxtKit.updateTemplates).mockClear()
          await watchCallback!(event, path)
          const call = vi.mocked(nuxtKit.updateTemplates).mock.lastCall
          return ['cwa-config.ts', 'cwa-styles.ts', 'cwa-admin-resources.ts'].map(filename => !!call?.[0]?.filter?.({ filename } as any))
        }

        expect(await regenerates('change', 'cwa/components/Hero/Hero.vue')).toEqual([true, true, true])
        expect(await regenerates('change', 'cwa/layouts/primary.vue')).toEqual([true, true, true])
        expect(await regenerates('add', 'cwa/pages/Landing.vue')).toEqual([true, true, true])
        expect(await regenerates('unlink', 'cwa/components/Hero/admin/Tab.vue')).toEqual([true, true, true])
        expect(await regenerates('change', 'components/HeaderMenuLinks.vue')).toEqual([false, false, false])
        expect(await regenerates('change', 'cwa/components/Hero/useHero.ts')).toEqual([false, false, false])
      })

      function generated(contents: string) {
        return Object.fromEntries([...contents.matchAll(/^export const (\w+): [^=]+ = (.*?)(?=^export |(?![\s\S]))/gms)]
          .map(([, name, json]) => [name, JSON.parse(json!)]))
      }

      async function generate(templateComponents: { filePath: string, pascalName: string, global?: boolean }[]) {
        const find = await prepare()
        return {
          ...generated(await find('cwa-config.ts').getContents({ app: { components: templateComponents } })),
          ...generated(await find('cwa-styles.ts').getContents({ app: { components: templateComponents } })),
        }
      }

      describe('UI variant styles', () => {
        const heroComponents = [
          { filePath: 'cwa/components/Hero/Hero.vue', pascalName: 'CwaComponentHero' },
          { filePath: 'cwa/components/Hero/ui/Plain.vue', pascalName: 'CwaComponentHeroUiPlain', global: true },
          { filePath: 'cwa/components/Hero/ui/Unconfigured.vue', pascalName: 'CwaComponentHeroUiUnconfigured', global: true },
          { filePath: 'cwa/components/Hero/ui/Tall.vue', pascalName: 'CwaComponentHeroUiTall', global: true },
        ]
        const heroStyles = {
          bordered: { label: 'Bordered', classes: 'border' },
          rounded: { label: 'Rounded', classes: 'rounded' },
        }

        beforeEach(() => {
          vi.mocked(scanCwaConfigDeclarations).mockReturnValue({
            components: { Hero: { name: 'Hero', allowMultiple: true, styles: heroStyles } },
            ui: {
              CwaComponentHeroUiPlain: { name: 'Plain hero' },
              CwaComponentHeroUiTall: { name: 'Tall hero', styles: { tall: { label: 'Tall', classes: 'h-screen' } } },
            },
            layouts: {},
            pages: {},
          })
        })

        test('a variant without styles offers and renders the primary\'s styles', async () => {
          const { uiConfig, styleClasses } = await generate(heroComponents)

          expect(uiConfig.CwaComponentHeroUiPlain).toEqual({ name: 'Plain hero', allowMultiple: true, styles: heroStyles })
          expect(uiConfig.CwaComponentHeroUiUnconfigured).toEqual({ allowMultiple: true, styles: heroStyles })
          expect(styleClasses.CwaComponentHeroUiPlain).toEqual({ bordered: 'border', rounded: 'rounded' })
          expect(styleClasses.CwaComponentHeroUiUnconfigured).toEqual({ bordered: 'border', rounded: 'rounded' })
        })

        test('a variant with styles offers only its own', async () => {
          const { uiConfig, styleClasses } = await generate(heroComponents)

          expect(uiConfig.CwaComponentHeroUiTall).toEqual({ name: 'Tall hero', styles: { tall: { label: 'Tall', classes: 'h-screen' } } })
          expect(styleClasses.CwaComponentHeroUiTall).toEqual({ tall: 'h-screen' })
        })
      })

      describe('the Form type and its parts', () => {
        const appVariants = [
          { filePath: 'cwa/components/Form/ui/ExampleForm.vue', pascalName: 'CwaComponentFormUiExampleForm', global: true },
          { filePath: 'cwa/components/Form/_parts/FormChildEntry.vue', pascalName: 'CwaComponentFormPartsFormChildEntry', global: true },
        ]
        const appForm = { filePath: 'cwa/components/Form/Form.vue', pascalName: 'CwaComponentForm', global: true }

        async function extendComponents(scanned: { pascalName: string, filePath: string }[]) {
          let extend: ((components: any[]) => void) | undefined
          await prepareMockNuxt({}, {
            hook: vi.fn((hookName, callback) => {
              if (hookName === 'components:extend') {
                extend = callback
              }
            }),
          })
          const components = [...scanned]
          extend!(components)
          return components.filter(({ pascalName }) => pascalName === 'CwaComponentForm')
        }

        describe('with no app Form/Form.vue', () => {
          test('the Form type has the module\'s config and resolves to the module\'s renderer', async () => {
            const { resourcesConfig } = await generate([])
            expect(resourcesConfig.Form).toEqual({
              name: 'Form',
              managerTabs: [],
              ui: [],
            })

            const forms = await extendComponents([])
            expect(forms).toHaveLength(1)
            expect(forms[0]).toMatchObject({ global: true, export: 'default', kebabName: 'cwa-component-form' })
            expect(forms[0].filePath).toMatch(/runtime\/templates\/components\/resources\/Form\/Form\.vue$/)
          })

          test('an app\'s Form/ui/X.vue is offered as a Form variant', async () => {
            const { resourcesConfig, uiConfig } = await generate(appVariants)

            expect(resourcesConfig.Form.ui).toEqual(['CwaComponentFormUiExampleForm'])
            expect(resourcesConfig.Form.name).toBe('Form')
            expect(Object.keys(uiConfig)).toEqual(['CwaComponentFormUiExampleForm'])
          })
        })

        test('an app\'s own Form/Form.vue overrides the module\'s config and renderer', async () => {
          vi.mocked(scanCwaConfigDeclarations).mockReturnValue({
            components: { Form: { name: 'Enquiry' } },
            ui: {},
            layouts: {},
            pages: {},
          })
          const { resourcesConfig } = await generate([appForm, ...appVariants])
          expect(resourcesConfig.Form).toEqual({
            name: 'Enquiry',
            managerTabs: [],
            ui: ['CwaComponentFormUiExampleForm'],
          })

          expect(await extendComponents([appForm])).toEqual([appForm])
        })

        test('a _parts/ SFC is never offered as a variant', async () => {
          const { resourcesConfig, uiConfig } = await generate([
            appForm,
            ...appVariants,
            { filePath: 'cwa/components/Form/ui/_parts/Label.vue', pascalName: 'CwaComponentFormUiPartsLabel', global: true },
          ])

          expect(Object.keys(resourcesConfig)).toEqual(['ComponentPosition', 'ComponentGroup', 'Form'])
          expect(resourcesConfig.Form.ui).toEqual(['CwaComponentFormUiExampleForm'])
          expect(Object.keys(uiConfig)).toEqual(['CwaComponentFormUiExampleForm'])
        })
      })

      test('warns once per file naming the keys its kind does not allow', async () => {
        const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn(), success: vi.fn() }
        vi.spyOn(nuxtKit, 'useLogger').mockReturnValue(logger as any)
        vi.mocked(scanCwaConfigDeclarations).mockImplementation(({ onIgnoredKeys }) => {
          onIgnoredKeys?.('/site/app/cwa/components/Hero/ui/Wide.vue', ['description', 'instantAdd'])
          return { components: {}, ui: {}, layouts: {}, pages: {} }
        })
        const find = await prepare()
        await find('cwa-config.ts').getContents({ app: { components } })
        await find('cwa-styles.ts').getContents({ app: { components } })

        const warnings = logger.warn.mock.calls.map(([message]) => message).filter(message => message.includes('Wide.vue'))
        expect(warnings).toHaveLength(1)
        expect(warnings[0]).toContain('description')
        expect(warnings[0]).toContain('instantAdd')
        expect(warnings[0]).toContain('ignored')
      })

      describe('a defineCwaConfig call the scanner does not read', () => {
        async function callSites() {
          const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn(), success: vi.fn() }
          vi.spyOn(nuxtKit, 'useLogger').mockReturnValue(logger as any)
          await prepare()
          const plugin = vi.mocked(nuxtKit.addVitePlugin).mock.calls
            .map(([registered]) => registered as any)
            .findLast(registered => registered?.name === 'cwa:define-cwa-config-call-sites')
          const transform = (code: string, id: string) => plugin.transform(code, id)
          const warnings = () => logger.warn.mock.calls.map(([message]) => message as string).filter(message => message.includes('defineCwaConfig'))
          return { plugin, transform, warnings }
        }
        const call = `<script setup lang="ts">\ndefineCwaConfig({ name: 'Hero' })\n</script>\n`

        test('a call in a file outside the scanned folders warns once naming the file', async () => {
          const { plugin, transform, warnings } = await callSites()
          expect(plugin.enforce).toBe('pre')

          transform(call, 'components/HeaderMenuLinks.vue')
          transform(call, 'components/HeaderMenuLinks.vue?vue&type=script&setup=true&lang.ts')
          transform(`defineCwaConfig({ name: 'Hero' })`, 'cwa/components/Hero/useHero.ts')

          expect(warnings()).toHaveLength(2)
          expect(warnings()[0]).toContain('components/HeaderMenuLinks.vue')
          expect(warnings()[0]).toContain('has no effect')
          expect(warnings()[1]).toContain('cwa/components/Hero/useHero.ts')
        })

        test('a call in a scanned file does not warn', async () => {
          const { transform, warnings } = await callSites()

          transform(call, 'cwa/components/Hero/Hero.vue')
          transform(call, 'cwa/components/Hero/ui/Wide.vue')
          transform(call, 'cwa/layouts/primary.vue')
          transform(call, 'cwa/pages/PrimaryPageTemplate.vue')
          transform(`<script setup lang="ts">\nconst props = defineProps()\n</script>\n`, 'components/HeaderMenuLinks.vue')

          expect(warnings()).toEqual([])
        })
      })

      test('auto-imports neither generated template', async () => {
        await prepare()

        const imported = vi.mocked(nuxtKit.addImports).mock.calls.flatMap(([imports]) => [imports].flat())
        expect(imported.some(({ from }) => ['#build/cwa-config', '#build/cwa-styles'].includes(from))).toBe(false)
      })
    })

    describe('hooks', () => {
      test('should install plugin', async () => {
        const mockResolver = vi.fn(path => path)
        vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({
          resolve: mockResolver,
          resolvePath: vi.fn(),
        })

        const mockNuxt = await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'modules:done') {
              callback()
            }
          }),
          options: {
            runtimeConfig: { public: { cwa: {} } },
            alias: {},
            css: [],
            build: {
              transpile: [],
            },
            dir: { app: './mock' },
            sitemap: {},
          },
        })

        const hookCall = mockNuxt.hook.mock.calls.find(call => call[0] === 'modules:done')

        expect(hookCall).toBeDefined()

        expect(nuxtKit.addPlugin as Mock).toHaveBeenCalledWith({ src: './runtime/plugins/cwa' })
      })

      test('should add paths for component dirs and page dirs', async () => {
        const mockResolver = vi.fn(path => path)
        vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({
          resolve: mockResolver,
          resolvePath: vi.fn(),
        })

        const mockDirs = []
        const mockNuxt = await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'components:dirs') {
              callback(mockDirs)
            }
          }),
          options: {
            runtimeConfig: { public: { cwa: {} } },
            alias: {},
            css: [],
            build: {
              transpile: [],
            },
            dir: { app: './mock' },
            sitemap: {},
          },
        })

        const hookCall = mockNuxt.hook.mock.calls.find(call => call[0] === 'components:dirs')

        expect(hookCall).toBeDefined()
        expect(mockDirs).toContainEqual({
          path: join('mock', 'cwa', 'components'),
          prefix: 'CwaComponent',
          global: true,
          ignore: ['**/*.spec.{cts,mts,ts}'],
        })
        expect(mockDirs).toContainEqual({
          path: join('mock', 'cwa', 'pages'),
          prefix: 'CwaPage',
          global: true,
          ignore: [
            '**/admin/*',
            '**/*.spec.{cts,mts,ts}',
          ],
        })
        expect(mockDirs).toContainEqual({
          path: join(mockResolver('./runtime/templates'), 'components', 'ui'),
          prefix: 'CwaUi',
          extensions: ['vue'],
          ignore: ['**/*.spec.{cts,mts,ts}'],
        })
        expect(mockDirs).toContainEqual({
          path: join(mockResolver('./runtime/templates'), 'components', 'main'),
          prefix: 'Cwa',
          extensions: ['vue'],
          ignore: ['**/_*/*', '**/*.spec.{cts,mts,ts}'],
        })
      })

      test('registers no .ts file in the module\'s own component folders as a global component', async () => {
        vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({
          resolve: vi.fn(path => path),
          resolvePath: vi.fn(),
        })
        const dirs: { path: string, extensions?: string[] }[] = []
        await prepareMockNuxt({}, {
          hook: vi.fn((hookName, callback) => {
            if (hookName === 'components:dirs') {
              callback(dirs)
            }
          }),
          options: {
            runtimeConfig: { public: { cwa: {} } },
            alias: {},
            css: [],
            build: { transpile: [] },
            dir: { app: './mock' },
            sitemap: {},
          },
        })

        const moduleDirs = dirs.filter(dir => dir.path.startsWith(join('./runtime/templates', 'components')))

        expect(moduleDirs.map(dir => dir.path).sort()).toEqual([
          join('./runtime/templates', 'components', 'main'),
          join('./runtime/templates', 'components', 'ui'),
        ])
        for (const dir of moduleDirs) {
          expect(dir.extensions).toEqual(['vue'])
        }
      })
    })

    function capturePageCallbacks() {
      const callbacks: ((pages: any[]) => void)[] = []
      const mockResolver = vi.fn(path => path)
      vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({
        resolve: mockResolver,
        resolvePath: vi.fn(),
      })
      vi.spyOn(nuxtKit, 'extendPages').mockImplementation((callback) => {
        callbacks.push(callback)
      })
      return { callbacks, mockResolver }
    }

    test('registers sibling routes per depth so a CWA route matches a single record (#337)', async () => {
      const { callbacks, mockResolver } = capturePageCallbacks()
      const mockPages: any[] = []

      await prepareMockNuxt()

      expect(callbacks).toHaveLength(2)

      callbacks[0](mockPages)

      const meta = { cwa: { fetch: true }, layout: 'cwa-root-layout', key: 'cwa-page' }
      const file = mockResolver('./runtime/templates')

      expect(mockPages).toEqual([
        { name: 'cwaPage0', path: '/', meta, file },
        { name: 'cwaPage1', path: '/:cwaPage1', meta, file },
        { name: 'cwaPage2', path: '/:cwaPage1/:cwaPage2', meta, file },
        { name: 'cwaPage3', path: '/:cwaPage1/:cwaPage2/:cwaPage3', meta, file },
        { name: 'cwaPage4', path: '/:cwaPage1/:cwaPage2/:cwaPage3/:cwaPage4', meta, file },
      ])
    })

    test('no generated route declares a cwaPage0 param, which the fetcher reads as an IRI', async () => {
      const { callbacks } = capturePageCallbacks()
      const mockPages: any[] = []

      await prepareMockNuxt()
      callbacks[0](mockPages)

      expect(mockPages.filter(page => page.path.includes(':cwaPage0'))).toEqual([])
    })

    test('pagesDepth limits how many path segments are matched, though Nuxt extends the pages after modules:done', async () => {
      const { callbacks } = capturePageCallbacks()
      const mockPages: any[] = []

      await prepareMockNuxt({ pagesDepth: 2 }, {
        hook: vi.fn((hookName, callback) => {
          if (hookName === 'modules:done') {
            callback()
          }
        }),
      })
      callbacks[0](mockPages)

      expect(mockPages.map(page => page.path)).toEqual([
        '/',
        '/:cwaPage1',
        '/:cwaPage1/:cwaPage2',
      ])
    })

    test.each([
      ['cwa-root-layout', {}],
      ['my-root', { layoutName: 'my-root' }],
    ])('a page that names no layout gets %s from a route rule, which page meta and an app\'s own rule both beat (#197)', async (appLayout, options) => {
      const { callbacks } = capturePageCallbacks()
      await prepareMockNuxt(options)
      const ownPage = { name: 'app-page', path: '/app' }
      const pages: any[] = [ownPage]
      callbacks.forEach(callback => callback(pages))

      expect(nuxtKit.extendRouteRules).toHaveBeenCalledWith('/**', { appLayout })
      expect(ownPage).toEqual({ name: 'app-page', path: '/app' })
      expect(pages.filter(page => page !== ownPage).map(page => page.meta.layout)).toEqual(Array.from({ length: 5 }, () => appLayout))
    })

    describe('scroll behaviour router options', () => {
      async function captureRouterOptionsHook() {
        vi.spyOn(nuxtKit, 'createResolver').mockReturnValue({
          resolve: vi.fn((...args: string[]) => join(...args)),
          resolvePath: vi.fn(),
        } as never)
        const mockNuxt = await prepareMockNuxt()
        const call = (mockNuxt.hook as Mock).mock.calls.find(([name]: [string]) => name === 'pages:routerOptions')
        return call?.[1] as (context: { files: { path: string, optional?: boolean }[] }) => void
      }

      test('the module router options are added after the built-in ones', async () => {
        const hook = await captureRouterOptionsHook()
        const files = [{ path: '/nuxt/pages/runtime/router.options', optional: true }]

        hook({ files })

        expect(files.map(file => file.path)).toEqual([
          '/nuxt/pages/runtime/router.options',
          join('./runtime/router/router.options'),
        ])
      })

      test('an application router options file is left last so it still wins', async () => {
        const hook = await captureRouterOptionsHook()
        const files = [
          { path: '/nuxt/pages/runtime/router.options', optional: true },
          { path: '/app/app/router.options.ts' },
        ]

        hook({ files })

        expect(files.map(file => file.path)).toEqual([
          '/nuxt/pages/runtime/router.options',
          join('./runtime/router/router.options'),
          '/app/app/router.options.ts',
        ])
      })
    })

    describe('admin prefetch hints (#336)', () => {
      const mainAdmin = '../runtime/templates/components/main/admin'
      const coreAdmin = '../runtime/templates/components/core/admin'
      const header = `${mainAdmin}/header/Header.vue`
      const resourceManager = `${mainAdmin}/resource-manager/ResourceManager.vue`
      const componentFocus = `${mainAdmin}/resource-manager/_parts/ComponentFocus.vue`
      const groupTab = `${mainAdmin}/resource-manager/_tabs/group/Group.vue`
      const listContent = `${coreAdmin}/ListContent.vue`
      const layout = '../layer/layouts/CwaRootLayout.vue'
      const defaultLayout = '../runtime/templates/components/main/DefaultLayout.vue'

      async function captureBuildManifestHook(overrides: Record<string, unknown> = {}) {
        const mockNuxt = await prepareMockNuxt({}, { options: overrides })
        const call = (mockNuxt.hook as Mock).mock.calls.find(([name]) => name === 'build:manifest')
        return call?.[1]
      }

      test('strips admin components from a rendered layout chunk', async () => {
        const hook = await captureBuildManifestHook()
        const manifest: any = {
          [layout]: { src: layout, file: 'layout.js', isDynamicEntry: true, dynamicImports: [header, resourceManager, defaultLayout] },
        }

        hook(manifest)

        expect(manifest[layout].dynamicImports).toEqual([defaultLayout])
      })

      test('strips admin components from the app entry', async () => {
        const hook = await captureBuildManifestHook()
        const manifest: any = {
          'entry.js': { src: 'entry.js', file: 'entry.js', isEntry: true, dynamicImports: [componentFocus, defaultLayout] },
        }

        hook(manifest)

        expect(manifest['entry.js'].dynamicImports).toEqual([defaultLayout])
      })

      test('strips components under the core admin directory', async () => {
        const hook = await captureBuildManifestHook()
        const manifest: any = {
          [layout]: { src: layout, file: 'layout.js', dynamicImports: [listContent, defaultLayout] },
        }

        hook(manifest)

        expect(manifest[layout].dynamicImports).toEqual([defaultLayout])
      })

      test('keeps the dynamic imports of a chunk that is itself admin', async () => {
        const hook = await captureBuildManifestHook()
        const manifest: any = {
          [resourceManager]: { src: resourceManager, file: 'rm.js', isDynamicEntry: true, dynamicImports: [groupTab, componentFocus] },
        }

        hook(manifest)

        expect(manifest[resourceManager].dynamicImports).toEqual([groupTab, componentFocus])
      })

      test('keeps a component whose path only begins with the admin directory name', async () => {
        const hook = await captureBuildManifestHook()
        const administration = '../runtime/templates/components/main/administration/Report.vue'
        const manifest: any = {
          [layout]: { src: layout, file: 'layout.js', dynamicImports: [administration] },
        }

        hook(manifest)

        expect(manifest[layout].dynamicImports).toEqual([administration])
      })

      test('leaves static imports, css and assets untouched', async () => {
        const hook = await captureBuildManifestHook()
        const manifest: any = {
          [layout]: { src: layout, file: 'layout.js', imports: [header], css: ['Header.css'], assets: ['logo.svg'], dynamicImports: [header] },
        }

        hook(manifest)

        expect(manifest[layout].imports).toEqual([header])
        expect(manifest[layout].css).toEqual(['Header.css'])
        expect(manifest[layout].assets).toEqual(['logo.svg'])
      })

      test('leaves a chunk with no dynamic imports alone', async () => {
        const hook = await captureBuildManifestHook()
        const manifest: any = {
          'Header.css': { file: 'Header.css', resourceType: 'style' },
        }

        expect(() => hook(manifest)).not.toThrow()
        expect(manifest['Header.css']).toEqual({ file: 'Header.css', resourceType: 'style' })
      })

      test('filters a shared chunk that carries no source of its own', async () => {
        const hook = await captureBuildManifestHook()
        const manifest: any = {
          '_shared.js': { file: 'shared.js', dynamicImports: [header, defaultLayout] },
        }

        hook(manifest)

        expect(manifest['_shared.js'].dynamicImports).toEqual([defaultLayout])
      })

      test('is not gated on dev, so the same manifest is filtered either way', async () => {
        const hook = await captureBuildManifestHook({ dev: true })
        const manifest: any = {
          [layout]: { src: layout, file: 'layout.js', dynamicImports: [header, defaultLayout] },
        }

        hook(manifest)

        expect(manifest[layout].dynamicImports).toEqual([defaultLayout])
      })
    })
  })

  describe('open graph image renderer (#273)', () => {
    beforeEach(() => {
      ;(nuxtKit.addImports as Mock).mockClear()
      ;(nuxtKit.addTypeTemplate as Mock).mockClear()
    })

    afterEach(() => {
      ;(nuxtKit.tryResolveModule as Mock).mockImplementation(async (id: string) => `/node_modules/${id}`)
      ;(nuxtKit.hasNuxtModule as Mock).mockReturnValue(false)
    })

    async function getModuleDependencies(nuxt: any = { options: { modulesDir: ['/app/node_modules'] } }) {
      await import('./module')
      const [{ moduleDependencies }] = moduleDefinitionCall
      return moduleDependencies(nuxt)
    }

    async function prepareWithModulesDone(ogImageInstalled: boolean) {
      ;(nuxtKit.hasNuxtModule as Mock).mockImplementation((name: string) => name === 'nuxt-og-image' && ogImageInstalled)
      return prepareMockNuxt({ mock: true }, {
        hook: vi.fn((hookName, callback) => {
          if (hookName === 'modules:done') {
            callback()
          }
        }),
        options: {
          modulesDir: ['/app/node_modules'],
          runtimeConfig: { public: { cwa: {} } },
          alias: {},
          css: [],
          build: { transpile: [] },
          dir: { app: '' },
          sitemap: {},
        },
      })
    }

    test('requires nuxt-og-image when both renderer packages resolve', async () => {
      const dependencies = await getModuleDependencies()

      expect(dependencies['nuxt-og-image']).toEqual({ version: '^7.0' })
      expect(nuxtKit.tryResolveModule).toHaveBeenCalledWith('satori', ['/app/node_modules'])
      expect(nuxtKit.tryResolveModule).toHaveBeenCalledWith('@resvg/resvg-js', ['/app/node_modules'])
    })

    test.each(['satori', '@resvg/resvg-js'])('omits nuxt-og-image when %s is not installed', async (missing) => {
      ;(nuxtKit.tryResolveModule as Mock).mockImplementation(async (id: string) => id === missing ? undefined : `/node_modules/${id}`)

      const dependencies = await getModuleDependencies()

      expect(dependencies['nuxt-og-image']).toBeUndefined()
      expect(dependencies['@pinia/nuxt']).toEqual({ version: '^1.0.2', optional: false })
    })

    test('declares the og image component types when nuxt-og-image is installed', async () => {
      await prepareWithModulesDone(true)

      const filenames = (nuxtKit.addTypeTemplate as Mock).mock.calls.map(([{ filename }]) => filename)

      expect(filenames).toContain('types/cwa-og-image.d.ts')
    })

    test.each([
      [true, 'runtime/composables/page-og-image'],
      [false, 'runtime/stubs/page-og-image'],
    ])('with nuxt-og-image installed: %s, cwa-page\'s og image comes from %s and no defineOgImage reaches the app', async (installed, from) => {
      const nuxt = await prepareWithModulesDone(installed)

      expect(nuxt.options.alias['#cwa-page-og-image']).toBe(from)
      expect(nuxtKit.addImports).not.toHaveBeenCalledWith(expect.objectContaining({ name: 'defineOgImage' }))
    })

    test('declares no og image component types without nuxt-og-image', async () => {
      await prepareWithModulesDone(false)

      const filenames = (nuxtKit.addTypeTemplate as Mock).mock.calls.map(([{ filename }]) => filename)

      expect(filenames).not.toContain('types/cwa-og-image.d.ts')
    })
  })
})
