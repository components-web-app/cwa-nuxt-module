// The contents of each template the module generates, from the build model's plain data.
import type { ComponentGroupDeclarations } from '../../runtime/admin/components/stranded-component-groups'
import type { CwaExtensionArea } from '../../runtime/build-shared/extension-areas'
import type { CwaModuleOptions, CwaPageDataMeta, CwaRuntimeOptions, CwaStyleClasses, SiteConfigParams } from '../../runtime/types'
import { withoutAdminResourceKeys } from './resources'
import type { ComponentNames, CwaResolvedConfig, RegisteredComponent } from './resources'

const json = (value: unknown) => JSON.stringify(value, undefined, 2)

export function themeTemplate(files: string[]) {
  return files.map(file => `@import ${JSON.stringify(file)};\n`).join('')
}

export function componentNamesTemplate({ names, uis, styles }: ComponentNames) {
  const constants = (valuesOf: Record<string, string[]>) => json(Object.fromEntries(names.map(name => [name, Object.fromEntries(valuesOf[name]!.map(value => [value, value]))])))
  return `export const CwaComponentNames = ${json(Object.fromEntries(names.map(name => [name, name])))} as const
export type CwaComponentName = typeof CwaComponentNames[keyof typeof CwaComponentNames]
export const CwaComponentUis = ${constants(uis)} as const
export type CwaComponentUis = { [Name in CwaComponentName]: typeof CwaComponentUis[Name][keyof typeof CwaComponentUis[Name]] }
export const CwaComponentStyles = ${constants(styles)} as const
export type CwaComponentStyles = { [Name in CwaComponentName]: typeof CwaComponentStyles[Name][keyof typeof CwaComponentStyles[Name]] }
`
}

export function loginPathTemplate(loginPath: string) {
  return `export const loginPath: string = ${JSON.stringify(loginPath)}\n`
}

export function extensionMenuTemplate(adminShellRoles: string[]) {
  return `export const adminShellRoles: string[] = ${JSON.stringify(adminShellRoles)}
`
}

export function adminOptionsTemplate({ topBarDefault, startInEditMode }: { topBarDefault: string[] | undefined, startInEditMode: boolean }) {
  return `export const topBarDefault: string[] | undefined = ${topBarDefault ? JSON.stringify(topBarDefault) : 'undefined'}
export const startInEditMode: boolean = ${startInEditMode}
`
}

export function extensionAreasTemplate({ areas, adminRoles, countFiles }: { areas: CwaExtensionArea[], adminRoles: { role: string, label: string }[], countFiles: Record<string, string> }) {
  const loaders = Object.entries(countFiles).map(([segment, file]) => `  ${JSON.stringify(segment)}: () => import(${JSON.stringify(file)}),\n`)
  return `import type { CwaExtensionArea, CwaExtensionCountsModule } from '#cwa/build-shared/extension-areas'
export const extensionAreas: CwaExtensionArea[] = ${json(areas)}
export const extensionAdminRoles: { role: string, label: string }[] = ${json(adminRoles)}
export const extensionCounts: Record<string, () => Promise<CwaExtensionCountsModule>> = {
${loaders.join('')}}
`
}

export function componentGroupDeclarationsTemplate(declarations: ComponentGroupDeclarations) {
  return `import type { ComponentGroupDeclarations } from '#cwa/admin/components/stranded-component-groups'
export const componentGroupDeclarations: ComponentGroupDeclarations = ${json(declarations)}
`
}

export function cwaConfigTemplate({ resourcesConfig, uiConfig, layoutsConfig, pagesConfig }: CwaResolvedConfig<RegisteredComponent>) {
  return `import type { CwaResourcesMeta, CwaTemplateConfig, CwaUiVariantConfig } from '#cwa/types'
export const resourcesConfig: CwaResourcesMeta = ${json(withoutAdminResourceKeys(resourcesConfig))}
export const uiConfig: Record<string, CwaUiVariantConfig> = ${json(uiConfig)}
export const layoutsConfig: Record<string, CwaTemplateConfig> = ${json(layoutsConfig)}
export const pagesConfig: Record<string, CwaTemplateConfig> = ${json(pagesConfig)}
`
}

export function pageDataTemplate(pageDataConfig: Record<string, CwaPageDataMeta>) {
  return `import type { CwaPageDataMeta } from '#cwa/types'
export const pageDataConfig: Record<string, CwaPageDataMeta> = ${json(pageDataConfig)}
`
}

export function stylesTemplate(styleClasses: CwaStyleClasses) {
  return `import type { CwaStyleClasses } from '#cwa/types'
export const styleClasses: CwaStyleClasses = ${json(styleClasses)}
`
}

export function optionsTemplate(options: CwaRuntimeOptions, packageInfo: { version: string, name: string }) {
  return `import type { CwaRuntimeOptions } from '#cwa/types';
export const options:CwaRuntimeOptions = ${json(options)}
export const currentModulePackageInfo:{ version: string, name: string } = ${json(packageInfo)}
`
}

export function renderOptionsTemplate(pageCache: CwaModuleOptions['pageCache']) {
  return `import type { CwaModuleOptions } from '#cwa/types'
export const pageCache: CwaModuleOptions['pageCache'] = ${json(pageCache ?? {})}
`
}

export function serverOptionsTemplate(options: { siteConfig: Partial<SiteConfigParams> | undefined, loginPath: string }) {
  return `export const options = ${json(options)}
`
}
