import { describe, expect, test, vi } from 'vitest'
import { ref, watch } from 'vue'
import type { Ref } from 'vue'
import { allInstances, instancesAt, instancesOf, registerInstance, registeredIriOf, unregisterInstance } from './manageable-instances'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'

const DRAFT_IRI = '/component/html_contents/draft'
const PUBLISHED_IRI = '/component/html_contents/published'

function buildCwa(publishable: Record<string, string[]> = {}) {
  return {
    resources: {
      findAllPublishableIris: vi.fn((iri: string) => publishable[iri] ?? [iri]),
    },
    services: new CwaServices(),
  } as unknown as Cwa
}

function elements(): Ref<HTMLElement[]> {
  return ref([{} as HTMLElement])
}

describe('manageable instances', () => {
  test('lists every mounted instance of an IRI', () => {
    const $cwa = buildCwa()
    const first = elements()
    const second = elements()
    registerInstance($cwa, '/component/a', first)
    registerInstance($cwa, '/component/a', second)
    registerInstance($cwa, '/component/b', elements())

    const instances = instancesOf($cwa, '/component/a')

    expect(instances).toHaveLength(2)
    expect(instances[0]).toBe(first)
    expect(instances[1]).toBe(second)
  })

  test('an instance of the draft and of the published component are listed together', () => {
    const $cwa = buildCwa({ [DRAFT_IRI]: [PUBLISHED_IRI, DRAFT_IRI] })
    const draft = elements()
    const published = elements()
    registerInstance($cwa, DRAFT_IRI, draft)
    registerInstance($cwa, PUBLISHED_IRI, published)

    const instances = instancesOf($cwa, DRAFT_IRI)

    expect(instances).toHaveLength(2)
    expect(instances).toContain(draft)
    expect(instances).toContain(published)
    expect($cwa.resources.findAllPublishableIris).toHaveBeenCalledWith(DRAFT_IRI)
  })

  test('names the IRI an instance registered under, draft and published as one, so it can be selected by it (#461)', () => {
    const $cwa = buildCwa({ [DRAFT_IRI]: [PUBLISHED_IRI, DRAFT_IRI] })
    const published = elements()
    registerInstance($cwa, PUBLISHED_IRI, published)

    expect(registeredIriOf($cwa, DRAFT_IRI)).toBe(PUBLISHED_IRI)
    unregisterInstance($cwa, PUBLISHED_IRI, published)
    expect(registeredIriOf($cwa, DRAFT_IRI)).toBeUndefined()
  })

  test('an unmounted instance is no longer listed', () => {
    const $cwa = buildCwa()
    const first = elements()
    const second = elements()
    registerInstance($cwa, '/component/a', first)
    registerInstance($cwa, '/component/a', second)

    unregisterInstance($cwa, '/component/a', first)

    const instances = instancesOf($cwa, '/component/a')
    expect(instances).toHaveLength(1)
    expect(instances[0]).toBe(second)
  })

  test('lists nothing without an IRI', () => {
    const $cwa = buildCwa()
    registerInstance($cwa, '/component/a', elements())

    expect(instancesOf($cwa, undefined)).toEqual([])
    expect($cwa.resources.findAllPublishableIris).not.toHaveBeenCalled()
  })

  test('instances are kept apart per Cwa instance', () => {
    const $cwa = buildCwa()
    registerInstance(buildCwa(), '/component/a', elements())

    expect(instancesOf($cwa, '/component/a')).toEqual([])
  })

  test('a watcher of the instances hears when one is registered or unregistered', () => {
    const $cwa = buildCwa()
    const listener = vi.fn()
    const stop = watch(() => allInstances($cwa), listener, { flush: 'sync' })
    const first = elements()

    registerInstance($cwa, '/component/a', first)
    expect(listener).toHaveBeenCalledTimes(1)

    registerInstance($cwa, '/component/a', first)
    unregisterInstance($cwa, '/component/a', elements())
    expect(listener).toHaveBeenCalledTimes(1)

    unregisterInstance($cwa, '/component/a', first)
    expect(listener).toHaveBeenCalledTimes(2)

    stop()
    registerInstance($cwa, '/component/a', first)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  test('a watcher of one Cwa instance does not hear another\'s instances', () => {
    const listener = vi.fn()
    const $cwa = buildCwa()
    watch(() => allInstances($cwa), listener, { flush: 'sync' })

    registerInstance(buildCwa(), '/component/a', elements())

    expect(listener).not.toHaveBeenCalled()
    registerInstance($cwa, '/component/a', elements())
    expect(listener).toHaveBeenCalledOnce()
  })

  test('a watcher of one IRI\'s instances hears that IRI change, draft and published as one, and not another IRI', () => {
    const $cwa = buildCwa({ [DRAFT_IRI]: [PUBLISHED_IRI, DRAFT_IRI] })
    const listener = vi.fn()
    watch(() => instancesOf($cwa, DRAFT_IRI).length, listener, { flush: 'sync' })

    registerInstance($cwa, '/component/other', elements())
    expect(listener).not.toHaveBeenCalled()

    registerInstance($cwa, PUBLISHED_IRI, elements())
    expect(listener).toHaveBeenCalledWith(1, 0, expect.anything())
  })

  test('instancesAt lists every instance holding a node, with its IRI, for the hover outline to pick the innermost', () => {
    const $cwa = buildCwa()
    const inner = document.createElement('p')
    const outer = document.createElement('section')
    outer.append(inner)
    const node = document.createTextNode('text')
    inner.append(node)
    const outerElements = ref([outer])
    const innerElements = ref([inner])
    registerInstance($cwa, '/_/component_positions/p1', outerElements)
    registerInstance($cwa, '/component/inner', innerElements)
    registerInstance($cwa, '/component/elsewhere', ref([document.createElement('div')]))

    expect(instancesAt($cwa, node)).toEqual([
      { iri: '/_/component_positions/p1', elements: outerElements },
      { iri: '/component/inner', elements: innerElements },
    ])
  })
})
