// Registry of every on-screen instance of each manageable resource, looked up by IRI or node.
import { shallowReactive, unref, watch } from 'vue'
import type { Ref } from 'vue'
import type Cwa from '#cwa/cwa'
import { pageOffset } from './page-offset'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'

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

export const SELECT_DRAFT_WAIT_MS = 1000
export const SELECT_GIVE_UP_MS = 5000

function select($cwa: Cwa, target: string) {
  $cwa.admin.eventBus.emit('selectResource', target)
  instancesOf($cwa, target)[0]?.value.find(element => element.nodeType === 1)?.scrollIntoView?.({ block: 'center' })
}

function isOnPage($cwa: Cwa, iri: string) {
  const current = $cwa.resources.currentResources
  return [iri, ...$cwa.resources.findAllPublishableIris(iri)].some(each => !!current[each])
}

export function selectOnPage($cwa: Cwa, iri: string, onMissing?: () => void) {
  const target = registeredIriOf($cwa, iri)
  if ($cwa.admin.isEditing) {
    target ? select($cwa, target) : onMissing?.()
    return !!target
  }
  if (!target && !isOnPage($cwa, iri)) {
    onMissing?.()
    return false
  }
  $cwa.admin.toggleEdit(true)
  const finish = (chosen: string | undefined) => {
    stop()
    clearTimeout(timeout)
    if ($cwa.admin.isEditing) {
      chosen ? select($cwa, chosen) : onMissing?.()
    }
  }
  const hasElement = () => [...(registryOf($cwa).get(iri) ?? [])].some(elements => elements.value.some(element => element.nodeType === 1))
  const stop = watch(hasElement, shown => shown && finish(iri))
  let timeout = setTimeout(() => {
    const chosen = registeredIriOf($cwa, iri)
    if (chosen) {
      finish(chosen)
      return
    }
    timeout = setTimeout(() => finish(registeredIriOf($cwa, iri)), SELECT_GIVE_UP_MS - SELECT_DRAFT_WAIT_MS)
  }, SELECT_DRAFT_WAIT_MS)
  return true
}

export function allInstances($cwa: Cwa): { iri: string, elements: Ref<HTMLElement[]> }[] {
  return [...registryOf($cwa)].flatMap(([iri, instances]) => [...instances].map(elements => ({ iri, elements })))
}

export function instancesAt($cwa: Cwa, node: Node) {
  return allInstances($cwa).filter(({ elements }) => elements.value.some(element => element.contains?.(node)))
}

export function componentAt($cwa: Cwa, node: Node) {
  let innermost: { iri: string, element: HTMLElement, elements: Ref<HTMLElement[]> } | undefined
  for (const { iri, elements } of instancesAt($cwa, node)) {
    if (getResourceTypeFromIri(iri) !== CwaResourceTypes.COMPONENT) {
      continue
    }
    const element = elements.value.find(candidate => candidate.contains(node))!
    if (!innermost || innermost.element.contains(element)) {
      innermost = { iri, element, elements }
    }
  }
  return innermost
}

export function inSelectedComponent($cwa: Cwa, node: Node) {
  const selected = $cwa.admin.resourceStackManager.currentStackItem.value
  const component = selected && componentAt($cwa, node)
  return !!component
    && unref(selected.domElements).includes(component.element)
    && [component.iri, ...$cwa.resources.findAllPublishableIris(component.iri)].includes(selected.iri)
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
