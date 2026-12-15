// Resolves a group's allowedComponents names, UIs and styles into the endpoints and values the API stores.
import { consola as logger } from 'consola'
import { resourcesConfig } from '#build/cwa-config'
import { ResourceTypeFromIri } from '../../resources/resource-utils'
import type { ApiDocumentationComponentMetadataCollection } from '../../api/api-documentation'

export interface AllowedComponentRule {
  component: string
  ui?: string[]
  styles?: string[]
}

export type AllowedComponentEntry = string | AllowedComponentRule

export type AllowedComponentUi = Record<string, { ui?: (string | null)[], styles?: string[] }>

export interface ResolvedAllowedComponents {
  allowedComponents: string[] | null
  allowedComponentUi: AllowedComponentUi | null
}

function resolveUi(component: string, ui: string): string | null | undefined {
  if (ui === 'default') {
    return null
  }
  const variants = (resourcesConfig[component]?.ui ?? []) as string[]
  const prefix = `CwaComponent${component}Ui`
  return variants.find(variant => ui === (variant.startsWith(prefix) ? variant.slice(prefix.length) : variant))
}

function isRule(entry: unknown): entry is AllowedComponentRule {
  return !!entry && typeof entry === 'object' && typeof (entry as AllowedComponentRule).component === 'string'
}

export async function resolveAllowedComponents(
  allowedComponents: AllowedComponentEntry[] | null,
  getComponentMetadata: () => Promise<ApiDocumentationComponentMetadataCollection | undefined>,
): Promise<ResolvedAllowedComponents | undefined> {
  if (!allowedComponents?.length) return { allowedComponents: null, allowedComponentUi: null }

  const invalid = allowedComponents.filter(entry => typeof entry !== 'string' && !isRule(entry))
  if (invalid.length) {
    logger.warn(`[CWA] allowedComponents was not synced: ${invalid.map(String).join(', ')} is not a component name.`)
    return
  }

  const nameOf = (entry: AllowedComponentEntry) => isRule(entry) ? entry.component : entry
  const names = allowedComponents.map(nameOf)
  const metadata = await getComponentMetadata()
  if (!metadata) {
    return
  }
  const unknown = names.filter(name => !metadata[name])
  if (unknown.length) {
    logger.warn(`[CWA] allowedComponents was not synced: the API has no component named ${unknown.join(', ')}.`)
    return
  }

  const prefix = ResourceTypeFromIri.getPathPrefix()
  const iriOf = (name: string) => {
    const iri = metadata[name]!.endpoint
    return prefix && !iri.startsWith(prefix) ? `${prefix}${iri}` : iri
  }

  const allowedComponentUi: AllowedComponentUi = {}
  for (const rule of allowedComponents.filter(isRule)) {
    const restriction: AllowedComponentUi[string] = {}
    if (rule.ui?.length) {
      const uis = rule.ui.map(ui => resolveUi(rule.component, ui))
      const unknown = rule.ui.filter((_ui, index) => uis[index] === undefined)
      if (unknown.length) {
        logger.warn(`[CWA] allowedComponents was not synced: ${rule.component} has no UI named ${unknown.join(', ')}. Use a name from CwaComponentUis.${rule.component}.`)
        return
      }
      restriction.ui = uis as (string | null)[]
    }
    if (rule.styles?.length) {
      restriction.styles = rule.styles.map(style => `style:${style}`)
    }
    if (Object.keys(restriction).length) {
      allowedComponentUi[iriOf(rule.component)] = restriction
    }
  }

  return {
    allowedComponents: names.map(iriOf),
    allowedComponentUi: Object.keys(allowedComponentUi).length ? allowedComponentUi : null,
  }
}
