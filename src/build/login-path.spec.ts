import { describe, expect, test } from 'vitest'
import type { NuxtPage } from '@nuxt/schema'
import { resolve } from 'node:path'
import { moveLoginPage, resolveLoginPath } from './login-path'

const layerPage = resolve('src/layer/pages/login.vue')
const appPage = resolve('playground/app/pages/login.vue')

describe('cwa.auth.loginPath', () => {
  test('is /login unless the app sets it', () => {
    expect(resolveLoginPath(undefined)).toBe('/login')
    expect(resolveLoginPath('/account/sign-in')).toBe('/account/sign-in')
  })

  test.each(['sign-in', '//sign-in', '/', '', '/sign-in/', '/sign-in?a=b', '/:lang/login', 'https://example.com/login', null, 1])('fails the build on %j', (value) => {
    expect(() => resolveLoginPath(value)).toThrow(`cwa.auth.loginPath must be a path such as '/sign-in', starting with one '/' and not ending with one, but it is ${JSON.stringify(value)}`)
  })
})

describe('the module\'s login page', () => {
  const home = { name: 'index', path: '/', file: '/app/pages/index.vue' }

  test('moves to the login path, leaving nothing at /login', () => {
    const pages: NuxtPage[] = [home, { name: 'login', path: '/login', file: layerPage }]
    moveLoginPage(pages, '/sign-in', layerPage)
    expect(pages).toEqual([home, { name: 'login', path: '/sign-in', file: layerPage }])
  })

  test.each<[string, NuxtPage]>([
    ['a page', { name: 'account-sign-in', path: '/account/sign-in', file: '/app/pages/account/sign-in.vue' }],
    ['a nested page', { name: 'account', path: '/account', file: '/app/pages/account.vue', children: [{ name: 'account-sign-in', path: 'sign-in', file: '/app/pages/account/sign-in.vue' }] }],
  ])('gives way to %s of the app\'s there', (_, own) => {
    const pages: NuxtPage[] = [own, { name: 'login', path: '/login', file: layerPage }]
    moveLoginPage(pages, '/account/sign-in', layerPage)
    expect(pages).toEqual([own])
  })

  test('is added at the login path when the app keeps a page of its own at /login', () => {
    const own = { name: 'login', path: '/login', file: appPage }
    const pages: NuxtPage[] = [own]
    moveLoginPage(pages, '/sign-in', layerPage)
    expect(pages).toEqual([own, { name: 'cwa-login', path: '/sign-in', file: layerPage }])
  })

  test.each([layerPage, appPage])('stays at /login by default: %s', (file) => {
    const pages: NuxtPage[] = [{ name: 'login', path: '/login', file }]
    moveLoginPage(pages, '/login', layerPage)
    expect(pages).toEqual([{ name: 'login', path: '/login', file }])
  })
})
