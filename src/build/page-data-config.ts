// Loads each page data class's cwa/page-data config file for the admin-only page data template.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createJiti } from 'jiti'
import slugify from 'slugify'
import type { CwaPageDataConfig, CwaPageDataField, CwaPageDataFieldMeta, CwaPageDataMeta, CwaPageDataTabMeta } from '../runtime/types'

export interface PageDataLayer {
  root: string
  alias: Record<string, string>
}

interface PageDataConfigInput {
  layers: PageDataLayer[]
  extensionRoots: string[]
  extensionTabs: string[]
  imports: string
  iconSvg: (icon: string) => string | undefined
  warn: (message: string) => void
}

const FOLDER = 'page-data'
const EXTENSIONS = ['ts', 'mts', 'js', 'mjs']
const DIALOG_TABS = ['details', 'routes', 'info']
const KINDS: CwaPageDataField['kind'][] = ['input', 'textarea', 'number', 'toggle', 'select', 'segmented', 'multiSelect', 'date']

function classFile(root: string, name: string) {
  return EXTENSIONS.map(extension => join(root, FOLDER, name, `${name}.${extension}`)).find(file => existsSync(file))
}

export function pageDataClassNames(root: string) {
  const dir = join(root, FOLDER)
  return existsSync(dir) ? readdirSync(dir).filter(name => classFile(root, name)) : []
}

export function isPageDataFile(filePath: string, roots: string[]) {
  return roots.some(root => filePath.startsWith(`${join(root, FOLDER)}/`))
}

async function readConfig(file: string, alias: Record<string, string>): Promise<CwaPageDataConfig> {
  let config: CwaPageDataConfig | undefined
  try {
    config = (await createJiti(file, { alias, moduleCache: false, interopDefault: false }).import<{ default?: CwaPageDataConfig }>(file)).default
  }
  catch (error) {
    throw new Error(`${file} could not be read: ${error instanceof Error ? error.message : error}`, { cause: error })
  }
  if (typeof config !== 'object' || config === null) {
    throw new Error(`${file} has no default export. Write export default defineCwaPageData({ … }).`)
  }
  return config
}

function mergeConfig(lower: CwaPageDataConfig, higher: CwaPageDataConfig): CwaPageDataConfig {
  const merged = { ...lower, ...higher }
  if (lower.properties && higher.properties) {
    merged.properties = { ...lower.properties, ...higher.properties }
  }
  return merged
}

function readableLabel(field: string) {
  const words = field.split('.').at(-1)!.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function resolveTabs(name: string, { tabs = [], hideExtensionTabs = [] }: CwaPageDataConfig, { extensionTabs, iconSvg, warn }: PageDataConfigInput): CwaPageDataTabMeta[] {
  const taken = new Set([...DIALOG_TABS, ...extensionTabs.filter(key => !hideExtensionTabs.includes(key))])

  function resolveField(field: CwaPageDataField): CwaPageDataFieldMeta {
    if (!KINDS.includes(field.kind)) {
      throw new Error(`the field "${field.field}" of the page data ${name} has the unknown kind "${field.kind}". Use one of ${KINDS.join(', ')}.`)
    }
    const { label = readableLabel(field.field) } = field
    if (!('options' in field)) {
      return { ...field, label }
    }
    const options = field.options.map(({ icon, ...option }) => {
      const svg = icon && iconSvg(icon)
      icon && !svg && warn(`the icon "${icon}" in the page data ${name} is not a lucide icon, so it is left out.`)
      return icon ? { ...option, icon: svg } : option
    })
    return { ...field, label, options }
  }

  return tabs.flatMap((tab, index) => {
    if (typeof tab === 'string') {
      warn(`the tab "${tab}" of the page data ${name} is left out, because tabs from its admin folder are not supported yet.`)
      return []
    }
    const key = slugify(tab.label, { lower: true, strict: true }) || `tab-${index + 1}`
    if (taken.has(key)) {
      throw new Error(`the page data ${name} declares a tab "${tab.label}", but its page settings already have a tab "${key}". Rename it, or hide an extension's tab with hideExtensionTabs.`)
    }
    taken.add(key)
    return [{ key, label: tab.label, fields: tab.fields.map(resolveField) }]
  })
}

export async function loadPageDataConfig(input: PageDataConfigInput): Promise<Record<string, CwaPageDataMeta>> {
  const { layers, extensionRoots, imports } = input
  Object.assign(globalThis, { defineCwaPageData: (config: CwaPageDataConfig) => config })

  const configs: Record<string, CwaPageDataConfig> = {}
  for (const { root, alias } of layers.toReversed()) {
    for (const name of pageDataClassNames(root)) {
      configs[name] = mergeConfig(configs[name] ?? {}, await readConfig(classFile(root, name)!, { ...alias, '#imports': imports }))
    }
  }
  for (const root of extensionRoots) {
    for (const name of pageDataClassNames(root)) {
      configs[name] ??= await readConfig(classFile(root, name)!, { '#imports': imports })
    }
  }

  return Object.fromEntries(Object.entries(configs)
    .sort(([a], [b]) => a < b ? -1 : 1)
    .map(([name, config]) => [name, { ...config, ...(config.tabs && { tabs: resolveTabs(name, config, input) }) } as CwaPageDataMeta]))
}
