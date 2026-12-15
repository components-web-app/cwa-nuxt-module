// Names a page data type, singular and plural, from the app's config, an extension or its class.
import type { CwaApiDocumentationDataInterface } from '../../storage/stores/api-documentation/state'
import { pageDataConfig } from '#build/cwa-page-data'
// @ts-ignore
import { extensionPageDataLists } from '#build/cwa-extension-page-data'
import { classHasProperty } from './extension-page-data'
import type { ExtensionPageDataList } from './extension-page-data'

export interface PageDataNames {
  singular: string
  plural: string
}

function words(className: string) {
  return className.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase() || 'page data'
}

function inSentence(name: string) {
  return /^.[A-Z]/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1)
}

export function capitalise(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function pageDataNames(type: string | undefined, docs?: CwaApiDocumentationDataInterface): PageDataNames {
  const className = type?.split('\\').pop() ?? ''
  const config = pageDataConfig[className]
  const noun = docs && Object.values(extensionPageDataLists as Record<string, ExtensionPageDataList>)
    .find(list => list.noun && classHasProperty(docs, className, list.property))?.noun
  const fallback = words(className)
  return {
    singular: inSentence(config?.name || noun?.singular || fallback),
    plural: inSentence(config?.pluralName || config?.name || noun?.plural || fallback),
  }
}
