import { describe, expect, test } from 'vitest'
import { cwaFileKind, indexCwaFiles, layerOf, layerPriority, mergeCwaConfigDeclarations, resolveCwaLayers, resolveLayerAlias } from './cwa-layers'

const site = '/site/app/cwa'
const theme = '/site/node_modules/.pnpm/theme/app/cwa'
const base = '/site/base/app/cwa'
const shop = '/site/node_modules/shop/cwa'

const file = (filePath: string, pascalName: string) => ({ filePath, pascalName })
const names = (files: { pascalName: string }[]) => files.map(({ pascalName }) => pascalName)

function index(registered: ReturnType<typeof file>[], layerFiles: ReturnType<typeof file>[] = []) {
  return indexCwaFiles({ registered, layerFiles, siteRoots: [site, theme, base], extensionRoots: [shop] })
}

describe('the layers read for cwa/', () => {
  test('are every Nuxt layer in order but the app itself and the module\'s own layer', () => {
    expect(resolveCwaLayers([
      { app: '/site/app/', root: '/site/' },
      { app: '/theme/app/', root: '/theme/' },
      { app: '/base/', root: '/base/' },
      { app: '/cwa/dist/layer/', root: '/cwa/dist/layer/' },
    ], '/cwa/dist/layer')).toEqual([
      { cwa: '/theme/app/cwa', app: '/theme/app', root: '/theme' },
      { cwa: '/base/cwa', app: '/base', root: '/base' },
    ])
  })

  test('rank below the app\'s default priority of 1 and above an extension\'s 0, highest layer first', () => {
    const priorities = [1, layerPriority(0, 3), layerPriority(1, 3), layerPriority(2, 3), 0]

    expect(priorities).toEqual([...new Set(priorities)].sort((a, b) => b - a))
    expect(priorities).toHaveLength(5)
  })
})

describe('a path in a layer\'s file', () => {
  const layers = [
    { cwa: '/site/layers/cwa', app: '/site/layers', root: '/site' },
    { cwa: base, app: '/site/layers/base/app', root: '/site/layers/base' },
  ]

  test('belongs to the innermost layer holding it', () => {
    expect(layerOf('/site/layers/base/app/cwa/pages/Page.vue', layers)).toBe(layers[1])
    expect(layerOf('/site/app/cwa/pages/Page.vue', layers)).toBeUndefined()
    expect(layerOf('/site/layers/base/application/Page.vue', [layers[1]!])).toBeUndefined()
  })

  test.each([
    ['~/parts/Main.vue', '/site/layers/base/app/parts/Main.vue'],
    ['@/parts/Main.vue', '/site/layers/base/app/parts/Main.vue'],
    ['~~/shared/Main.vue', '/site/layers/base/shared/Main.vue'],
    ['@@/shared/Main.vue', '/site/layers/base/shared/Main.vue'],
    ['@acme/ui/Main.vue', '@acme/ui/Main.vue'],
    ['./Main.vue', './Main.vue'],
    ['/preview.webp', '/preview.webp'],
  ])('resolves %s as Nuxt does in that layer', (source, resolved) => {
    expect(resolveLayerAlias(source, layers[1])).toBe(resolved)
  })

  test('is left to the app\'s aliases outside a layer', () => {
    expect(resolveLayerAlias('~/parts/Main.vue', undefined)).toBe('~/parts/Main.vue')
  })
})

describe('the kind of a cwa/ file', () => {
  test.each([
    ['components/Hero/Hero.vue', 'component'],
    ['components/Hero/ui/Wide.vue', 'ui'],
    ['components/Hero/admin/Tab.vue', 'tab'],
    ['components/Hero/admin/more/Tab.vue', 'tab'],
    ['components/Hero/Helper.vue', undefined],
    ['components/Hero/_parts/Helper.vue', undefined],
    ['components/Hero/ui/_parts/Helper.vue', undefined],
    ['layouts/Primary.vue', 'layout'],
    ['pages/Primary.vue', 'page'],
    ['pages/admin/Tab.vue', undefined],
  ])('%s is %s in the app, a layer and an extension', (path, kind) => {
    expect([site, base, shop].map(root => cwaFileKind(`${root}/${path}`, [site, theme, base, shop]))).toEqual([kind, kind, kind])
  })

  test('is read inside the cwa folder only, so a layer installed under a folder named admin keeps its page templates', () => {
    expect(cwaFileKind('/srv/admin/theme/cwa/pages/Primary.vue', ['/srv/admin/theme/cwa'])).toBe('page')
  })
})

