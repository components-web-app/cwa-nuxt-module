// @vitest-environment node
// Runs the build model over a real fixture tree of an app, a layer and an extension.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { icons } from '@iconify-json/lucide'
import { describe, expect, test, vi } from 'vitest'
import type { CwaExtension } from '../extensions'
import { componentNames, componentNamesTemplate, createCwaBuild, cwaConfigTemplate, styleClasses, themeTemplate } from '.'
import type { CwaBuildReaders, RegisteredComponent } from '.'

const MODULE_ROOT = resolve(__dirname, '../../..')
const ROOT = join(MODULE_ROOT, 'test/fixtures/cwa-build')
const APP_CWA = join(ROOT, 'app/cwa')
const THEME = join(ROOT, 'theme')
const THEME_CWA = join(THEME, 'app/cwa')
const EXTENSION = join(ROOT, 'extension')
const FOLDER_PREFIXES = { components: 'CwaComponent', layouts: 'CwaLayout', pages: 'CwaPage' }

const shop: CwaExtension = { name: '@acme/shop', prefix: 'Shop', label: 'Shop', dir: EXTENSION, pageDataTabs: [{ key: 'pricing', label: 'Pricing', file: '/pricing.vue', forTypesWithProperty: 'price' }] }

function isFile(filePath: string) {
  try {
    return statSync(filePath).isFile()
  }
  catch {
    return false
  }
}

