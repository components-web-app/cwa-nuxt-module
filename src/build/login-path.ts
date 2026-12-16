// Checks cwa.auth.loginPath and moves the login page to it.
import { existsSync, realpathSync } from 'node:fs'
import type { NuxtPage } from '@nuxt/schema'

export const DEFAULT_LOGIN_PATH = '/login'

export function resolveLoginPath(value: unknown = DEFAULT_LOGIN_PATH): string {
  if (typeof value !== 'string' || !/^(?:\/[\w.~-]+)+$/.test(value)) {
    throw new Error(`cwa.auth.loginPath must be a path such as '/sign-in', starting with one '/' and not ending with one, but it is ${JSON.stringify(value)}`)
  }
  return value
}

function hasPageAt(pages: NuxtPage[], path: string, parent = ''): boolean {
  return pages.some((page) => {
    const full = page.path.startsWith('/') ? page.path : `${parent}/${page.path}`.replace(/\/$/, '')
    return full === path || hasPageAt(page.children ?? [], path, full)
  })
}

export function moveLoginPage(pages: NuxtPage[], loginPath: string, layerFile: string) {
  const isLayerPage = ({ path, file }: NuxtPage) => path === DEFAULT_LOGIN_PATH && !!file && existsSync(file) && realpathSync(file) === realpathSync(layerFile)
  if (loginPath === DEFAULT_LOGIN_PATH) {
    return
  }
  const index = pages.findIndex(isLayerPage)
  const [page] = index === -1 ? [{ name: 'cwa-login', path: loginPath, file: layerFile }] : pages.splice(index, 1)
  if (page && !hasPageAt(pages, loginPath)) {
    pages.push({ ...page, path: loginPath })
  }
}
