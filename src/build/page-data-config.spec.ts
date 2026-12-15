// @vitest-environment node
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { loadPageDataConfig, pageDataClassNames } from './page-data-config'

let dir: string
const warn = vi.fn()

function write(file: string, contents: string) {
  mkdirSync(dirname(join(dir, file)), { recursive: true })
  writeFileSync(join(dir, file), contents)
}

function source(layer: string) {
  const app = join(dir, layer, 'app')
  return { root: join(app, 'cwa'), alias: { '~': app, '@': app, '~~': join(dir, layer), '@@': join(dir, layer) } }
}

function load({ layers = ['site'], extensions = [], extensionTabs = [] }: { layers?: string[], extensions?: string[], extensionTabs?: string[] } = {}) {
  return loadPageDataConfig({
    layers: layers.map(source),
    extensionRoots: extensions.map(name => join(dir, name)),
    extensionTabs,
    imports: resolve('src/runtime/composables/public/define-cwa-page-data'),
    iconSvg: icon => icon === 'lucide:wine' ? '<svg wine>' : undefined,
    warn,
  })
}

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'cwa-page-data-')))
  warn.mockReset()
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('page data config files (#455)', () => {
  test('a class is configured by <Class>/<Class>.ts; other files and folders in page-data are helpers', async () => {
    write('site/app/cwa/page-data/WineData/WineData.ts', `export default defineCwaPageData({ name: 'Wines', hideExtensionTabs: ['stock'] })`)
    write('site/app/cwa/page-data/WineData/options.ts', `throw new Error('read')`)
    write('site/app/cwa/page-data/options.ts', `throw new Error('read')`)
    write('site/app/cwa/page-data/shared/lists.ts', `throw new Error('read')`)

    expect(await load()).toEqual({ WineData: { name: 'Wines', hideExtensionTabs: ['stock'] } })
    expect(pageDataClassNames(source('site').root)).toEqual(['WineData'])
  })

  test('an app with no page-data folder has no config', async () => {
    expect(await load()).toEqual({})
  })

  test('two classes share an option list, imported relatively or through the aliases of the layer the file is in', async () => {
    write('site/app/cwa/page-data/options.ts', `export const YES_NO: { label: string, value: boolean }[] = [{ label: 'Yes', value: false }, { label: 'No', value: true }]`)
    for (const [name, from] of [['One', '../options'], ['Two', '~/cwa/page-data/options'], ['Three', '@@/app/cwa/page-data/options']]) {
      write(`site/app/cwa/page-data/${name}/${name}.ts`, `import { YES_NO } from '${from}'\nexport default defineCwaPageData({ tabs: [{ label: 'Listing', fields: [{ field: 'isHidden', kind: 'segmented', options: YES_NO }] }] })`)
    }

    const config = await load()

    for (const name of ['One', 'Two', 'Three']) {
      expect(config[name]!.tabs![0]!.fields[0]!).toMatchObject({ options: [{ label: 'Yes', value: false }, { label: 'No', value: true }] })
    }
  })

  test('a list can come from a scoped package, which the @ alias never takes over', async () => {
    write('site/node_modules/@acme/lists/package.json', '{ "name": "@acme/lists", "type": "module", "exports": "./index.js" }')
    write('site/node_modules/@acme/lists/index.js', `export const name = 'Wines'`)
    write('site/app/cwa/page-data/WineData/WineData.ts', `import { name } from '@acme/lists'\nexport default defineCwaPageData({ name })`)

    expect(await load()).toEqual({ WineData: { name: 'Wines' } })
  })

  test('defineCwaPageData can be imported from #imports, for an app with implicit auto-imports off', async () => {
    write('site/app/cwa/page-data/WineData/WineData.ts', `import { defineCwaPageData as define } from '#imports'\nexport default define({ name: 'Wines' })`)

    expect(await load()).toEqual({ WineData: { name: 'Wines' } })
  })

  test('an edited file, and an edited file it imports, are read again', async () => {
    write('site/app/cwa/page-data/name.ts', `export const name = 'Wines'`)
    write('site/app/cwa/page-data/WineData/WineData.ts', `import { name } from '../name'\nexport default defineCwaPageData({ name })`)
    await load()
    write('site/app/cwa/page-data/name.ts', `export const name = 'Fine wines'`)
    expect((await load()).WineData!.name).toBe('Fine wines')
    write('site/app/cwa/page-data/WineData/WineData.ts', `export default defineCwaPageData({ name: 'Bottles' })`)
    expect((await load()).WineData!.name).toBe('Bottles')
  })

  test('the highest layer wins key by key: properties merge by name, tabs are replaced whole', async () => {
    write('base/app/cwa/page-data/WineData/WineData.ts', `export default defineCwaPageData({ name: 'Base', hideExtensionTabs: ['stock'], properties: { image: { label: 'Image' }, html: { label: 'Text' } }, tabs: [{ label: 'Base', fields: [] }] })`)
    write('base/app/cwa/page-data/BeerData/BeerData.ts', `export default defineCwaPageData({ name: 'Beers' })`)
    write('site/app/cwa/page-data/WineData/WineData.ts', `export default defineCwaPageData({ name: 'Wines', properties: { html: { label: 'Description' } }, tabs: [{ label: 'Wine', fields: [] }] })`)

    expect(await load({ layers: ['site', 'base'] })).toEqual({
      BeerData: { name: 'Beers' },
      WineData: {
        name: 'Wines',
        hideExtensionTabs: ['stock'],
        properties: { image: { label: 'Image' }, html: { label: 'Description' } },
        tabs: [{ key: 'wine', label: 'Wine', fields: [] }],
      },
    })
  })

  test('an extension\'s file is used until the site has one, and never merged with it', async () => {
    write('shop/page-data/ShopWine/ShopWine.mjs', `export default defineCwaPageData({ name: 'Wines', hideExtensionTabs: ['stock'] })`)
    expect(await load({ extensions: ['shop'] })).toEqual({ ShopWine: { name: 'Wines', hideExtensionTabs: ['stock'] } })

    write('site/app/cwa/page-data/ShopWine/ShopWine.ts', `export default defineCwaPageData({ name: 'Our wines' })`)
    expect(await load({ extensions: ['shop'] })).toEqual({ ShopWine: { name: 'Our wines' } })
  })

  test('a declared field without a label is named after its property', async () => {
    write('site/app/cwa/page-data/WineData/WineData.ts', `export default defineCwaPageData({ tabs: [{ label: 'Wine', fields: [{ field: 'alcoholByVolume', kind: 'number' }, { field: 'seller.name', kind: 'input' }, { field: 'vintage', kind: 'number', label: 'Year' }] }] })`)

    expect((await load()).WineData!.tabs![0]!.fields.map(({ label }) => label)).toEqual(['Alcohol by volume', 'Name', 'Year'])
  })

  test('an option\'s icon becomes its SVG, and an unknown one is left out with a warning', async () => {
    write('site/app/cwa/page-data/WineData/WineData.ts', `export default defineCwaPageData({ tabs: [{ label: 'Wine', fields: [{ field: 'style', kind: 'select', options: [{ label: 'Red', value: 'red', icon: 'lucide:wine' }, { label: 'White', value: 'white', icon: 'lucide:nope' }] }] }] })`)

    expect((await load()).WineData!.tabs![0]!.fields[0]).toMatchObject({ options: [{ label: 'Red', value: 'red', icon: '<svg wine>' }, { label: 'White', value: 'white', icon: undefined }] })
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/"lucide:nope".*WineData/))
  })

  test('a tab named by a string, for an SFC in admin/, is accepted and left out with a warning until those are supported', async () => {
    write('site/app/cwa/page-data/WineData/WineData.ts', `export default defineCwaPageData({ tabs: ['Selling', { label: 'Wine', fields: [] }] })`)

    expect((await load()).WineData!.tabs).toEqual([{ key: 'wine', label: 'Wine', fields: [] }])
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/"Selling".*WineData.*not supported yet/))
  })

  test('a tab\'s key, used in its hash and data-cwa-page-tab, comes from its label in any alphabet', async () => {
    write('site/app/cwa/page-data/WineData/WineData.ts', `export default defineCwaPageData({ tabs: [{ label: 'Tŷ & Stock levels', fields: [] }, { label: '商店', fields: [] }] })`)

    expect((await load()).WineData!.tabs!.map(({ key }) => key)).toEqual(['ty-and-stock-levels', 'tab-2'])
  })

  test.each([
    ['one of the dialog\'s own tabs', `[{ label: 'Routes', fields: [] }]`, [], /WineData.*"Routes"/],
    ['another declared tab', `[{ label: 'Shop', fields: [] }, { label: 'shop', fields: [] }]`, [], /WineData.*"shop"/],
    ['an extension\'s tab', `[{ label: 'Formats', fields: [] }]`, ['formats'], /WineData.*"Formats"/],
  ])('a tab with the key of %s is an error, because only one of them could open', async (_what, tabs, extensionTabs, message) => {
    write('site/app/cwa/page-data/WineData/WineData.ts', `export default defineCwaPageData({ tabs: ${tabs} })`)

    await expect(load({ extensionTabs })).rejects.toThrow(message)
  })

  test('a tab may take the key of an extension tab the class hides, so an app can put its own in its place', async () => {
    write('site/app/cwa/page-data/WineData/WineData.ts', `export default defineCwaPageData({ hideExtensionTabs: ['formats'], tabs: [{ label: 'Formats', fields: [] }] })`)

    expect((await load({ extensionTabs: ['formats'] })).WineData!.tabs![0]!.key).toBe('formats')
  })

  test.each([
    ['exports no object', `export const config = {}`, /WineData\.ts.*default export/],
    ['throws', `throw new Error('broken list')`, /WineData\.ts.*broken list/],
    ['has a field of an unknown kind', `export default defineCwaPageData({ tabs: [{ label: 'Wine', fields: [{ field: 'style', kind: 'picker' }] }] })`, /"style".*WineData.*"picker".*segmented/],
  ])('a file that %s is an error naming it', async (_what, contents, message) => {
    write('site/app/cwa/page-data/WineData/WineData.ts', contents)

    await expect(load()).rejects.toThrow(message)
  })
})
