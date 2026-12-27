// The routes the module adds and the route rules on them: the CWA pages, the login page, the extension areas and the framing headers.
import { readdirSync } from 'node:fs'
import { defu } from 'defu'
import { addRouteMiddleware, extendPages, extendRouteRules } from '@nuxt/kit'
import type { NuxtPage } from '@nuxt/schema'
import { addExtensionAdminPages, extensionRouteRules } from './extensions'
import { frameAncestorRouteRules, framedPaths } from './frame-ancestors'
import { moveLoginPage } from './login-path'
import type { CwaModuleContext } from './module-context'
import type { CwaModuleBuild } from './module-build'

type RouteRules = Record<string, Record<string, unknown>>

const CWA_PAGE_ROUTE_KEY = 'cwa-page'

export function cwaPageRoutes(file: string, maxDepth: number, layout: string): NuxtPage[] {
  const pages: NuxtPage[] = []
  const segments: string[] = []
  for (let depth = 0; depth <= maxDepth; depth++) {
    if (depth > 0) {
      segments.push(`:cwaPage${depth}`)
    }
    pages.push({
      name: `cwaPage${depth}`,
      path: `/${segments.join('/')}`,
      file,
      meta: {
        cwa: {
          fetch: true,
        },
        layout,
        key: CWA_PAGE_ROUTE_KEY,
      },
    })
  }
  return pages
}

export function addCwaRouteRules({ loginPath, rootLayoutName }: CwaModuleContext) {
  extendRouteRules('/_cwa/**', { ssr: false, robots: false })
  extendRouteRules('/**', { appLayout: rootLayoutName })
  extendRouteRules(loginPath, { appMiddleware: { 'cwa-login': true } })
}

export function addCwaPages({ nuxt, options, resolve, loginPath, rootLayoutName, vueTemplatesDir, extensions }: CwaModuleContext) {
  extendPages((pages: NuxtPage[]) => {
    moveLoginPage(pages, loginPath, resolve('./layer/pages/login.vue'))
    pages.push(...cwaPageRoutes(resolve(vueTemplatesDir, 'components/main/RootPage.vue'), options.pagesDepth || 4, rootLayoutName))
  })

  addRouteMiddleware({ name: 'cwa-extension-area', path: resolve('./runtime/middleware/extension-area-middleware') })
  extendPages((pages: NuxtPage[]) => {
    addExtensionAdminPages(pages, extensions, resolve(vueTemplatesDir, 'extension-area.vue'), { types: resolve(vueTemplatesDir, 'extension-page-data-types.vue'), list: resolve(vueTemplatesDir, 'extension-page-data-list.vue'), item: resolve(vueTemplatesDir, 'extension-page-data-item.vue') })
  })

  nuxt.hook('pages:routerOptions', ({ files }) => {
    files.splice(1, 0, { path: resolve('./runtime/router/router.options') })
  })
}

function builtInAdminPaths(resolve: CwaModuleContext['resolve']) {
  return ['connect', ...new Set(readdirSync(resolve('./layer/pages/_cwa/index')).filter(name => !name.includes('.spec.')).map(name => name.replace(/\.vue$/, '')))]
}

export async function collectExtensions({ nuxt, resolve, logger, extensions }: CwaModuleContext, { cwaBuild }: CwaModuleBuild) {
  await nuxt.callHook('cwa:build:extend', (extension) => {
    extensions.push(extension)
  })
  const warned = new Set<string>()
  await nuxt.callHook('cwa:extend', (extension) => {
    if (nuxt.options.dev && !warned.has(extension.name)) {
      warned.add(extension.name)
      logger.warn(`[CWA] '${extension.name}' registers through the 'cwa:extend' hook, which is deprecated and will be removed in 2.0.0. Use 'cwa:build:extend' instead.`)
    }
    extensions.push(extension)
  })
  cwaBuild().checkExtensions(builtInAdminPaths(resolve))
  extensionRouteRules((nuxt.options.routeRules ??= {}) as RouteRules, extensions)
}

export function addFrameAncestorRules({ nuxt, loginPath }: CwaModuleContext) {
  const appRouteRules = defu({}, nuxt.options.nitro?.routeRules, nuxt.options.routeRules) as RouteRules
  for (const routeRules of [nuxt.options.routeRules ??= {}, (nuxt.options.nitro ??= {}).routeRules ??= {}]) {
    frameAncestorRouteRules(routeRules as RouteRules, appRouteRules, framedPaths(loginPath))
  }
}