function nuxtName(prefix: string, relativePath: string) {
  const segments = relativePath.replace(/\.vue$/, '').split('/')
  return prefix + segments
    .filter((segment, index) => segment.toLowerCase() !== segments[index - 1]?.toLowerCase())
    .map(segment => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join('')
}

function scanCwaFolders(root: string): RegisteredComponent[] {
  return Object.entries(FOLDER_PREFIXES).flatMap(([folder, prefix]) => {
    const dir = join(root, folder)
    const files = existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.vue')).sort() : []
    return files.map(file => ({ pascalName: nuxtName(prefix, file), filePath: join(dir, file), global: true as const }))
  })
}

function registeredComponents() {
  const scanned = [APP_CWA, THEME_CWA, EXTENSION].flatMap(scanCwaFolders)
  return scanned.filter((component, index) => scanned.findIndex(({ pascalName }) => pascalName === component.pascalName) === index)
}

const warn = vi.fn()
const warnOnce = vi.fn()

function readers(overrides: Partial<CwaBuildReaders> = {}): CwaBuildReaders {
  return {
    readFile: (filePath) => {
      try {
        return readFileSync(filePath, 'utf8')
      }
      catch {
        return undefined
      }
    },
    isFile,
    readDirectory: (dirPath) => {
      try {
        return readdirSync(dirPath, { withFileTypes: true })
      }
      catch {
        return []
      }
    },
    lucideIcons: () => icons,
    layerFiles: () => scanCwaFolders(THEME_CWA),
    resolveAlias: source => source,
    resolvePackage: () => undefined,
    ...overrides,
  }
}

function build({ extensions = [shop], ...overrides }: { extensions?: CwaExtension[] } & Partial<CwaBuildReaders> = {}) {
  return createCwaBuild({
    readers: readers(overrides),
    appCwaDir: APP_CWA,
    srcDir: join(ROOT, 'app'),
    rootDir: ROOT,
    layers: [{ cwa: THEME_CWA, app: join(THEME, 'app'), root: THEME }],
    themeRoots: [ROOT, THEME],
    extensions,
    componentGroupFile: join(MODULE_ROOT, 'src/runtime/templates/components/main/ComponentGroup.vue'),
    pageDataImports: join(MODULE_ROOT, 'src/runtime/composables/public/define-cwa-page-data'),
    warn,
    warnOnce,
  })
}

const warnings = () => warnOnce.mock.calls.map(([message]) => String(message))

describe('the build model over a fixture app, a layer and an extension', () => {
  test('resolves each component\'s config, manager tabs and UI variants across the app and its layers', () => {
    const { resourcesConfig } = build().config(registeredComponents())

    expect(resourcesConfig.Hero).toEqual({
      name: 'Hero',
      description: 'A large **banner**',
      managerTabs: ['CwaComponentHeroAdminSeo'],
      ui: ['CwaComponentHeroUiTall', 'CwaComponentHeroUiWide'],
      styles: { dark: { label: 'Dark', classes: 'bg-black' } },
    })
    expect(resourcesConfig.Form).toEqual({ name: 'Form', description: expect.stringContaining('A form from the API'), managerTabs: [], ui: [] })
    expect(resourcesConfig.ShopPrice).toEqual({ name: 'Shop Price', managerTabs: [], ui: ['CwaComponentShopPriceUiCompact'] })
  })

  test('a variant without styles inherits the primary\'s and one with styles replaces them', () => {
    const { uiConfig } = build().config(registeredComponents())

    expect(uiConfig.CwaComponentHeroUiWide!.styles).toEqual({ dark: { label: 'Dark', classes: 'bg-black' } })
    expect(uiConfig.CwaComponentHeroUiTall!.styles).toEqual({ light: { label: 'Light', classes: 'bg-white' } })
  })

  test('styleClasses holds only the classes of each component, variant, layout and page that has styles', () => {
    expect(styleClasses(build().config(registeredComponents()))).toEqual({
      CwaComponentHero: { dark: 'bg-black' },
      CwaComponentHeroUiWide: { dark: 'bg-black' },
      CwaComponentHeroUiTall: { light: 'bg-white' },
    })
  })

  test('component names list each <Name>/<Name>.vue and Form, with default first and every style key', () => {
    const names = componentNames(build().config(registeredComponents()))

    expect(names).toEqual({
      names: ['Card', 'Hero', 'ShopPrice', 'Form'],
      uis: { Card: ['default'], Hero: ['default', 'Tall', 'Wide'], ShopPrice: ['default', 'Compact'], Form: ['default'] },
      styles: { Card: [], Hero: ['dark', 'light', 'dark'], ShopPrice: [], Form: [] },
    })
    expect(componentNamesTemplate(names)).toBe(`export const CwaComponentNames = {
  "Card": "Card",
  "Hero": "Hero",
  "ShopPrice": "ShopPrice",
  "Form": "Form"
} as const
export type CwaComponentName = typeof CwaComponentNames[keyof typeof CwaComponentNames]
export const CwaComponentUis = {
  "Card": {
    "default": "default"
  },
  "Hero": {
    "default": "default",
    "Tall": "Tall",
    "Wide": "Wide"
  },
  "ShopPrice": {
    "default": "default",
    "Compact": "Compact"
  },
  "Form": {
    "default": "default"
  }
} as const
export type CwaComponentUis = { [Name in CwaComponentName]: typeof CwaComponentUis[Name][keyof typeof CwaComponentUis[Name]] }
export const CwaComponentStyles = {
  "Card": {},
  "Hero": {
    "dark": "dark",
    "light": "light"
  },
  "ShopPrice": {},
  "Form": {}
} as const
export type CwaComponentStyles = { [Name in CwaComponentName]: typeof CwaComponentStyles[Name][keyof typeof CwaComponentStyles[Name]] }
`)
  })

  test('a ui/Default.vue is left out and warned about once for the same components, and again when they change', () => {
    const cwaBuild = build()
    const components = registeredComponents()

    const defaultWarnings = () => warnings().filter(message => message.includes('ui/Default.vue'))
    const message = `${join(APP_CWA, 'components/Hero/ui/Default.vue')} is not one of Hero's UIs, because default is the name of the component itself (Hero/Hero.vue) in allowedComponents. Rename the file.`

    expect(cwaBuild.config(components).resourcesConfig.Hero!.ui).not.toContain('CwaComponentHeroUiDefault')
    cwaBuild.config(components)
    expect(defaultWarnings()).toEqual([message])

    cwaBuild.config([...components])
    expect(defaultWarnings()).toEqual([message, message])
  })

  test('a defineCwaConfig that is not an object literal is ignored and warned about', () => {
    const { resourcesConfig } = build().config(registeredComponents())

    expect(resourcesConfig.Card).toEqual({ name: 'Card', managerTabs: [], ui: [] })
    expect(warnings()).toContainEqual(expect.stringMatching(/^the defineCwaConfig in \S+\/theme\/app\/cwa\/components\/Card\/Card\.vue is ignored, because/))
  })

  test('group declarations list each template\'s literal groups and warn once that an unclassifiable location turns the check off', () => {
    const declarations = build().componentGroupDeclarations(registeredComponents())

    expect(declarations.CwaLayoutPrimary).toEqual([{ reference: 'top', location: 'layout' }])
    expect(declarations.CwaPageLanding).toEqual([{ reference: null, location: 'unknown' }])
    expect(warnings().filter(message => message.includes('stranded component group'))).toEqual([
      expect.stringContaining(`because ${join(APP_CWA, 'pages/Landing.vue')} binds reference at a location that cannot be classified`),
    ])
  })

  test('each Vue file is parsed once per cycle whichever scanner asks first', () => {
    const readFile = vi.fn(readers().readFile)
    const components = registeredComponents()
    const reads = () => readFile.mock.calls.map(([filePath]) => filePath).filter(filePath => filePath.endsWith('.vue'))

    const cwaBuild = build({ readFile })
    cwaBuild.config(components)
    cwaBuild.componentGroupDeclarations(components)

    expect(reads()).toContain(join(APP_CWA, 'layouts/Primary.vue'))
    expect(reads()).toEqual([...new Set(reads())])

    const firstCycle = reads().length
    build({ readFile }).config(components)
    expect(reads().slice(firstCycle)).toContain(join(APP_CWA, 'layouts/Primary.vue'))
  })

  test('the admin resources template takes a layer\'s icon.svg and keeps descriptions out of cwa-config', () => {
    const cwaBuild = build()
    const config = cwaBuild.config(registeredComponents())

    expect(cwaBuild.adminResourcesTemplate(config)).toContain('"Card": { icon: "file:Card" }')
    expect(cwaBuild.adminResourcesTemplate(config)).toContain('<path d=\\"M2 2h20v20H2z\\"/>')
    expect(cwaBuild.adminResourcesTemplate(config)).toContain('"Hero": { description: "A large banner", descriptionHtml: "<p>A large <strong>banner</strong></p>" }')
    expect(cwaConfigTemplate(config)).not.toContain('"description"')
  })

  test('page data config is read from the app, the layer and the extension, with the extension\'s tab keys', async () => {
    expect(await build().pageDataConfig()).toEqual({
      ShopOfferData: { name: 'Offer' },
      WineData: { name: 'Wine', pluralName: 'Wines', tabs: [{ key: 'cellar', label: 'Cellar', fields: [] }] },
    })

    await expect(build({ extensions: [{ ...shop, pageDataTabs: [{ key: 'cellar', label: 'Cellar', file: '/cellar.vue', forTypesWithProperty: 'vintage' }] }] }).pageDataConfig())
      .rejects.toThrow('the page data WineData declares a tab "Cellar", but its page settings already have a tab "cellar"')
  })

  test('theme.css files are imported lowest layer first', () => {
    expect(themeTemplate(build().themeFiles())).toBe(`@import ${JSON.stringify(join(THEME, 'theme.css'))};\n@import ${JSON.stringify(join(ROOT, 'theme.css'))};\n`)
  })

  test('an extension is checked against its own folder\'s names, and an app file with the same name is reported as replacing it', () => {
    const cwaBuild = build()
    const appShopPrice = { pascalName: 'CwaComponentShopPrice', filePath: join(APP_CWA, 'components/ShopPrice/ShopPrice.vue'), global: true as const }

    expect(() => cwaBuild.checkExtensions([])).not.toThrow()
    expect(cwaBuild.extensionOverrides([appShopPrice])).toEqual(['app/cwa/components/ShopPrice/ShopPrice.vue replaces ShopPrice from @acme/shop'])
  })

  test('a defineCwaConfig outside the scanned files names the folder of its own layer', () => {
    const cwaBuild = build()

    expect(cwaBuild.configCallSiteWarning(join(THEME, 'app/components/Other.vue'))).toContain('only reads it in theme/app/cwa/components/<Type>/<Type>.vue')
    expect(cwaBuild.configCallSiteWarning(join(THEME_CWA, 'components/Hero/ui/Tall.vue'))).toBeUndefined()
  })
})