describe('defineCwaConfig through the layers', () => {
  const none = { components: {}, ui: {}, layouts: {}, pages: {} }

  test('merges by key, the higher layer winning, and styles by style key, so a layer adds or changes a style and never removes one', () => {
    const dark = { label: 'Dark', classes: 'dark' }
    const wide = { label: 'Wide', classes: 'wide' }
    const widest = { label: 'Widest', classes: 'widest' }
    const tall = { label: 'Tall', classes: 'tall' }

    expect(mergeCwaConfigDeclarations([
      { ...none, components: { Hero: { name: 'Site hero', styles: { tall } } } },
      { ...none, components: { Hero: { name: 'Theme hero', allowMultiple: false, styles: { wide: widest } } } },
      { ...none, components: { Hero: { name: 'Hero', allowMultiple: true, icon: 'rich-text', styles: { dark, wide } }, Card: { name: 'Card' } } },
    ]).components).toEqual({
      Hero: { name: 'Site hero', allowMultiple: false, icon: 'rich-text', styles: { dark, wide: widest, tall } },
      Card: { name: 'Card' },
    })
  })

  test('a higher layer without styles, or without any config, keeps the lower layer\'s', () => {
    const styles = { dark: { label: 'Dark', classes: 'dark' } }

    expect(mergeCwaConfigDeclarations([
      { ...none, layouts: { Primary: { name: 'Site' } } },
      { ...none, layouts: { Primary: { styles }, Other: { styles } }, ui: { CwaComponentHeroUiWide: { name: 'Wide' } } },
    ])).toEqual({ ...none, layouts: { Primary: { name: 'Site', styles }, Other: { styles } }, ui: { CwaComponentHeroUiWide: { name: 'Wide' } } })
  })
})

describe('the files of one registered component', () => {
  test('are listed highest layer first, the replaced ones included, whatever the case of their paths', () => {
    const { filesOf, kindOf } = index(
      [file(`${theme}/components/hero/ui/Primary.vue`, 'CwaComponentHeroUiPrimary')],
      [file(`${base}/components/Hero/ui/primary.vue`, 'CwaComponentHeroUiPrimary'), file(`${theme}/components/hero/ui/Primary.vue`, 'CwaComponentHeroUiPrimary')],
    )

    expect(filesOf('CwaComponentHeroUiPrimary').map(({ filePath }) => filePath)).toEqual([
      `${theme}/components/hero/ui/Primary.vue`,
      `${base}/components/Hero/ui/primary.vue`,
    ])
    expect(kindOf(file(`${theme}/components/hero/ui/Primary.vue`, 'CwaComponentHeroUiPrimary'))).toBe('ui')
  })

  test('make it what any of them is, so a theme\'s Hero/index.vue or Hero/hero.vue stays a component', () => {
    const replacement = file(`${theme}/components/Hero/index.vue`, 'CwaComponentHero')

    expect(index([replacement], [file(`${base}/components/Hero/Hero.vue`, 'CwaComponentHero')]).kindOf(replacement)).toBe('component')
    expect(index([replacement]).kindOf(replacement)).toBeUndefined()
  })

  test('leave out one whose component an app has unregistered', () => {
    expect(index([], [file(`${base}/layouts/Old.vue`, 'CwaLayoutOld')]).filesOf('CwaLayoutOld')).toEqual([])
  })
})

