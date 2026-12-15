import { describe, expect, test } from 'vitest'
import { adminAreas, topBarChoices, topBarItems, unknownTopBarIds } from './admin-areas'
import type { CwaExtensionArea } from './extension-areas'

const shop: CwaExtensionArea = { segment: 'shop', label: 'Shop', icon: '<svg id="shop" />', topBar: true, pages: [{ path: '', label: 'Orders', role: 'ROLE_SHOP_ADMIN' }] }
const reports: CwaExtensionArea = { segment: 'reports', label: 'Reports', icon: '<svg id="reports" />', pages: [{ path: '', label: 'Sales', role: 'ROLE_ADMIN' }] }
const noIcon: CwaExtensionArea = { segment: 'badges', label: 'Badges', pages: [{ path: '', label: 'Badges', role: 'ROLE_ADMIN' }] }
const noPages: CwaExtensionArea = { segment: 'seo', label: 'SEO', icon: '<svg id="seo" />', pages: [] }

const everyRole = () => true
const full = { hasRole: everyRole, hasPageData: true }
const ids = (items: { id: string }[]) => items.map(item => item.id)

describe('topBarItems', () => {
  test('with no list chosen shows Pages and Data, then the extensions that ask for the top bar, then Routes, Layouts and Users, linking to their area', () => {
    const items = topBarItems([reports, shop], {}, full)
    expect(ids(items)).toEqual(['pages', 'data', 'ext:shop', 'routes', 'layouts', 'users'])
    expect(items[0]).toEqual({ id: 'pages', label: 'Pages', to: '/_cwa/pages' })
    expect(items[2]).toEqual({ id: 'ext:shop', label: 'Shop', to: { name: '_cwa-shop' }, icon: '<svg id="shop" />' })
  })

  test('the developer\'s list replaces the default, and the admin\'s own list replaces the developer\'s', () => {
    expect(ids(topBarItems([reports, shop], { developer: ['routes', 'ext:reports'] }, full))).toEqual(['routes', 'ext:reports'])
    expect(ids(topBarItems([reports, shop], { own: ['ext:shop', 'pages'], developer: ['routes', 'ext:reports'] }, full))).toEqual(['ext:shop', 'pages'])
  })

  test('an own list that is not a list of ids is ignored, so a stored value the module did not write never breaks the bar', () => {
    expect(ids(topBarItems([shop], { own: 'pages', developer: ['routes'] }, full))).toEqual(['routes'])
    expect(ids(topBarItems([shop], { own: ['pages', 3], developer: ['routes'] }, full))).toEqual(['routes'])
    expect(ids(topBarItems([shop], { own: null }, full))).toEqual(['pages', 'data', 'ext:shop', 'routes', 'layouts', 'users'])
  })

  test('a chosen list is the whole list, in its order, so an extension added later is not shown until switched on', () => {
    expect(ids(topBarItems([reports, shop], { own: ['ext:reports', 'pages', 'layouts'] }, full))).toEqual(['ext:reports', 'pages', 'layouts'])
  })

  test('unknown and repeated ids are left out, so an extension that was removed leaves nothing behind', () => {
    expect(ids(topBarItems([shop], { own: ['pages', 'ext:gone', 'pages', 'nonsense', 'ext:shop'] }, full))).toEqual(['pages', 'ext:shop'])
  })

  test('an empty list shows nothing, which is how everything is hidden', () => {
    expect(topBarItems([shop], { own: [] }, full)).toEqual([])
    expect(topBarItems([shop], { developer: [] }, full)).toEqual([])
  })

  test('an extension without an icon or without admin pages is never in the top bar', () => {
    expect(ids(topBarItems([noIcon, noPages], { own: ['ext:badges', 'ext:seo', 'pages'] }, full))).toEqual(['pages'])
  })

  test('the roles still decide: content areas need a content admin, Users a user admin, an extension an openable page', () => {
    const roles = ['ROLE_USER_ADMIN', 'ROLE_ADMIN']
    expect(ids(topBarItems([shop, reports], { own: ['layouts', 'users', 'ext:shop', 'ext:reports'] }, { hasRole: role => roles.includes(role), hasPageData: true }))).toEqual(['users', 'ext:reports'])
    expect(ids(topBarItems([shop], {}, { hasRole: role => role === 'ROLE_CMS_ADMIN', hasPageData: true }))).toEqual(['pages', 'data', 'routes', 'layouts'])
  })

  test('Data is left out when the API has no page data types, as the Dashboard and the menu leave it out', () => {
    expect(ids(topBarItems([], {}, { hasRole: everyRole, hasPageData: false }))).toEqual(['pages', 'routes', 'layouts', 'users'])
  })
})

describe('adminAreas', () => {
  test('lists Pages and Data, then every extension with admin pages, an icon or not, then Routes, Layouts and Users, in a fixed order whatever the top bar shows', () => {
    const areas = adminAreas([reports, noPages, noIcon, shop], full)
    expect(ids(areas)).toEqual(['pages', 'data', 'ext:reports', 'ext:badges', 'ext:shop', 'routes', 'layouts', 'users'])
    expect(areas.find(area => area.id === 'ext:badges')).toEqual({ id: 'ext:badges', label: 'Badges', to: { name: '_cwa-badges' } })
    expect(areas.find(area => area.id === 'pages')?.description).toEqual(expect.any(String))
  })

  test('carries an extension\'s description', () => {
    expect(adminAreas([{ ...shop, description: 'Orders and products' }], full).find(area => area.id === 'ext:shop')?.description).toBe('Orders and products')
  })

  test('only lists what the roles can open, and Data only when there are page data types', () => {
    expect(ids(adminAreas([shop, reports], { hasRole: role => role === 'ROLE_SHOP_ADMIN', hasPageData: true }))).toEqual(['ext:shop'])
    expect(ids(adminAreas([], { hasRole: role => role === 'ROLE_CMS_ADMIN', hasPageData: false }))).toEqual(['pages', 'routes', 'layouts'])
  })
})

describe('topBarChoices', () => {
  test('lists every item that can be shown, the shown ones first in their order, whatever the editor\'s roles', () => {
    expect(topBarChoices([reports, shop, noIcon, noPages], { own: ['ext:shop', 'pages'] }).map(({ item, shown }) => [item.id, shown])).toEqual([
      ['ext:shop', true],
      ['pages', true],
      ['data', false],
      ['ext:reports', false],
      ['routes', false],
      ['layouts', false],
      ['users', false],
    ])
  })

  test('with no own list shows what the developer\'s list, else the default, shows', () => {
    const shown = (lists: Parameters<typeof topBarChoices>[1]) => topBarChoices([reports, shop], lists).filter(choice => choice.shown).map(choice => choice.item.id)
    expect(shown({})).toEqual(['pages', 'data', 'ext:shop', 'routes', 'layouts', 'users'])
    expect(shown({ developer: ['ext:reports', 'data'] })).toEqual(['ext:reports', 'data'])
  })
})

describe('unknownTopBarIds', () => {
  test('names the ids no built-in or top-bar-able extension has, so the module can warn about the developer\'s list', () => {
    expect(unknownTopBarIds(['pages', 'ext:shop', 'ext:badges', 'ext:gone', 'page'], [shop, noIcon])).toEqual(['ext:badges', 'ext:gone', 'page'])
  })
})
