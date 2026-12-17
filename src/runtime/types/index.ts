// Shared types for component config, page data config, site settings and module options.
import type { ImageDownscaleOptions } from '../composables/internal/image-downscale'
import type { DefineComponent, GlobalComponents } from 'vue'
import type { CwaComponentName, CwaComponentStyles, CwaComponentUis } from '#build/cwa-component-names'

export type GlobalComponentNames = keyof GlobalComponents

export type ModelValue = undefined | string | number | boolean | object | null | (string | number | boolean | object)[]

export interface SelectOption {
  label: string
  value: ModelValue
  disabled?: boolean
}

export type CwaAllowedComponentRule = {
  [Name in CwaComponentName]: { component: Name, ui?: CwaComponentUis[Name][], styles?: CwaComponentStyles[Name][] }
}[CwaComponentName]

export type CwaAllowedComponent = CwaComponentName | CwaAllowedComponentRule

export type ManagerTab = GlobalComponentNames | DefineComponent<object, object, any>
export type ComponentUi = GlobalComponentNames

declare global {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface CwaLucideIconNames {}
}

export type LucideIconName = keyof CwaLucideIconNames & string

export type CwaComponentKind = 'heading' | 'rich-text' | 'image' | 'gallery' | 'carousel' | 'video' | 'hero' | 'banner'
  | 'card' | 'card-grid' | 'section' | 'media-text' | 'columns' | 'container' | 'link' | 'button' | 'link-group' | 'tabs'
  | 'accordion' | 'quote' | 'testimonial' | 'form' | 'newsletter' | 'sign-up' | 'collection' | 'articles' | 'table'
  | 'steps' | 'file' | 'chart' | 'heatmap' | 'map' | 'contact' | 'social' | 'person' | 'people' | 'notice'

export interface CwaStyle {
  label: string
  classes: string
}

export interface CwaStyles {
  [key: string]: CwaStyle
}

export interface CwaTemplateConfig {
  name?: string
  styles?: CwaStyles
}

export interface CwaUiVariantConfig {
  name?: string
  styles?: CwaStyles
  allowMultiple?: boolean
}

export interface CwaComponentMeta extends CwaTemplateConfig, CwaUiVariantConfig {
  instantAdd?: boolean
  defaultData?: Record<any, any>
}

export interface CwaComponentAdminConfig {
  description?: string
  icon?: CwaComponentKind | `lucide:${LucideIconName}` | `./${string}.svg`
  group?: string
  image?: string
}

export interface CwaComponentConfig extends CwaComponentMeta, CwaComponentAdminConfig {}

export interface CwaResourceMeta extends CwaComponentMeta {
  managerTabs?: ManagerTab[]
  ui?: ComponentUi[]
}

export interface CwaResourceConfig extends CwaResourceMeta, CwaComponentAdminConfig {}

export interface CwaResourcesMeta {
  [type: string]: CwaResourceMeta
}

export interface CwaResourcesConfig {
  [type: string]: CwaResourceConfig
}

export interface CwaStyleClasses {
  [componentName: string]: {
    [key: string]: string
  }
}

export interface CwaPageDataOption {
  label: string
  value: ModelValue
  icon?: `lucide:${LucideIconName}`
}

interface CwaPageDataFieldBase {
  field: string
  label?: string
  info?: string
}

interface CwaPageDataValueField extends CwaPageDataFieldBase {
  requiredOnCreate?: boolean
}

export type CwaPageDataField = (CwaPageDataFieldBase & { kind: 'toggle' })
  | (CwaPageDataValueField & { kind: 'input' | 'textarea' | 'date' })
  | (CwaPageDataValueField & { kind: 'number', min?: number, max?: number, step?: number })
  | (CwaPageDataValueField & { kind: 'select' | 'segmented' | 'multiSelect', options: CwaPageDataOption[] })

export interface CwaPageDataTab {
  label: string
  fields: CwaPageDataField[]
}

export interface CwaPageDataConfig {
  name?: string
  pluralName?: string
  properties?: { [propertyName: string]: { label?: string } }
  tabs?: (CwaPageDataTab | string)[]
  hideExtensionTabs?: string[]
}

export interface CwaPageDataMeta extends Omit<CwaPageDataConfig, 'tabs'> {
  tabs?: CwaPageDataTabMeta[]
}

export interface CwaPageDataTabMeta {
  key: string
  label: string
  fields: CwaPageDataFieldMeta[]
}

export interface CwaPageDataFieldMeta {
  field: string
  kind: CwaPageDataField['kind']
  label: string
  info?: string
  requiredOnCreate?: boolean
  min?: number
  max?: number
  step?: number
  options?: { label: string, value: ModelValue, icon?: string }[]
}

export type SiteConfigParams = {
  indexable: boolean
  robotsAllowNonSeoCrawlers: boolean
  robotsAllowAiBots: boolean
  robotsText: string
  robotsRemoveSitemap: boolean
  sitemapEnabled: boolean
  siteName: string
  fallbackTitle: boolean
  concatTitle: boolean
  maintenanceModeEnabled: boolean
  sitemapXml: string
  canonicalUrl: string
  idleTimeoutMinutes?: string
  twoFactorSetupSkipDays?: string | null
  idleTimeoutRoles?: string | null
}

export type SiteConfigChanges = { [Key in keyof SiteConfigParams]?: SiteConfigParams[Key] | null }

export type CwaRenderSiteConfig = Pick<SiteConfigParams, 'siteName' | 'fallbackTitle' | 'concatTitle'>

export type CwaSiteConfig = CwaRenderSiteConfig & Partial<SiteConfigParams>

export interface CwaModuleOptions {
  storeName: string
  siteConfig: Partial<SiteConfigParams>
  pagesDepth?: number
  routeCacheLimit?: number
  staticRender?: boolean
  auth?: {
    clearCachesOnSessionEnd?: string[]
    loginPath?: string
  }
  realtime?: {
    enabled?: boolean
  }
  admin?: {
    topBar?: string[]
    startInEditMode?: boolean
  }
  upload?: {
    image?: Partial<ImageDownscaleOptions>
  }
  pageCache?: {
    enabled?: boolean
    sharedMaxAge?: number
    staleWhileRevalidate?: number
  }
  sitemapCache?: {
    sharedMaxAge?: number
    staleWhileRevalidate?: number
  }
  csp?: false | {
    scriptSrc?: string[]
    edgeNonce?: boolean
    reportOnly?: boolean
  }
  layoutName?: string
}

export type CwaRuntimeOptions = Pick<CwaModuleOptions, 'storeName' | 'siteConfig' | 'routeCacheLimit' | 'realtime' | 'upload' | 'layoutName'> & {
  staticRender: boolean
  pageCacheEnabled: boolean
  auth?: {
    clearCachesOnSessionEnd: string[]
  }
}
