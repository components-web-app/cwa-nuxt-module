// Registry of every on-screen instance of each manageable resource, looked up by IRI or node.
import { shallowReactive } from 'vue'
import type { Ref } from 'vue'
import type Cwa from '#cwa/cwa'
import { pageOffset } from './page-offset'

export type InstanceRegistry = Map<string, ReadonlySet<Ref<HTMLElement[]>>>

function registryOf($cwa: Cwa): InstanceRegistry {
  return $cwa.services.get('manageableInstances', () => shallowReactive(new Map()))
}

export function registerInstance($cwa: Cwa, iri: string, elements: Ref<HTMLElement[]>) {
  const registry = registryOf($cwa)
  const instances = registry.get(iri)
  if (!instances?.has(elements)) {
    registry.set(iri, new Set([...(instances ?? []), elements]))
  }
}

export function unregisterInstance($cwa: Cwa, iri: string, elements: Ref<HTMLElement[]>) {
  const registry = registryOf($cwa)
  const instances = registry.get(iri)
  if (!instances?.has(elements)) {
    return
  }
  const rest = [...instances].filter(each => each !== elements)
  rest.length ? registry.set(iri, new Set(rest)) : registry.delete(iri)
}

export function instancesOf($cwa: Cwa, iri: string | undefined): Ref<HTMLElement[]>[] {
  if (!iri) {
    return []
  }
  const instances = registryOf($cwa)
  const all: Ref<HTMLElement[]>[] = []
  for (const publishableIri of new Set([iri, ...$cwa.resources.findAllPublishableIris(iri)])) {
    all.push(...(instances.get(publishableIri) ?? []))
  }
  return all
}

export function registeredIriOf($cwa: Cwa, iri: string): string | undefined {
  const instances = registryOf($cwa)
  return [iri, ...$cwa.resources.findAllPublishableIris(iri)].find(each => !!instances.get(each)?.size)
}

export function selectOnPage($cwa: Cwa, iri: string) {
  const target = registeredIriOf($cwa, iri)
  if (!target) {
    return false
  }
  $cwa.admin.isEditing || $cwa.admin.toggleEdit(true)
  $cwa.admin.eventBus.emit('selectResource', target)
  instancesOf($cwa, target)[0]?.value.find(element => element.nodeType === 1)?.scrollIntoView?.({ block: 'center' })
  return true
}

export function allInstances($cwa: Cwa): { iri: string, elements: Ref<HTMLElement[]> }[] {
  return [...registryOf($cwa)].flatMap(([iri, instances]) => [...instances].map(elements => ({ iri, elements })))
}

export function instancesAt($cwa: Cwa, node: Node) {
  return allInstances($cwa).filter(({ elements }) => elements.value.some(element => element.contains?.(node)))
}

export function boundsOf(elements: HTMLElement[]) {
  let top = Infinity
  let left = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const element of elements) {
    if (element.nodeType !== 1 || !element.isConnected) {
      continue
    }
    const rect = element.getBoundingClientRect()
    top = Math.min(top, rect.top)
    left = Math.min(left, rect.left)
    right = Math.max(right, rect.right)
    bottom = Math.max(bottom, rect.bottom)
  }
  if (top === Infinity) {
    return
  }
  const page = pageOffset()
  return {
    top: `${top + page.y}px`,
    left: `${left + page.x}px`,
    width: `${right - left}px`,
    height: `${bottom - top}px`,
  }
}
