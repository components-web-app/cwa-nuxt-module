// @vitest-environment happy-dom
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { mount } from '@vue/test-utils'
import AreaIcon from './AreaIcon.vue'
import IconComponents from '../assets/IconComponents.vue'

const BUILT_IN = ['IconDashboard', 'IconLayouts', 'IconPages', 'IconData', 'IconRoutes', 'IconUsers']
const assets = resolve(import.meta.dirname, '../assets')

function aspect(name: string) {
  const [, , width, height] = readFileSync(join(assets, `${name}.vue`), 'utf8').match(/viewBox="([^"]+)"/)![1]!.split(/\s+/).map(Number)
  return width! / height!
}

function box(id: string) {
  const svg = mount(AreaIcon, { props: { id } }).get('svg').element as SVGElement
  return { width: Number.parseFloat(svg.style.width) / 100, height: Number.parseFloat(svg.style.height) / 100 }
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sources(path) : /\.(?:vue|ts)$/.test(name) && !/\.spec\.ts$/.test(name) ? [path] : []
  })
}

describe('AreaIcon', () => {
  test.each([
    ['dashboard', 'IconDashboard'],
    ['layouts', 'IconLayouts'],
    ['pages', 'IconPages'],
    ['data', 'IconData'],
    ['routes', 'IconRoutes'],
    ['users', 'IconUsers'],
  ])('draws %s in its own proportions, inside its box, covering the same area as every other built-in', (id, name) => {
    const { width, height } = box(id)
    expect(width / height).toBeCloseTo(aspect(name), 3)
    expect(width).toBeLessThanOrEqual(1)
    expect(height).toBeLessThanOrEqual(1)
    expect(width * height).toBeCloseTo(box('pages').width * box('pages').height, 3)
  })

  test('draws an extension\'s own SVG, or the generic icon without one', () => {
    expect(mount(AreaIcon, { props: { id: 'ext:shop', svg: '<svg data-testid="cart"></svg>' } }).find('[data-testid="cart"]').exists()).toBe(true)
    expect(mount(AreaIcon, { props: { id: 'ext:reports' } }).findComponent(IconComponents).exists()).toBe(true)
  })

  test('is the only way the admin draws a built-in area\'s icon, so the bar, the menu, the bottom bar, the quick links settings and the Dashboard can never differ', () => {
    const root = resolve(import.meta.dirname, '../../../../..')
    const importers = [...sources(join(root, 'runtime')), ...sources(join(root, 'layer'))]
      .filter(path => BUILT_IN.some(name => new RegExp(`/${name}\\.vue['"]`).test(readFileSync(path, 'utf8'))))
      .map(path => relative(root, path))
    expect(importers).toEqual(['runtime/templates/components/core/admin/AreaIcon.vue'])
  })
})
