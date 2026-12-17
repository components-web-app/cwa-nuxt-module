import { describe, expect, test } from 'vitest'
import { bottomBar, currentArea, fitTopBar, rememberSitePath, sitePath } from './top-bar'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'

describe('fitTopBar', () => {
  test('shows every link when they all fit, with nothing behind More', () => {
    expect(fitTopBar([40, 40, 40], 120, { active: -1, more: 30 })).toEqual({ shown: [0, 1, 2], overflow: [] })
  })

  test('when they do not all fit, keeps room for More and drops links from the end', () => {
    expect(fitTopBar([40, 40, 40, 40], 150, { active: -1, more: 30 })).toEqual({ shown: [0, 1, 2], overflow: [3] })
    expect(fitTopBar([40, 40, 40, 40], 109, { active: -1, more: 30 })).toEqual({ shown: [0], overflow: [1, 2, 3] })
  })

  test('the current area\'s link takes the last place that fits, so the bar always shows where you are', () => {
    expect(fitTopBar([40, 40, 40, 40, 40], 150, { active: 4, more: 30 })).toEqual({ shown: [0, 1, 4], overflow: [2, 3] })
    expect(fitTopBar([40, 40, 40, 40], 150, { active: 1, more: 30 })).toEqual({ shown: [0, 1, 2], overflow: [3] })
  })

  test('with no room shows nothing and puts everything behind More', () => {
    expect(fitTopBar([40, 40], 0, { active: 1, more: 30 })).toEqual({ shown: [], overflow: [0, 1] })
    expect(fitTopBar([], 0, { active: -1, more: 30 })).toEqual({ shown: [], overflow: [] })
  })
})

describe('currentArea', () => {
  const items = [{ id: 'pages', path: '/_cwa/pages' }, { id: 'ext:shop', path: '/_cwa/shop' }, { id: 'ext:shopfront', path: '/_cwa/shopfront' }]

  test('is the area whose path the route is on or under', () => {
    expect(currentArea(items, '/_cwa/pages')).toBe('pages')
    expect(currentArea(items, '/_cwa/pages/abc/routes')).toBe('pages')
    expect(currentArea(items, '/_cwa/shop/orders')).toBe('ext:shop')
  })

  test('never matches a longer segment that only starts the same, and is undefined elsewhere', () => {
    expect(currentArea(items, '/_cwa/shopfront/x')).toBe('ext:shopfront')
    expect(currentArea(items, '/_cwa/pagesx')).toBeUndefined()
    expect(currentArea(items, '/_cwa')).toBeUndefined()
  })
})

describe('bottomBar', () => {
  test('shows the first three quick links and puts the rest behind More', () => {
    expect(bottomBar(['a', 'b', 'c', 'd', 'e'])).toEqual({ shown: ['a', 'b', 'c'], more: ['d', 'e'] })
  })

  test('has nothing behind More with three links or fewer', () => {
    expect(bottomBar(['a', 'b', 'c'])).toEqual({ shown: ['a', 'b', 'c'], more: [] })
    expect(bottomBar([])).toEqual({ shown: [], more: [] })
  })
})

describe('the site page to go back to', () => {
  test('is the last site page remembered for this Cwa, else the home page', () => {
    const cwa = { services: new CwaServices() } as unknown as Cwa
    const other = { services: new CwaServices() } as unknown as Cwa
    expect(sitePath(cwa)).toBe('/')
    rememberSitePath(cwa, '/blog/first?tag=news#comments')
    rememberSitePath(cwa, '/about')
    expect(sitePath(cwa)).toBe('/about')
    expect(sitePath(other)).toBe('/')
  })
})