describe('the tabs and UI variants of a component', () => {
  test('come from every layer\'s folder for it, base\'s first, so swapping the theme never reorders them', () => {
    const { partsOf } = index([
      file(`${site}/components/Hero/admin/SiteTab.vue`, 'CwaComponentHeroAdminSiteTab'),
      file(`${theme}/components/hero/admin/LinkTab.vue`, 'CwaComponentHeroAdminLinkTab'),
      file(`${theme}/components/hero/admin/AThemeTab.vue`, 'CwaComponentHeroAdminAThemeTab'),
      file(`${base}/components/Hero/Hero.vue`, 'CwaComponentHero'),
      file(`${base}/components/Hero/admin/ContentTab.vue`, 'CwaComponentHeroAdminContentTab'),
      file(`${base}/components/HeroBanner/admin/BannerTab.vue`, 'CwaComponentHeroBannerAdminBannerTab'),
      file(`${theme}/components/hero/ui/Wide.vue`, 'CwaComponentHeroUiWide'),
    ], [file(`${base}/components/Hero/admin/LinkTab.vue`, 'CwaComponentHeroAdminLinkTab')])

    expect(names(partsOf('Hero', 'tab'))).toEqual(['CwaComponentHeroAdminContentTab', 'CwaComponentHeroAdminLinkTab', 'CwaComponentHeroAdminAThemeTab', 'CwaComponentHeroAdminSiteTab'])
    expect(names(partsOf('Hero', 'ui'))).toEqual(['CwaComponentHeroUiWide'])
  })

  test('are found for a built-in type no layer has a component file for', () => {
    const { partsOf } = index([
      file(`${site}/components/Form/ui/Contact.vue`, 'CwaComponentFormUiContact'),
      file(`${base}/components/Form/admin/FormTab.vue`, 'CwaComponentFormAdminFormTab'),
    ])

    expect(names(partsOf('Form', 'ui'))).toEqual(['CwaComponentFormUiContact'])
    expect(names(partsOf('Form', 'tab'))).toEqual(['CwaComponentFormAdminFormTab'])
  })

  test('are one for a name registered twice, as a .client and a .server file are', () => {
    const { partsOf } = index([
      file(`${site}/components/Form/ui/Map.client.vue`, 'CwaComponentFormUiMap'),
      file(`${base}/components/Form/ui/Map.server.vue`, 'CwaComponentFormUiMap'),
    ])

    expect(names(partsOf('Form', 'ui'))).toEqual(['CwaComponentFormUiMap'])
  })

  test('are kept apart for two types whose names differ only by case', () => {
    const { partsOf } = index([
      file(`${site}/components/CTA/CTA.vue`, 'CwaComponentCTA'),
      file(`${site}/components/CTA/ui/Big.vue`, 'CwaComponentCTAUiBig'),
      file(`${base}/components/Cta/Cta.vue`, 'CwaComponentCta'),
      file(`${base}/components/Cta/ui/Small.vue`, 'CwaComponentCtaUiSmall'),
    ])

    expect(names(partsOf('CTA', 'ui'))).toEqual(['CwaComponentCTAUiBig'])
    expect(names(partsOf('Cta', 'ui'))).toEqual(['CwaComponentCtaUiSmall'])
  })

  test('never mix an extension\'s with the app\'s or a layer\'s', () => {
    const parts = [
      file(`${base}/components/ShopPrice/admin/LayerTab.vue`, 'CwaComponentShopPriceAdminLayerTab'),
      file(`${shop}/components/ShopPrice/admin/ShopTab.vue`, 'CwaComponentShopPriceAdminShopTab'),
    ]

    expect(names(index([file(`${theme}/components/ShopPrice/ShopPrice.vue`, 'CwaComponentShopPrice'), ...parts]).partsOf('ShopPrice', 'tab'))).toEqual(['CwaComponentShopPriceAdminLayerTab'])
    expect(names(index([file(`${shop}/components/ShopPrice/ShopPrice.vue`, 'CwaComponentShopPrice'), ...parts]).partsOf('ShopPrice', 'tab'))).toEqual(['CwaComponentShopPriceAdminShopTab'])
  })
})
